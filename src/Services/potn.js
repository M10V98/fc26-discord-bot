const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require("discord.js");
const db = require("../Utils/db");
const { getSetting } = require("./settingsService");
const { enrichPlayerStats } = require("../Utils/matchEvents");
const { saves } = require("../Utils/apiStats");
const { canUseAdminCommands } = require("../Utils/permissions");

const n = value => Number(value || 0);
const low = value => String(value || "").toLowerCase().replace(/[\s_-]/g, "");

function selectPlayer(match, clubId) {
    const players = Object.entries(match.players?.[String(clubId)] || {}).map(([id, raw]) => {
        const p = enrichPlayerStats(raw);
        const passes = n(p.passattempts) ? n(p.passesmade) / n(p.passattempts) : 0;
        const tackles = n(p.tackleattempts) ? n(p.tacklesmade) / n(p.tackleattempts) : 0;
        const score = n(p.rating) * 5 + n(p.goals) * 7 + n(p.assists) * 6 + saves(p) * 1.2 + n(p.tacklesmade) * 0.2 + n(p.interceptions) * 0.3 + n(p.dribbles) * 0.12 + passes * 4 + tackles * 2 + (p.mom === "1" ? 4 : 0);
        return { id, name: p.playername || id, rating: n(p.rating), goals: n(p.goals), assists: n(p.assists), saves: saves(p), score };
    });
    return players.sort((a, b) => b.score - a.score || b.rating - a.rating)[0] || null;
}

async function proposeFriendlyPotn(client, guildId, match, clubId) {
    const type = low(match.matchType || match.matchtype || match.clubs?.[String(clubId)]?.matchType || match.clubs?.[String(clubId)]?.matchtype);
    if (!type.includes("friendly")) return null;
    const managerChannelId = await getSetting(guildId, "manager_channel_id");
    const potnChannelId = await getSetting(guildId, "potn_channel_id");
    if (!managerChannelId || !potnChannelId) return null;
    const managerChannel = await client.channels.fetch(managerChannelId).catch(() => null);
    if (!managerChannel?.isTextBased()) return null;
    const player = selectPlayer(match, clubId);
    if (!player) return null;
    const linked = await db.get("SELECT discord_id FROM linked_players WHERE guild_id = ? AND player_id = ?", [guildId, String(player.id)]);
    const inserted = await db.run(
        `INSERT OR IGNORE INTO potn_proposals (guild_id, club_id, match_id, player_id, player_name, player_discord_id, stats_json, manager_channel_id, potn_channel_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        [guildId, String(clubId), String(match.matchId), player.id, player.name, linked?.discord_id || null, JSON.stringify({ goals: player.goals, assists: player.assists, saves: player.saves, rating: player.rating }), managerChannelId, potnChannelId, Date.now()]
    );
    if (!inserted.changes) return null;
    const our = match.clubs?.[String(clubId)];
    const opponent = Object.entries(match.clubs || {}).find(([id]) => id !== String(clubId))?.[1];
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`potn_approve:${match.matchId}`).setLabel("Approve and post").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`potn_reject:${match.matchId}`).setLabel("Dismiss").setStyle(ButtonStyle.Secondary)
    );
    let message;
    try { message = await managerChannel.send({
        embeds: [new EmbedBuilder().setColor(0x35d5a0).setTitle("🌟 Player of the Night · Approval needed")
            .setDescription(`Suggested for the friendly session${match.sessionMatchCount ? ` (${match.sessionMatchCount} matches)` : ""}: ${linked?.discord_id ? `<@${linked.discord_id}>` : `**${player.name}** (not linked to a Discord user)`}\n\n**${our?.details?.name || "Your club"} ${our?.goals || 0} – ${opponent?.goals || 0} ${opponent?.details?.name || "Opponent"}**\n\n${player.goals} goals · ${player.assists} assists · ${player.saves} saves · ${player.rating.toFixed(1)} rating\n\nApprove to post a shout-out in the configured POTN channel.`)
            .setFooter({ text: "Suggested from the synced match stats · Manager approval required" })],
        components: [row]
    }); } catch (error) {
        await db.run("UPDATE potn_proposals SET status = 'failed', resolved_at = ? WHERE guild_id = ? AND match_id = ?", [Date.now(), guildId, String(match.matchId)]);
        throw error;
    }
    await db.run("UPDATE potn_proposals SET message_id = ? WHERE guild_id = ? AND match_id = ?", [message.id, guildId, String(match.matchId)]);
    return player;
}

async function proposeFriendlyPotnSession(client, guildId, clubId, matches) {
    const sessionMatches = (matches || []).filter(match => /friendly/i.test(String(match.matchType || match.matchtype || match.clubs?.[String(clubId)]?.matchType || match.clubs?.[String(clubId)]?.matchtype || "")));
    if (!sessionMatches.length) return null;
    const latest = sessionMatches[sessionMatches.length - 1];
    const totals = new Map();
    let goalsFor = 0, goalsAgainst = 0;
    for (const match of sessionMatches) {
        const our = match.clubs?.[String(clubId)];
        const opponent = Object.entries(match.clubs || {}).find(([id]) => id !== String(clubId))?.[1];
        goalsFor += n(our?.goals); goalsAgainst += n(opponent?.goals);
        for (const [id, raw] of Object.entries(match.players?.[String(clubId)] || {})) {
            const p = enrichPlayerStats(raw);
            const row = totals.get(id) || { ...p, playername: p.playername || id, rating: 0, apps: 0, goals: 0, assists: 0, saves: 0, tacklesmade: 0, tackleattempts: 0, interceptions: 0, dribbles: 0, passesmade: 0, passattempts: 0, momCount: 0 };
            row.rating += n(p.rating); row.apps++; row.goals += n(p.goals); row.assists += n(p.assists); row.saves += saves(p);
            row.tacklesmade += n(p.tacklesmade); row.tackleattempts += n(p.tackleattempts); row.interceptions += n(p.interceptions); row.dribbles += n(p.dribbles);
            row.passesmade += n(p.passesmade); row.passattempts += n(p.passattempts); row.momCount += p.mom === "1" ? 1 : 0;
            totals.set(id, row);
        }
    }
    const players = Object.fromEntries([...totals.entries()].map(([id, player]) => [id, {
        ...player,
        rating: player.apps ? player.rating / player.apps : 0,
        mom: player.momCount ? "1" : "0"
    }]));
    const opponentId = Object.keys(latest.clubs || {}).find(id => id !== String(clubId));
    const clubs = { ...latest.clubs, [String(clubId)]: { ...latest.clubs?.[String(clubId)], goals: goalsFor } };
    if (opponentId) clubs[opponentId] = { ...clubs[opponentId], goals: goalsAgainst, details: { ...clubs[opponentId]?.details, name: "Friendly session" } };
    return proposeFriendlyPotn(client, guildId, {
        ...latest,
        matchId: `potn-session-${String(latest.matchId || latest.timestamp)}`,
        matchType: "friendlyMatch",
        sessionMatchCount: sessionMatches.length,
        clubs,
        players: { ...latest.players, [String(clubId)]: players }
    }, clubId);
}

async function handlePotnButton(interaction) {
    const [action, matchId] = interaction.customId.split(":");
    if (!canUseAdminCommands(interaction)) return interaction.reply({ content: "Only a server administrator or Manager can approve this award.", ephemeral: true });
    const proposal = await db.get("SELECT * FROM potn_proposals WHERE guild_id = ? AND match_id = ?", [interaction.guildId, matchId]);
    if (!proposal || proposal.status !== "pending") return interaction.reply({ content: "This Player of the Night proposal has already been resolved or expired.", ephemeral: true });
    if (action === "potn_reject") {
        const dismissed = await db.run("UPDATE potn_proposals SET status = 'dismissed', resolved_at = ? WHERE guild_id = ? AND match_id = ? AND status = 'pending'", [Date.now(), interaction.guildId, matchId]);
        if (!dismissed.changes) return interaction.reply({ content: "Another manager has already resolved this proposal.", ephemeral: true });
        return interaction.update({ content: "Player of the Night suggestion dismissed.", embeds: interaction.message.embeds, components: [] });
    }
    const channel = await interaction.client.channels.fetch(proposal.potn_channel_id).catch(() => null);
    if (!channel?.isTextBased()) return interaction.reply({ content: "I cannot access the configured POTN channel. Update it with `/settings channel` then retry.", ephemeral: true });
    const claimed = await db.run("UPDATE potn_proposals SET status = 'posting' WHERE guild_id = ? AND match_id = ? AND status = 'pending'", [interaction.guildId, matchId]);
    if (!claimed.changes) return interaction.reply({ content: "Another manager has already resolved this proposal.", ephemeral: true });
    let player = {}; try { player = JSON.parse(proposal.stats_json || "{}"); } catch {}
    try { await channel.send({ content: proposal.player_discord_id ? `🌟 <@${proposal.player_discord_id}>` : `🌟 **${proposal.player_name}**`, embeds: [new EmbedBuilder().setColor(0xffcb57).setTitle(`🌟 Player of the Night: ${proposal.player_name}`)
        .setDescription(`A top performance in the friendly session.\n\n**${player.goals || 0} goals · ${player.assists || 0} assists · ${player.saves || 0} saves · ${(player.rating || 0).toFixed(1)} match rating**\n\nBig shift from ${proposal.player_discord_id ? `<@${proposal.player_discord_id}>` : `**${proposal.player_name}**`} — the club noticed. 👏`)
        .setFooter({ text: "Player of the Night · Friendly session" })] }); } catch (error) {
        await db.run("UPDATE potn_proposals SET status = 'pending' WHERE guild_id = ? AND match_id = ? AND status = 'posting'", [interaction.guildId, matchId]);
        return interaction.reply({ content: "I couldn't post in the POTN channel, so the proposal is still pending. Check my channel permissions and try again.", ephemeral: true });
    }
    await db.run("UPDATE potn_proposals SET status = 'approved', resolved_at = ? WHERE guild_id = ? AND match_id = ? AND status = 'pending'", [Date.now(), interaction.guildId, matchId]);
    return interaction.update({ content: `Approved and posted in <#${proposal.potn_channel_id}>.`, embeds: interaction.message.embeds, components: [] });
}

module.exports = { proposeFriendlyPotn, proposeFriendlyPotnSession, handlePotnButton };
