const {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle
} = require("discord.js");
const db = require("../Utils/db");
const { enrichPlayerStats } = require("../Utils/matchEvents");
const { saves } = require("../Utils/apiStats");
const { canUseAdminCommands } = require("../Utils/permissions");
const { positionGroup, scoreRow } = require("./clubAwards");
const { buildFutPlayerCard, attributesFor } = require("./futPlayerCard");
const { getCrestUrl } = require("./crests");
const archetypes = require("../Utils/archetypes");

const MANAGER_CHANNEL_ID = "1571171842906005686";
const POTN_CHANNEL_ID = "1571317141137920091";
const n = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};
const isFriendly = (match, clubId) => /friendly/i.test(String(
    match?.matchType || match?.matchtype ||
    match?.clubs?.[String(clubId)]?.matchType ||
    match?.clubs?.[String(clubId)]?.matchtype || ""
));

function positionLabel(position, group) {
    const pos = String(position || "").toUpperCase();
    if (/GK|KEEP/.test(pos)) return "GK";
    if (/CB|DEF/.test(pos)) return "CB";
    if (/LB/.test(pos)) return "LB";
    if (/RB/.test(pos)) return "RB";
    if (/CAM/.test(pos)) return "CAM";
    if (/CDM/.test(pos)) return "CDM";
    if (/CM|MID/.test(pos)) return "CM";
    if (/LW/.test(pos)) return "LW";
    if (/RW/.test(pos)) return "RW";
    if (/ST|CF|ATT|FOR/.test(pos)) return "ST";
    return ({ GK: "GK", DEF: "CB", ATT: "ST", MDF: "CM" })[group] || "CM";
}

function chooseSessionPlayer(match, clubId, requestedDiscordId) {
    const rows = Object.entries(match.players?.[String(clubId)] || {}).map(([id, raw]) => {
        const player = enrichPlayerStats(raw);
        return { id, raw: player, name: player.playername || id };
    });
    return rows.find(row => row.id === match.requestedPlayerId) || rows.sort((a, b) =>
        b.raw.performanceIndex - a.raw.performanceIndex || n(b.raw.rating) - n(a.raw.rating)
    )[0] || null;
}

function aggregateFriendlySession(matches, clubId) {
    const friendlyMatches = (matches || []).filter(match => isFriendly(match, clubId));
    if (!friendlyMatches.length) return null;
    const players = new Map();
    let goalsFor = 0, goalsAgainst = 0;
    for (const match of friendlyMatches) {
        const our = match.clubs?.[String(clubId)];
        const opponent = Object.entries(match.clubs || {}).find(([id]) => id !== String(clubId))?.[1];
        goalsFor += n(our?.goals);
        goalsAgainst += n(opponent?.goals);
        for (const [id, raw] of Object.entries(match.players?.[String(clubId)] || {})) {
            const p = enrichPlayerStats(raw);
            const row = players.get(String(id)) || {
                id: String(id), name: p.playername || String(id), apps: 0, rating: 0,
                goals: 0, assists: 0, saves: 0, tackles: 0, tackleAttempts: 0,
                interceptions: 0, dribbles: 0, passes: 0, passAttempts: 0,
                cleanSheets: 0, positions: new Map(), source: p
            };
            row.apps++;
            row.rating += n(p.rating);
            row.goals += n(p.goals);
            row.assists += n(p.assists);
            row.saves += saves(p);
            row.tackles += n(p.tacklesmade);
            row.tackleAttempts += n(p.tackleattempts);
            row.interceptions += n(p.interceptions);
            row.dribbles += n(p.dribbles);
            row.passes += n(p.passesmade);
            row.passAttempts += n(p.passattempts);
            row.cleanSheets += n(opponent?.goals) === 0 ? 1 : 0;
            const pos = String(p.pos || "").toUpperCase();
            if (pos) row.positions.set(pos, (row.positions.get(pos) || 0) + 1);
            players.set(String(id), row);
        }
    }
    const ranked = [...players.values()].map(row => {
        const group = positionGroup([...row.positions.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || row.source.pos);
        const pi = scoreRow({ ...row, group }).score;
        return {
            ...row,
            group,
            position: [...row.positions.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || row.source.pos,
            rating: row.apps ? row.rating / row.apps : 0,
            pi
        };
    }).sort((a, b) => b.pi - a.pi || b.rating - a.rating || b.goals + b.assists - a.goals - a.assists);
    return { matches: friendlyMatches, players: ranked, goalsFor, goalsAgainst };
}

async function imageBuffer(url) {
    if (!url) return null;
    const response = await fetch(url, { signal: AbortSignal.timeout(9000) }).catch(() => null);
    if (!response?.ok) return null;
    return Buffer.from(await response.arrayBuffer());
}

async function cardForProposal(proposal, stats) {
    const photoBuffer = await imageBuffer(stats.photoUrl);
    let clubBadgeBuffer = null;
    const badgeUrl = await getCrestUrl(proposal.club_id).catch(() => null);
    if (badgeUrl) clubBadgeBuffer = await imageBuffer(badgeUrl);
    return buildFutPlayerCard({
        name: proposal.player_name,
        position: stats.position || "CM",
        positionGroup: stats.group || "MDF",
        archetype: stats.archetype || "Club Star",
        overall: stats.performanceIndex || 75,
        attributes: stats.attributes,
        seed: `${proposal.club_id}:${proposal.player_id}:${proposal.match_id}`,
        clubName: stats.clubName || "FC VALENZA",
        subtitle: "PLAYER OF THE NIGHT",
        photoBuffer,
        clubBadgeBuffer
    });
}

function potnComponents(matchId) {
    return [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`potn_approve:${matchId}`).setLabel("Approve and post").setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`potn_reject:${matchId}`).setLabel("Dismiss").setStyle(ButtonStyle.Secondary)
        ),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`potn_photo:${matchId}`).setLabel("Search player photo").setStyle(ButtonStyle.Primary)
        )
    ];
}

async function proposeFriendlyPotn(client, guildId, match, clubId, options = {}) {
    return proposeFriendlyPotnSession(client, guildId, clubId, [match], options);
}

async function proposeFriendlyPotnSession(client, guildId, clubId, matches, options = {}) {
    const aggregated = aggregateFriendlySession(matches, clubId);
    if (!aggregated) return null;
    let selected = aggregated.players[0];
    let linkedRow;
    if (options.playerDiscordId) {
        linkedRow = await db.get(
            "SELECT player_id, player_name FROM linked_players WHERE guild_id = ? AND discord_id = ?",
            [guildId, String(options.playerDiscordId)]
        );
        if (!linkedRow) throw new Error("That Discord member has not linked an EA player with /claim.");
        selected = aggregated.players.find(player => player.id === String(linkedRow.player_id));
        if (!selected) throw new Error("That player has no stats in the selected friendly session.");
    }
    if (!selected) return null;

    const [playerLink, profile, managerChannel, potnChannel] = await Promise.all([
        db.get("SELECT discord_id FROM linked_players WHERE guild_id = ? AND player_id = ?", [guildId, selected.id]),
        db.get("SELECT archetype, position FROM players WHERE guild_id = ? AND player_id = ?", [guildId, selected.id]),
        client.channels.fetch(MANAGER_CHANNEL_ID).catch(() => null),
        client.channels.fetch(POTN_CHANNEL_ID).catch(() => null)
    ]);
    if (!managerChannel?.isTextBased() || !potnChannel?.isTextBased()) {
        throw new Error("The bot cannot access the configured VIP-CHAT or POTN channel.");
    }
    const playerDiscordId = options.playerDiscordId || playerLink?.discord_id || null;
    const rawArchetype = profile?.archetype || archetypes[String(selected.source?.archetypeid)] || "Club Star";
    const position = positionLabel(profile?.position || selected.position, selected.group);
    const latest = aggregated.matches[aggregated.matches.length - 1];
    const startedAt = Number(options.startedAt || aggregated.matches[0]?.timestamp || Date.now());
    const matchId = String(options.proposalId || `potn-${guildId}-${clubId}-${startedAt}`);
    const clubName = latest?.clubs?.[String(clubId)]?.details?.name || "FC Valenza";
    const stats = {
        goals: selected.goals,
        assists: selected.assists,
        saves: selected.saves,
        rating: selected.rating,
        performanceIndex: selected.pi,
        apps: selected.apps,
        friendlyMatchCount: aggregated.matches.length,
        position,
        group: selected.group,
        archetype: rawArchetype,
        clubName,
        attributes: attributesFor(selected.pi, selected.group, rawArchetype, `${clubId}:${selected.id}:${matchId}`),
        photoUrl: null
    };
    const inserted = await db.run(
        `INSERT OR IGNORE INTO potn_proposals
         (guild_id, club_id, match_id, player_id, player_name, player_discord_id, stats_json, manager_channel_id, potn_channel_id, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        [guildId, String(clubId), matchId, selected.id, linkedRow?.player_name || selected.name, playerDiscordId, JSON.stringify(stats), MANAGER_CHANNEL_ID, POTN_CHANNEL_ID, Date.now()]
    );
    if (!inserted.changes) return null;

    const proposal = {
        guild_id: guildId,
        club_id: String(clubId),
        match_id: matchId,
        player_id: selected.id,
        player_name: linkedRow?.player_name || selected.name
    };
    try {
        const image = await cardForProposal(proposal, stats);
        const mention = playerDiscordId ? `<@${playerDiscordId}>` : `**${proposal.player_name}**`;
        const message = await managerChannel.send({
            content: `🌟 POTN recommendation for ${mention}`,
            embeds: [new EmbedBuilder()
                .setColor(0xff7b23)
                .setTitle("Player of the Night · Manager approval")
                .setDescription(`**${proposal.player_name}** leads the Performance Index across **${aggregated.matches.length} friendly ${aggregated.matches.length === 1 ? "match" : "matches"}**. Competitive matches are excluded.\n\n**${stats.performanceIndex.toFixed(1)} PI** · ${stats.position} · ${stats.archetype}\n${stats.goals} goals · ${stats.assists} assists · ${stats.saves} saves · ${stats.rating.toFixed(1)} average match rating\n\nApprove to post the card and a club shout-out in <#${POTN_CHANNEL_ID}>.`)
                .setImage("attachment://potn-card.png")
                .setFooter({ text: "Performance Index is calculated from friendly matches in this session" })],
            files: [new AttachmentBuilder(image, { name: "potn-card.png" })],
            components: potnComponents(matchId)
        });
        await db.run("UPDATE potn_proposals SET message_id = ? WHERE guild_id = ? AND match_id = ?", [message.id, guildId, matchId]);
    } catch (error) {
        await db.run("UPDATE potn_proposals SET status = 'failed', resolved_at = ? WHERE guild_id = ? AND match_id = ?", [Date.now(), guildId, matchId]);
        throw error;
    }
    return { name: proposal.player_name, playerId: selected.id, performanceIndex: selected.pi };
}

function photoSearchModal(matchId) {
    return new ModalBuilder()
        .setCustomId(`potn_photo_search:${matchId}`)
        .setTitle("Search POTN card photo")
        .addComponents(new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId("footballer")
                .setLabel("Footballer's name")
                .setPlaceholder("Search a player for the card photo")
                .setRequired(true)
                .setMaxLength(80)
                .setStyle(TextInputStyle.Short)
        ));
}

async function handlePotnButton(interaction) {
    if (!canUseAdminCommands(interaction)) return interaction.reply({ content: "Only a server administrator or Manager can approve this award.", ephemeral: true });
    const [action, matchId] = interaction.customId.split(":");
    const proposal = await db.get("SELECT * FROM potn_proposals WHERE guild_id = ? AND match_id = ?", [interaction.guildId, matchId]);
    if (!proposal || proposal.status !== "pending") return interaction.reply({ content: "This Player of the Night proposal has already been resolved or expired.", ephemeral: true });
    if (action === "potn_photo") return interaction.showModal(photoSearchModal(matchId));
    if (action === "potn_reject") {
        const dismissed = await db.run("UPDATE potn_proposals SET status = 'dismissed', resolved_at = ? WHERE guild_id = ? AND match_id = ? AND status = 'pending'", [Date.now(), interaction.guildId, matchId]);
        if (!dismissed.changes) return interaction.reply({ content: "Another manager has already resolved this proposal.", ephemeral: true });
        return interaction.update({ content: "Player of the Night recommendation dismissed.", embeds: interaction.message.embeds, components: [] });
    }
    const channel = await interaction.client.channels.fetch(POTN_CHANNEL_ID).catch(() => null);
    if (!channel?.isTextBased()) return interaction.reply({ content: "I can't access the Player of the Night channel. Check that the bot can view, send messages and attach files there.", ephemeral: true });
    const claimed = await db.run("UPDATE potn_proposals SET status = 'posting' WHERE guild_id = ? AND match_id = ? AND status = 'pending'", [interaction.guildId, matchId]);
    if (!claimed.changes) return interaction.reply({ content: "Another manager has already resolved this proposal.", ephemeral: true });
    let stats = {};
    try { stats = JSON.parse(proposal.stats_json || "{}"); } catch {}
    try {
        const image = await cardForProposal(proposal, stats);
        const mention = proposal.player_discord_id ? `<@${proposal.player_discord_id}>` : `**${proposal.player_name}**`;
        await channel.send({
            content: `🌟 ${mention} is FC Valenza's Player of the Night!\n\nA brilliant shift in the friendlies: **${stats.goals || 0} goals, ${stats.assists || 0} assists**, and a **${n(stats.performanceIndex).toFixed(1)} Performance Index** across ${stats.friendlyMatchCount || 1} ${stats.friendlyMatchCount === 1 ? "match" : "matches"}. The whole club noticed — congratulations! 👏`,
            files: [new AttachmentBuilder(image, { name: "player-of-the-night.png" })]
        });
    } catch (error) {
        await db.run("UPDATE potn_proposals SET status = 'pending' WHERE guild_id = ? AND match_id = ? AND status = 'posting'", [interaction.guildId, matchId]);
        return interaction.reply({ content: "I couldn't post the POTN card. The nomination is still pending; check the channel permissions and retry.", ephemeral: true });
    }
    await db.run("UPDATE potn_proposals SET status = 'approved', resolved_at = ? WHERE guild_id = ? AND match_id = ?", [Date.now(), interaction.guildId, matchId]);
    return interaction.update({ content: `Approved and posted in <#${POTN_CHANNEL_ID}>.`, embeds: interaction.message.embeds, components: [] });
}

async function handlePotnModal(interaction) {
    if (!canUseAdminCommands(interaction)) return interaction.reply({ content: "Only a server administrator or Manager can update this card.", ephemeral: true });
    const [, matchId] = interaction.customId.split(":");
    const proposal = await db.get("SELECT * FROM potn_proposals WHERE guild_id = ? AND match_id = ? AND status = 'pending'", [interaction.guildId, matchId]);
    if (!proposal) return interaction.reply({ content: "This Player of the Night proposal is no longer pending.", ephemeral: true });
    const search = interaction.fields.getTextInputValue("footballer").trim();
    await interaction.deferReply({ ephemeral: true });
    const { footballerPhoto } = require("../Commands/playercard");
    const photoUrl = await footballerPhoto(search);
    if (!photoUrl) return interaction.editReply(`I couldn't find a clear photo for **${search}**. Try the player's full name.`);
    let stats = {};
    try { stats = JSON.parse(proposal.stats_json || "{}"); } catch {}
    stats.photoUrl = photoUrl;
    await db.run("UPDATE potn_proposals SET stats_json = ? WHERE guild_id = ? AND match_id = ? AND status = 'pending'", [JSON.stringify(stats), interaction.guildId, matchId]);
    const managerChannel = await interaction.client.channels.fetch(MANAGER_CHANNEL_ID).catch(() => null);
    const message = managerChannel?.isTextBased() ? await managerChannel.messages.fetch(proposal.message_id).catch(() => null) : null;
    if (message) {
        const image = await cardForProposal(proposal, stats);
        const embed = EmbedBuilder.from(message.embeds[0]).setImage("attachment://potn-card.png");
        await message.edit({ embeds: [embed], files: [new AttachmentBuilder(image, { name: "potn-card.png" })], attachments: [], components: potnComponents(matchId) });
    }
    return interaction.editReply(`Updated the POTN preview with a photo of **${search}**.`);
}

module.exports = {
    proposeFriendlyPotn,
    proposeFriendlyPotnSession,
    aggregateFriendlySession,
    handlePotnButton,
    handlePotnModal
};
