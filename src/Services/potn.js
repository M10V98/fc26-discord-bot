const {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    ModalBuilder,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle
} = require("discord.js");
const db = require("../Utils/db");
const { enrichPlayerStats } = require("../Utils/matchEvents");
const { saves } = require("../Utils/apiStats");
const { canUseAdminCommands } = require("../Utils/permissions");
const { positionGroup, scoreRow } = require("./clubAwards");
const { buildFutPlayerCard, attributesFor, displayCardName } = require("./futPlayerCard");
const { getCrestUrl } = require("./crests");
const archetypes = require("../Utils/archetypes");
const { randomBytes } = require("crypto");

const MANAGER_CHANNEL_ID = "1571171842906005686";
const POTN_CHANNEL_ID = "1571317141137920091";
const potnPickers = new Map();
const POTN_POSITIONS = [
    ["GK", "Goalkeeper"], ["CB", "Centre-back"], ["LB", "Left-back"], ["RB", "Right-back"],
    ["CDM", "Defensive midfielder"], ["CM", "Central midfielder"], ["CAM", "Attacking midfielder"],
    ["LM", "Left midfielder"], ["RM", "Right midfielder"], ["LW", "Left winger"], ["RW", "Right winger"],
    ["ST", "Striker"], ["CF", "Centre-forward"]
];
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
    if (/LM/.test(pos)) return "LM";
    if (/RM/.test(pos)) return "RM";
    if (/CM|MID/.test(pos)) return "CM";
    if (/LW/.test(pos)) return "LW";
    if (/RW/.test(pos)) return "RW";
    if (/ST|CF|ATT|FOR/.test(pos)) return "ST";
    return ({ GK: "GK", DEF: "CB", ATT: "ST", MDF: "CM" })[group] || "CM";
}

function gamertagMenu(token, players) {
    return new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(`potn_gamertag:${token}`)
            .setPlaceholder("Choose a gamertag")
            .addOptions(players.slice(0, 25).map(player => ({
                label: String(player.name).slice(0, 100),
                value: String(player.id).slice(0, 100),
                description: `${player.pi.toFixed(1)} PI · ${player.apps} match${player.apps === 1 ? "" : "es"} · last: ${player.lastFriendlyPosition || "Unknown"} · ${player.lastFriendlyArchetype || "Club Star"}`.slice(0, 100)
            })))
    );
}

function positionMenu(customId, player, selectedPosition = "", descriptionOverride = "") {
    const lastPosition = positionLabel(player.lastFriendlyPosition || player.position, player.group);
    const description = (descriptionOverride || `Last friendly: ${lastPosition} · ${player.lastFriendlyArchetype || "Club Star"}`).slice(0, 100);
    return new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(customId)
            .setPlaceholder("Choose the position for this card")
            .addOptions(POTN_POSITIONS.map(([value, label]) => ({
                label: `${label} (${value})`,
                value,
                description,
                default: value === selectedPosition
            })))
    );
}

async function startPotnPlayerSelection(interaction, matches, options = {}) {
    const aggregated = aggregateFriendlySession(matches, options.clubId);
    if (!aggregated?.players.length) return interaction.editReply("No player statistics were found in those friendly matches.");
    const token = randomBytes(8).toString("hex");
    potnPickers.set(token, {
        createdAt: Date.now(),
        guildId: interaction.guildId,
        clubId: String(options.clubId),
        matches: aggregated.matches,
        players: aggregated.players,
        proposalId: options.proposalId,
        startedAt: options.startedAt,
        sessionDescription: options.sessionDescription,
        userId: interaction.user.id,
        selectedPlayerId: null
    });
    for (const [key, picker] of potnPickers) {
        if (Date.now() - picker.createdAt > 15 * 60 * 1000) potnPickers.delete(key);
    }
    return interaction.editReply({
        content: `Choose the gamertag for the Player of the Night nomination. Showing up to 25 players ranked by Performance Index. (${options.sessionDescription || "Friendly session"})`,
        components: [gamertagMenu(token, aggregated.players)]
    });
}

async function handlePotnGamertagSelect(interaction) {
    if (!canUseAdminCommands(interaction)) return interaction.reply({ content: "Only an administrator or Manager can nominate a Player of the Night.", ephemeral: true });
    const token = interaction.customId.split(":")[1];
    const picker = potnPickers.get(token);
    if (!picker || picker.guildId !== interaction.guildId || picker.userId !== interaction.user.id || Date.now() - picker.createdAt > 15 * 60 * 1000) {
        return interaction.reply({ content: "That POTN player list expired. Run `/potn` again.", ephemeral: true });
    }
    const player = picker.players.find(row => row.id === String(interaction.values[0]));
    if (!player) return interaction.reply({ content: "That gamertag is no longer in this session list. Run `/potn` again.", ephemeral: true });
    picker.selectedPlayerId = player.id;
    await interaction.update({
        content: `Choose the card position for **${player.name}**. Their last friendly position was **${positionLabel(player.lastFriendlyPosition || player.position, player.group)}**, using **${player.lastFriendlyArchetype || "Club Star"}**. The archetype and selected position will shape the card attributes.`,
        components: [positionMenu(`potn_pick_position:${token}`, player)]
    });
}

async function handlePotnManualPositionSelect(interaction) {
    if (!canUseAdminCommands(interaction)) return interaction.reply({ content: "Only an administrator or Manager can nominate a Player of the Night.", ephemeral: true });
    const token = interaction.customId.split(":")[1];
    const picker = potnPickers.get(token);
    if (!picker || picker.guildId !== interaction.guildId || picker.userId !== interaction.user.id || Date.now() - picker.createdAt > 15 * 60 * 1000) {
        return interaction.reply({ content: "That POTN position picker expired. Run `/potn` again.", ephemeral: true });
    }
    const player = picker.players.find(row => row.id === picker.selectedPlayerId);
    if (!player) return interaction.reply({ content: "Choose a gamertag first by running `/potn` again.", ephemeral: true });
    const position = String(interaction.values[0] || "");
    await interaction.deferUpdate();
    try {
        const proposed = await proposeFriendlyPotnSession(interaction.client, picker.guildId, picker.clubId, picker.matches, {
            playerId: player.id,
            position,
            positionConfirmed: true,
            proposalId: picker.proposalId,
            startedAt: picker.startedAt
        });
        potnPickers.delete(token);
        await interaction.message.edit({
            content: proposed
                ? `POTN nomination sent to VIP-CHAT: **${proposed.name}** · **${proposed.performanceIndex.toFixed(1)} PI** · **${position}** (${picker.sessionDescription || "Friendly session"}).`
                : "I couldn't create a nomination. Try `/potn` again.",
            components: []
        });
    } catch (error) {
        await interaction.message.edit({ content: error.message || "I couldn't send the POTN nomination to VIP-CHAT.", components: [] });
    }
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
    const friendlyMatches = (matches || [])
        .filter(match => isFriendly(match, clubId))
        .slice()
        .sort((a, b) => Number(a.timestamp || 0) - Number(b.timestamp || 0));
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
            row.source = p;
            row.lastFriendlyPosition = positionLabel(p.pos, positionGroup(p.pos));
            row.lastFriendlyArchetype = p.archetype || archetypes[String(p.archetypeid)] || "Club Star";
            row.lastFriendlyTimestamp = Number(match.timestamp || 0);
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
            lastFriendlyPosition: row.lastFriendlyPosition,
            lastFriendlyArchetype: row.lastFriendlyArchetype,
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
        name: displayCardName(proposal.player_name),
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

function potnComponents(matchId, position = "") {
    return [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`potn_approve:${matchId}`).setLabel("Approve and post").setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`potn_reject:${matchId}`).setLabel("Dismiss").setStyle(ButtonStyle.Secondary)
        ),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`potn_photo:${matchId}`).setLabel("Search player photo").setStyle(ButtonStyle.Primary)
        ),
        positionMenu(`potn_position_adjust:${matchId}`, {
            lastFriendlyPosition: position || "CM",
            lastFriendlyArchetype: "Choose the position for this card"
        }, position, "Choose the final card position before approving.")
    ];
}

function potnDescription(playerName, stats) {
    const positionState = stats.positionConfirmed
        ? `**Card position confirmed: ${stats.position}**`
        : `**Choose the card position below before approving** (suggested from the last friendly: ${stats.position}).`;
    return `**${displayCardName(playerName)}** leads the Performance Index across **${stats.friendlyMatchCount} friendly ${stats.friendlyMatchCount === 1 ? "match" : "matches"}**. Competitive matches are excluded.\n\n${positionState}\n**${stats.performanceIndex.toFixed(1)} PI** · ${stats.position} · ${stats.archetype}\n${stats.goals} goals · ${stats.assists} assists · ${stats.saves} saves · ${stats.rating.toFixed(1)} average match rating\n\nApprove to post the card and a club shout-out in <#${POTN_CHANNEL_ID}>.`;
}

async function proposeFriendlyPotn(client, guildId, match, clubId, options = {}) {
    return proposeFriendlyPotnSession(client, guildId, clubId, [match], options);
}

async function proposeFriendlyPotnSession(client, guildId, clubId, matches, options = {}) {
    const aggregated = aggregateFriendlySession(matches, clubId);
    if (!aggregated) return null;
    const selected = options.playerId
        ? aggregated.players.find(player => player.id === String(options.playerId))
        : aggregated.players[0];
    if (!selected) return null;

    const [playerLink, managerChannel, potnChannel] = await Promise.all([
        db.get("SELECT discord_id, player_name FROM linked_players WHERE guild_id = ? AND player_id = ?", [guildId, selected.id]),
        client.channels.fetch(MANAGER_CHANNEL_ID).catch(() => null),
        client.channels.fetch(POTN_CHANNEL_ID).catch(() => null)
    ]);
    if (!managerChannel?.isTextBased() || !potnChannel?.isTextBased()) {
        throw new Error("The bot cannot access the configured VIP-CHAT or POTN channel.");
    }
    const playerDiscordId = playerLink?.discord_id || null;
    const rawArchetype = selected.lastFriendlyArchetype || selected.source?.archetype || archetypes[String(selected.source?.archetypeid)] || "Club Star";
    const lastFriendlyPosition = selected.lastFriendlyPosition || positionLabel(selected.position, selected.group);
    const position = positionLabel(options.position || lastFriendlyPosition, selected.group);
    const cardGroup = positionGroup(position);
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
        group: cardGroup,
        archetype: rawArchetype,
        lastFriendlyPosition,
        positionConfirmed: Boolean(options.positionConfirmed),
        clubName,
        attributes: attributesFor(selected.pi, position, rawArchetype, `${clubId}:${selected.id}:${matchId}:${position}`),
        photoUrl: null
    };
    const inserted = await db.run(
        `INSERT OR IGNORE INTO potn_proposals
         (guild_id, club_id, match_id, player_id, player_name, player_discord_id, stats_json, manager_channel_id, potn_channel_id, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        [guildId, String(clubId), matchId, selected.id, displayCardName(playerLink?.player_name || selected.name), playerDiscordId, JSON.stringify(stats), MANAGER_CHANNEL_ID, POTN_CHANNEL_ID, Date.now()]
    );
    if (!inserted.changes) return null;

    const proposal = {
        guild_id: guildId,
        club_id: String(clubId),
        match_id: matchId,
        player_id: selected.id,
        player_name: displayCardName(playerLink?.player_name || selected.name)
    };
    try {
        const image = await cardForProposal(proposal, stats);
        const mention = playerDiscordId ? `<@${playerDiscordId}> · **${proposal.player_name}**` : `**${proposal.player_name}**`;
        const message = await managerChannel.send({
            content: `🌟 POTN recommendation for ${mention}`,
            embeds: [new EmbedBuilder()
                .setColor(0xff7b23)
                .setTitle("Player of the Night · Manager approval")
                .setDescription(potnDescription(proposal.player_name, stats))
                .setImage("attachment://potn-card.png")
                .setFooter({ text: "Performance Index is calculated from friendly matches in this session" })],
            files: [new AttachmentBuilder(image, { name: "potn-card.png" })],
            components: potnComponents(matchId, stats.position)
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
    let stats = {};
    try { stats = JSON.parse(proposal.stats_json || "{}"); } catch {}
    if (!stats.positionConfirmed) {
        return interaction.reply({ content: "Choose the card position from the menu first. The card will then refresh for approval.", ephemeral: true });
    }
    const channel = await interaction.client.channels.fetch(POTN_CHANNEL_ID).catch(() => null);
    if (!channel?.isTextBased()) return interaction.reply({ content: "I can't access the Player of the Night channel. Check that the bot can view, send messages and attach files there.", ephemeral: true });
    const claimed = await db.run("UPDATE potn_proposals SET status = 'posting' WHERE guild_id = ? AND match_id = ? AND status = 'pending'", [interaction.guildId, matchId]);
    if (!claimed.changes) return interaction.reply({ content: "Another manager has already resolved this proposal.", ephemeral: true });
    try {
        const image = await cardForProposal(proposal, stats);
        const mention = proposal.player_discord_id ? `<@${proposal.player_discord_id}>` : `**${displayCardName(proposal.player_name)}**`;
        await channel.send({
            content: `🌟 ${mention} · **${displayCardName(proposal.player_name)}** is FC Valenza's Player of the Night!\n\nA brilliant shift in the friendlies: **${stats.goals || 0} goals, ${stats.assists || 0} assists**, and a **${n(stats.performanceIndex).toFixed(1)} Performance Index** across ${stats.friendlyMatchCount || 1} ${stats.friendlyMatchCount === 1 ? "match" : "matches"}. The whole club noticed — congratulations! 👏`,
            files: [new AttachmentBuilder(image, { name: "player-of-the-night.png" })]
        });
    } catch (error) {
        await db.run("UPDATE potn_proposals SET status = 'pending' WHERE guild_id = ? AND match_id = ? AND status = 'posting'", [interaction.guildId, matchId]);
        return interaction.reply({ content: "I couldn't post the POTN card. The nomination is still pending; check the channel permissions and retry.", ephemeral: true });
    }
    await db.run("UPDATE potn_proposals SET status = 'approved', resolved_at = ? WHERE guild_id = ? AND match_id = ?", [Date.now(), interaction.guildId, matchId]);
    return interaction.update({ content: `Approved and posted in <#${POTN_CHANNEL_ID}>.`, embeds: interaction.message.embeds, components: [] });
}

async function handlePotnPositionAdjust(interaction) {
    if (!canUseAdminCommands(interaction)) return interaction.reply({ content: "Only a server administrator or Manager can choose the POTN card position.", ephemeral: true });
    const matchId = interaction.customId.split(":")[1];
    const proposal = await db.get("SELECT * FROM potn_proposals WHERE guild_id = ? AND match_id = ? AND status = 'pending'", [interaction.guildId, matchId]);
    if (!proposal) return interaction.reply({ content: "This Player of the Night proposal is no longer pending.", ephemeral: true });
    const selectedPosition = String(interaction.values[0] || "");
    if (!POTN_POSITIONS.some(([value]) => value === selectedPosition)) return interaction.reply({ content: "Choose a listed position for the card.", ephemeral: true });
    await interaction.deferUpdate();
    let stats = {};
    try { stats = JSON.parse(proposal.stats_json || "{}"); } catch {}
    stats.position = selectedPosition;
    stats.group = positionGroup(selectedPosition);
    stats.positionConfirmed = true;
    stats.attributes = attributesFor(stats.performanceIndex, selectedPosition, stats.archetype, `${proposal.club_id}:${proposal.player_id}:${proposal.match_id}:${selectedPosition}`);
    await db.run("UPDATE potn_proposals SET stats_json = ? WHERE guild_id = ? AND match_id = ? AND status = 'pending'", [JSON.stringify(stats), interaction.guildId, matchId]);
    try {
        const image = await cardForProposal(proposal, stats);
        const embed = EmbedBuilder.from(interaction.message.embeds[0])
            .setDescription(potnDescription(proposal.player_name, stats))
            .setImage("attachment://potn-card.png");
        await interaction.message.edit({
            embeds: [embed],
            files: [new AttachmentBuilder(image, { name: "potn-card.png" })],
            attachments: [],
            components: potnComponents(matchId, selectedPosition)
        });
    } catch (error) {
        await db.run("UPDATE potn_proposals SET stats_json = ? WHERE guild_id = ? AND match_id = ? AND status = 'pending'", [JSON.stringify({ ...stats, positionConfirmed: false }), interaction.guildId, matchId]);
        await interaction.followUp({ content: `I couldn't refresh the card preview: ${error.message}`, ephemeral: true }).catch(() => null);
    }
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
        await message.edit({ embeds: [embed], files: [new AttachmentBuilder(image, { name: "potn-card.png" })], attachments: [], components: potnComponents(matchId, stats.position) });
    }
    return interaction.editReply(`Updated the POTN preview with a photo of **${search}**.`);
}

module.exports = {
    proposeFriendlyPotn,
    proposeFriendlyPotnSession,
    aggregateFriendlySession,
    startPotnPlayerSelection,
    handlePotnGamertagSelect,
    handlePotnManualPositionSelect,
    handlePotnButton,
    handlePotnPositionAdjust,
    handlePotnModal
};
