const {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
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
const { isEligibleAwardMatch, normalizeFriendlyScore } = require("../Utils/matchScore");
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
        photoUrl: options.photoUrl || null,
        sessionDescription: options.sessionDescription,
        userId: interaction.user.id,
        selectedPlayerId: null
    });
    for (const [key, picker] of potnPickers) {
        if (Date.now() - picker.createdAt > 15 * 60 * 1000) potnPickers.delete(key);
    }
    const selected = options.selectedPlayerId
        ? aggregated.players.find(player => player.id === String(options.selectedPlayerId))
        : null;
    if (selected) {
        potnPickers.get(token).selectedPlayerId = selected.id;
        return interaction.editReply({
            content: `Selected **${selected.name}** from ${options.sessionDescription || "this friendly session"}. Choose the card position.`,
            components: [positionMenu(`potn_pick_position:${token}`, selected)]
        });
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
        const proposed = picker.sourceProposal
            ? await proposePotnFromCandidate(interaction.client, picker, player, position)
            : await proposeFriendlyPotnSession(interaction.client, picker.guildId, picker.clubId, picker.matches, {
                playerId: player.id,
                position,
                positionConfirmed: true,
                proposalId: picker.proposalId,
                startedAt: picker.startedAt,
                photoUrl: picker.photoUrl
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

async function proposePotnFromCandidate(client, picker, player, position) {
    const source = picker.sourceProposal;
    const stats = {
        ...picker.sourceStats,
        goals: n(player.goals),
        assists: n(player.assists),
        saves: n(player.saves),
        rating: n(player.rating),
        performanceIndex: n(player.performanceIndex),
        apps: n(player.apps),
        position,
        group: positionGroup(position),
        archetype: player.archetype || "Club Star",
        lastFriendlyPosition: player.position || position,
        positionConfirmed: true,
        attributes: attributesFor(
            player.performanceIndex,
            position,
            player.archetype || "Club Star",
            `${picker.clubId}:${player.id}:${source.match_id}:${position}:${Date.now()}`
        ),
        photoUrl: null
    };
    const matchId = `potn-manual-${picker.guildId}-${picker.clubId}-${Date.now()}`;
    const playerLink = await db.get(
        "SELECT discord_id, player_name FROM linked_players WHERE guild_id = ? AND player_id = ?",
        [picker.guildId, String(player.id)]
    );
    const [managerChannel, potnChannel] = await Promise.all([
        client.channels.fetch(MANAGER_CHANNEL_ID).catch(() => null),
        client.channels.fetch(POTN_CHANNEL_ID).catch(() => null)
    ]);
    if (!managerChannel?.isTextBased() || !potnChannel?.isTextBased()) {
        throw new Error("The bot cannot access the configured VIP-CHAT or POTN channel.");
    }
    const playerName = displayCardName(playerLink?.player_name || player.name);
    const inserted = await db.run(
        `INSERT OR IGNORE INTO potn_proposals
         (guild_id, club_id, match_id, player_id, player_name, player_discord_id, stats_json, manager_channel_id, potn_channel_id, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        [picker.guildId, picker.clubId, matchId, String(player.id), playerName, playerLink?.discord_id || null, JSON.stringify(stats), MANAGER_CHANNEL_ID, POTN_CHANNEL_ID, Date.now()]
    );
    if (!inserted.changes) throw new Error("I couldn't create this POTN nomination. Please try again.");

    const proposal = {
        guild_id: picker.guildId,
        club_id: picker.clubId,
        match_id: matchId,
        player_id: String(player.id),
        player_name: playerName
    };
    try {
        const image = await cardForProposal(proposal, stats);
        const mention = playerLink?.discord_id ? `<@${playerLink.discord_id}> · **${playerName}**` : `**${playerName}**`;
        const message = await managerChannel.send({
            content: `🌟 Manual POTN nomination for ${mention}`,
            embeds: [new EmbedBuilder()
                .setColor(0xff7b23)
                .setTitle("Player of the Night · Manager approval")
                .setDescription(potnDescription(playerName, stats))
                .setImage("attachment://potn-card.png")
                .setFooter({ text: "Performance Index is calculated from friendly matches in this session" })],
            files: [new AttachmentBuilder(image, { name: "potn-card.png" })],
            components: potnComponents(matchId, position, Array.isArray(stats.voteCandidates) && stats.voteCandidates.length > 0 && stats.voteCandidates.length <= 100)
        });
        await db.run("UPDATE potn_proposals SET message_id = ? WHERE guild_id = ? AND match_id = ?", [message.id, picker.guildId, matchId]);
    } catch (error) {
        await db.run("UPDATE potn_proposals SET status = 'failed', resolved_at = ? WHERE guild_id = ? AND match_id = ?", [Date.now(), picker.guildId, matchId]);
        throw error;
    }
    return { name: playerName, performanceIndex: stats.performanceIndex };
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
        .map(match => normalizeFriendlyScore(match, clubId))
        .filter(match => isFriendly(match, clubId) && isEligibleAwardMatch(match, 15))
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
    const response = await fetch(url, {
        headers: { "User-Agent": "FCValenza-App/1.0 (POTN card images)" },
        signal: AbortSignal.timeout(10000)
    }).catch(() => null);
    if (!response?.ok) return null;
    const contentType = String(response.headers.get("content-type") || "").toLowerCase();
    if (!contentType.startsWith("image/")) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    return buffer.length && buffer.length <= 10 * 1024 * 1024 ? buffer : null;
}

async function cardForProposal(proposal, stats) {
    const photoBuffer = await imageBuffer(stats.photoUrl);
    if (stats.photoUrl && !photoBuffer) {
        throw new Error("I couldn't read that uploaded photo. Use a PNG, JPG, or WebP image under 10 MB and try again.");
    }
    let clubBadgeBuffer = null;
    const badgeUrl = await getCrestUrl(proposal.club_id).catch(() => null);
    if (badgeUrl) clubBadgeBuffer = await imageBuffer(badgeUrl);
    return buildFutPlayerCard({
        name: displayCardName(proposal.player_name),
        position: stats.position || "CM",
        positionGroup: stats.group || "MDF",
        archetype: stats.archetype || "Club Star",
        overall: Math.min(99, Math.round(n(stats.performanceIndex || 75) + 4)),
        attributes: stats.attributes,
        seed: `${proposal.club_id}:${proposal.player_id}:${proposal.match_id}`,
        clubName: stats.clubName || "FC VALENZA",
        subtitle: "PLAYER OF THE NIGHT",
        photoBuffer,
        clubBadgeBuffer
    });
}

function potnComponents(matchId, position = "", voteAllowed = false) {
    return [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`potn_approve:${matchId}`).setLabel("Approve and post").setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`potn_reject:${matchId}`).setLabel("Dismiss").setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId(`potn_vote:${matchId}`).setLabel("Send to public vote").setStyle(ButtonStyle.Primary).setDisabled(!voteAllowed)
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
    const voteOption = stats.voteCandidates?.some(player => player.apps >= 2)
        ? "Choose **Send to public vote** to let the club vote for anyone with 2+ friendly appearances, or approve this recommendation directly."
        : "Approve to post this recommendation directly.";
    return `**${displayCardName(playerName)}** leads the Performance Index across **${stats.friendlyMatchCount} friendly ${stats.friendlyMatchCount === 1 ? "match" : "matches"}**. Competitive matches are excluded.\n\n${positionState}\n**${stats.performanceIndex.toFixed(1)} PI** · ${stats.position} · ${stats.archetype}\n${stats.goals} goals · ${stats.assists} assists · ${stats.saves} saves · ${stats.rating.toFixed(1)} average match rating\n\n${voteOption} A public vote can be sent to a channel you choose.`;
}

function potnAnnouncement(mention, stats) {
    const matches = `${stats.friendlyMatchCount || 1} friendly ${(stats.friendlyMatchCount || 1) === 1 ? "match" : "matches"}`;
    const pi = n(stats.performanceIndex).toFixed(1);
    const goals = n(stats.goals);
    const assists = n(stats.assists);
    const savesCount = n(stats.saves);
    const lines = [
        `🌟 ${mention} is FC Valenza's Player of the Night! Across ${matches}, they delivered **${pi} PI**, **${goals} goals** and **${assists} assists**${savesCount ? `, plus ${savesCount} saves` : ""}. The club's got its new standout — congratulations! 👏`,
        `🏅 Player of the Night goes to ${mention}! They led the friendly session with a **${pi} Performance Index** across ${matches}, contributing **${goals} goals** and **${assists} assists**${savesCount ? `, plus ${savesCount} saves` : ""}. What a shift!`,
        `✨ The spotlight is on ${mention} — FC Valenza's Player of the Night. **${pi} PI** over ${matches}, with **${goals} goals** and **${assists} assists**${savesCount ? ` and ${savesCount} saves` : ""}. Well played!`,
        `👏 Give it up for ${mention}, our Player of the Night! They stood out across ${matches} with **${pi} PI**, **${goals} goals** and **${assists} assists**${savesCount ? `, plus ${savesCount} saves` : ""}. A top performance from start to finish!`,
        `🔥 POTN: ${mention}! They set the standard in the friendlies with a **${pi} Performance Index** across ${matches} (**${goals} goals, ${assists} assists**${savesCount ? `, ${savesCount} saves` : ""}). Congratulations on a huge night!`
    ];
    return `@everyone\n${lines[Math.floor(Math.random() * lines.length)]}`;
}

function publicVoteComponents(pollId, candidates) {
    const chunks = [];
    for (let index = 0; index < candidates.length; index += 25) chunks.push(candidates.slice(index, index + 25));
    if (chunks.length > 4) return null;
    const rows = chunks.map((chunk, index) => new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(`potn_vote_player:${pollId}:${index}`)
            .setPlaceholder(chunks.length === 1 ? "Cast or change your POTN vote" : `Cast your POTN vote · list ${index + 1}/${chunks.length}`)
            .addOptions(chunk.map(player => ({
                label: String(player.name).slice(0, 100),
                value: String(player.id).slice(0, 100),
                description: `${player.apps} friendlies · ${n(player.performanceIndex).toFixed(1)} PI · ${player.archetype || "Club Star"}`.slice(0, 100)
            })))
    ));
    rows.push(new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`potn_vote_close:${pollId}`).setLabel("Close vote and award POTN").setStyle(ButtonStyle.Secondary)
    ));
    return rows;
}

function publicVotePositionMenu(pollId, position = "") {
    return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
        .setCustomId(`potn_vote_position:${pollId}`)
        .setPlaceholder("Choose the winner's card position")
        .addOptions(POTN_POSITIONS.map(([value, label]) => ({
            label: `${label} (${value})`, value,
            description: "Choose the position for the winning POTN card.",
            default: value === position
        }))));
}

function publicVoteEmbed(candidates, counts = new Map(), closed = false, winner = null) {
    const results = candidates.map(player => ({ ...player, votes: Number(counts.get(String(player.id)) || 0) }))
        .sort((a, b) => b.votes - a.votes || n(b.performanceIndex) - n(a.performanceIndex));
    const total = results.reduce((sum, player) => sum + player.votes, 0);
    const lines = total
        ? results.slice(0, 8).map((player, index) => `**${index + 1}. ${player.name}** · ${player.votes} vote${player.votes === 1 ? "" : "s"}`).join("\n")
        : "No votes yet. Cast your vote using the dropdown menu below.";
    return new EmbedBuilder()
        .setColor(closed ? 0xffcf52 : 0x29c9ff)
        .setTitle(closed ? "Player of the Night · Vote closed" : "Player of the Night · Public vote")
        .setDescription(`${closed ? `Voting is closed.${winner ? `\n\n**Public vote winner: ${winner.name}**` : ""}` : `Choose from **${candidates.length} players** who made at least **2 appearances** in the friendly session. You may change your vote at any time.`}\n\n${lines}\n\n**${total} vote${total === 1 ? "" : "s"} cast**`)
        .setFooter({ text: closed ? "The manager is preparing the Player of the Night card." : "Each person gets one vote; selecting again changes your vote." });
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
    const linkedRows = await db.all("SELECT player_id, discord_id, player_name FROM linked_players WHERE guild_id = ?", [guildId]);
    const linkByPlayerId = new Map(linkedRows.map(link => [String(link.player_id), link]));
    const playerDiscordId = playerLink?.discord_id || null;
    const rawArchetype = selected.lastFriendlyArchetype || selected.source?.archetype || archetypes[String(selected.source?.archetypeid)] || "Club Star";
    const lastFriendlyPosition = selected.lastFriendlyPosition || positionLabel(selected.position, selected.group);
    const position = positionLabel(options.position || lastFriendlyPosition, selected.group);
    const cardGroup = positionGroup(position);
    const latest = aggregated.matches[aggregated.matches.length - 1];
    const startedAt = Number(options.startedAt || aggregated.matches[0]?.timestamp || Date.now());
    const matchId = String(options.proposalId || `potn-${guildId}-${clubId}-${startedAt}`);
    const clubName = latest?.clubs?.[String(clubId)]?.details?.name || "FC Valenza";
    const voteCandidates = aggregated.players.filter(player => player.apps >= 2).map(player => {
        const playerPosition = player.lastFriendlyPosition || positionLabel(player.position, player.group);
        const link = linkByPlayerId.get(String(player.id));
        return {
            id: String(player.id),
            name: displayCardName(link?.player_name || player.name),
            discordId: link?.discord_id || null,
            apps: player.apps,
            goals: player.goals,
            assists: player.assists,
            saves: player.saves,
            rating: player.rating,
            performanceIndex: player.pi,
            position: playerPosition,
            group: positionGroup(playerPosition),
            archetype: player.lastFriendlyArchetype || "Club Star",
            clubName,
            attributes: attributesFor(player.pi, playerPosition, player.lastFriendlyArchetype || "Club Star", `${clubId}:${player.id}:${matchId}:${playerPosition}`)
        };
    });
    const sessionCandidates = aggregated.players.map(player => {
        const playerPosition = player.lastFriendlyPosition || positionLabel(player.position, player.group);
        const link = linkByPlayerId.get(String(player.id));
        const archetype = player.lastFriendlyArchetype || "Club Star";
        return {
            id: String(player.id),
            name: displayCardName(link?.player_name || player.name),
            discordId: link?.discord_id || null,
            apps: player.apps,
            goals: player.goals,
            assists: player.assists,
            saves: player.saves,
            rating: player.rating,
            performanceIndex: player.pi,
            position: playerPosition,
            group: positionGroup(playerPosition),
            archetype,
            clubName,
            attributes: attributesFor(player.pi, playerPosition, archetype, `${clubId}:${player.id}:${matchId}:${playerPosition}`)
        };
    });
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
        voteCandidates,
        sessionCandidates,
        attributes: attributesFor(selected.pi, position, rawArchetype, `${clubId}:${selected.id}:${matchId}:${position}`),
        photoUrl: options.photoUrl || null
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
            components: potnComponents(matchId, stats.position, voteCandidates.length > 0 && voteCandidates.length <= 100)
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
    if (action === "potn_approve") {
        const activeVote = await db.get("SELECT poll_id FROM potn_public_polls WHERE guild_id = ? AND source_match_id = ? AND status IN ('open', 'closing')", [interaction.guildId, matchId]);
        if (activeVote) return interaction.reply({ content: "A public vote is in progress. Close it and award the vote winner, or dismiss this POTN recommendation.", ephemeral: true });
    }
    if (action === "potn_photo") return interaction.showModal(photoSearchModal(matchId));
    if (action === "potn_reject") {
        const dismissed = await db.run("UPDATE potn_proposals SET status = 'dismissed', resolved_at = ? WHERE guild_id = ? AND match_id = ? AND status = 'pending'", [Date.now(), interaction.guildId, matchId]);
        if (!dismissed.changes) return interaction.reply({ content: "Another manager has already resolved this proposal.", ephemeral: true });
        let stats = {};
        try { stats = JSON.parse(proposal.stats_json || "{}"); } catch {}
        const activeVote = await db.get("SELECT * FROM potn_public_polls WHERE guild_id = ? AND source_match_id = ? AND status IN ('open', 'closing')", [interaction.guildId, matchId]);
        if (activeVote) {
            await db.run("UPDATE potn_public_polls SET status = 'cancelled', closed_at = ? WHERE poll_id = ?", [Date.now(), activeVote.poll_id]);
            const voteChannel = await interaction.client.channels.fetch(activeVote.channel_id).catch(() => null);
            const voteMessage = voteChannel?.isTextBased() ? await voteChannel.messages.fetch(activeVote.message_id).catch(() => null) : null;
            if (voteMessage) await voteMessage.edit({ content: "POTN public vote · cancelled", components: [] }).catch(() => null);
        }
        await interaction.update({ content: "Player of the Night recommendation dismissed.", embeds: interaction.message.embeds, components: [] });
        const candidates = (Array.isArray(stats.sessionCandidates) ? stats.sessionCandidates : [])
            .slice(0, 25)
            .map(player => ({
                ...player,
                pi: n(player.performanceIndex),
                lastFriendlyPosition: player.position,
                lastFriendlyArchetype: player.archetype
            }));
        if (!candidates.length) {
            return interaction.followUp({
                content: "To nominate your own POTN, run `/potn` and choose the friendly session. This older recommendation doesn’t contain the player list needed to open its dropdown.",
                ephemeral: true
            });
        }
        const token = randomBytes(8).toString("hex");
        const sessionDescription = `${n(stats.friendlyMatchCount)} friendly ${n(stats.friendlyMatchCount) === 1 ? "match" : "matches"} from this session`;
        potnPickers.set(token, {
            createdAt: Date.now(),
            guildId: interaction.guildId,
            clubId: String(proposal.club_id),
            players: candidates,
            sourceProposal: proposal,
            sourceStats: stats,
            sessionDescription,
            userId: interaction.user.id,
            selectedPlayerId: null
        });
        for (const [key, picker] of potnPickers) {
            if (Date.now() - picker.createdAt > 15 * 60 * 1000) potnPickers.delete(key);
        }
        return interaction.followUp({
            content: `The suggestion is dismissed. Pick your own POTN for ${sessionDescription}, then choose the card position.`,
            components: [gamertagMenu(token, candidates)],
            ephemeral: true
        });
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
            content: potnAnnouncement(mention, stats),
            allowedMentions: { parse: ["everyone"], users: proposal.player_discord_id ? [String(proposal.player_discord_id)] : [] },
            files: [new AttachmentBuilder(image, { name: "player-of-the-night.png" })]
        });
    } catch (error) {
        await db.run("UPDATE potn_proposals SET status = 'pending' WHERE guild_id = ? AND match_id = ? AND status = 'posting'", [interaction.guildId, matchId]);
        return interaction.reply({ content: "I couldn't post the POTN card. The nomination is still pending; check the channel permissions and retry.", ephemeral: true });
    }
    await db.run("UPDATE potn_proposals SET status = 'approved', resolved_at = ? WHERE guild_id = ? AND match_id = ?", [Date.now(), interaction.guildId, matchId]);
    return interaction.update({ content: `Approved and posted in <#${POTN_CHANNEL_ID}>.`, embeds: interaction.message.embeds, components: [] });
}

async function handlePotnVoteButton(interaction) {
    if (!canUseAdminCommands(interaction)) return interaction.reply({ content: "Only a server administrator or Manager can start or close a POTN vote.", ephemeral: true });
    const [action, id] = interaction.customId.split(":");
    if (action === "potn_vote") {
        const proposal = await db.get("SELECT * FROM potn_proposals WHERE guild_id = ? AND match_id = ? AND status = 'pending'", [interaction.guildId, id]);
        if (!proposal) return interaction.reply({ content: "This POTN recommendation is no longer pending.", ephemeral: true });
        let stats = {};
        try { stats = JSON.parse(proposal.stats_json || "{}"); } catch {}
        const candidates = Array.isArray(stats.voteCandidates) ? stats.voteCandidates.filter(player => player.apps >= 2) : [];
        if (!candidates.length) return interaction.reply({ content: "There are no players with at least two friendly appearances in this session.", ephemeral: true });
        if (candidates.length > 100) return interaction.reply({ content: "This session has more than 100 eligible players, beyond Discord's dropdown limit. I can't open the vote yet.", ephemeral: true });
        const existing = await db.get("SELECT * FROM potn_public_polls WHERE guild_id = ? AND source_match_id = ? AND status IN ('open', 'closing')", [interaction.guildId, id]);
        if (existing) return interaction.reply({ content: `A public vote is already open or being finalised in <#${existing.channel_id}>.`, ephemeral: true });
        const botMember = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
        const channels = [...interaction.guild.channels.cache.values()]
            .filter(channel => [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel.type))
            .filter(channel => {
                const permissions = botMember ? channel.permissionsFor(botMember) : null;
                return permissions?.has(["ViewChannel", "SendMessages", "EmbedLinks", "AttachFiles", "MentionEveryone"]);
            })
            .sort((a, b) => a.name.localeCompare(b.name))
            .slice(0, 25);
        if (!channels.length) return interaction.reply({ content: "I can't find a channel where I can post, attach the POTN card, and mention @everyone. Check my channel permissions.", ephemeral: true });
        const menu = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
            .setCustomId(`potn_vote_channel:${id}`)
            .setPlaceholder("Choose where to post the public vote")
            .addOptions(channels.map(channel => ({ label: `#${channel.name}`.slice(0, 100), value: channel.id, description: "Post the public Player of the Night vote here" }))));
        return interaction.reply({ content: `Choose a channel for the public vote. It will tag @everyone and include all ${candidates.length} players who appeared in at least two friendlies.`, components: [menu], ephemeral: true });
    }

    const poll = await db.get("SELECT * FROM potn_public_polls WHERE guild_id = ? AND poll_id = ? AND status = 'open'", [interaction.guildId, id]);
    if (!poll) return interaction.reply({ content: "This public vote is already closed or unavailable.", ephemeral: true });
    const proposal = await db.get("SELECT status FROM potn_proposals WHERE guild_id = ? AND match_id = ?", [interaction.guildId, poll.source_match_id]);
    if (proposal?.status !== "pending") return interaction.reply({ content: "This POTN recommendation has already been approved or dismissed.", ephemeral: true });
    let candidates = [];
    try { candidates = JSON.parse(poll.candidates_json || "[]"); } catch {}
    const counts = new Map((await db.all("SELECT player_id, COUNT(*) AS votes FROM potn_public_votes WHERE poll_id = ? GROUP BY player_id", [id])).map(row => [String(row.player_id), Number(row.votes)]));
    const winner = candidates.map(player => ({ ...player, votes: counts.get(String(player.id)) || 0 }))
        .sort((a, b) => b.votes - a.votes || n(b.performanceIndex) - n(a.performanceIndex))[0];
    if (!winner?.votes) return interaction.reply({ content: "No votes have been cast yet. The public vote is still open.", ephemeral: true });
    const closed = await db.run("UPDATE potn_public_polls SET status = 'closing', winner_player_id = ? WHERE guild_id = ? AND poll_id = ? AND status = 'open'", [String(winner.id), interaction.guildId, id]);
    if (!closed.changes) return interaction.reply({ content: "Another manager is already closing this vote.", ephemeral: true });
    const channel = await interaction.client.channels.fetch(poll.channel_id).catch(() => null);
    const message = channel?.isTextBased() ? await channel.messages.fetch(poll.message_id).catch(() => null) : null;
    if (message) {
        await message.edit({ content: "POTN public vote · voting closed", embeds: [publicVoteEmbed(candidates, counts, true, winner)], components: [] });
    }
    return interaction.reply({
        content: `The public vote winner is **${winner.name}** with **${winner.votes} vote${winner.votes === 1 ? "" : "s"}**. Choose the position for their POTN card before it is posted.`,
        components: [publicVotePositionMenu(id, winner.position)],
        ephemeral: true
    });
}

async function handlePotnVoteChannelSelect(interaction) {
    if (!canUseAdminCommands(interaction)) return interaction.reply({ content: "Only a server administrator or Manager can start a POTN public vote.", ephemeral: true });
    const matchId = interaction.customId.split(":")[1];
    const proposal = await db.get("SELECT * FROM potn_proposals WHERE guild_id = ? AND match_id = ? AND status = 'pending'", [interaction.guildId, matchId]);
    if (!proposal) return interaction.reply({ content: "This POTN recommendation is no longer pending.", ephemeral: true });
    let stats = {};
    try { stats = JSON.parse(proposal.stats_json || "{}"); } catch {}
    const candidates = Array.isArray(stats.voteCandidates) ? stats.voteCandidates.filter(player => player.apps >= 2) : [];
    if (!candidates.length || candidates.length > 100) return interaction.reply({ content: "The session no longer has a usable list of eligible players for a vote.", ephemeral: true });
    const channel = await interaction.guild.channels.fetch(interaction.values[0]).catch(() => null);
    if (!channel || ![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel.type)) return interaction.reply({ content: "Choose a standard text or announcement channel.", ephemeral: true });
    const botMember = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
    const permissions = botMember ? channel.permissionsFor(botMember) : null;
    if (!permissions?.has(["ViewChannel", "SendMessages", "EmbedLinks", "AttachFiles", "MentionEveryone"])) {
        return interaction.reply({ content: `I need permission to post, attach the POTN card, and mention @everyone in <#${channel.id}>.`, ephemeral: true });
    }
    const existing = await db.get("SELECT * FROM potn_public_polls WHERE guild_id = ? AND source_match_id = ?", [interaction.guildId, matchId]);
    if (existing && existing.status !== "failed") return interaction.reply({ content: "A public vote has already been created for this POTN recommendation.", ephemeral: true });
    const pollId = existing?.poll_id || randomBytes(9).toString("hex");
    if (existing) {
        await db.run("DELETE FROM potn_public_votes WHERE poll_id = ?", [pollId]);
        await db.run("UPDATE potn_public_polls SET channel_id = ?, message_id = NULL, candidates_json = ?, winner_player_id = NULL, status = 'open', created_at = ?, closed_at = NULL WHERE poll_id = ?", [channel.id, JSON.stringify(candidates), Date.now(), pollId]);
    } else {
        const inserted = await db.run(
            "INSERT INTO potn_public_polls (poll_id, guild_id, source_match_id, channel_id, candidates_json, status, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)",
            [pollId, interaction.guildId, matchId, channel.id, JSON.stringify(candidates), Date.now()]
        );
        if (!inserted.changes) return interaction.reply({ content: "I couldn't create the public vote. Try again from the manager recommendation.", ephemeral: true });
    }
    try {
        const message = await channel.send({
            content: "@everyone · Vote for your Player of the Night",
            allowedMentions: { parse: ["everyone"] },
            embeds: [publicVoteEmbed(candidates)],
            components: publicVoteComponents(pollId, candidates)
        });
        await db.run("UPDATE potn_public_polls SET message_id = ? WHERE poll_id = ?", [message.id, pollId]);
        return interaction.update({ content: `Public POTN vote posted in <#${channel.id}> and @everyone was tagged.`, components: [] });
    } catch (error) {
        await db.run("UPDATE potn_public_polls SET status = 'failed', closed_at = ? WHERE poll_id = ?", [Date.now(), pollId]);
        console.error("Could not create POTN public vote:", error);
        return interaction.update({ content: `I couldn't post the vote in <#${channel.id}>. Check my channel permissions and try again.`, components: [] });
    }
}

async function handlePotnPublicVoteSelect(interaction) {
    const [, pollId] = interaction.customId.split(":");
    const poll = await db.get("SELECT * FROM potn_public_polls WHERE guild_id = ? AND poll_id = ? AND status = 'open'", [interaction.guildId, pollId]);
    if (!poll) return interaction.reply({ content: "This POTN vote is closed.", ephemeral: true });
    let candidates = [];
    try { candidates = JSON.parse(poll.candidates_json || "[]"); } catch {}
    const player = candidates.find(candidate => String(candidate.id) === String(interaction.values[0]));
    if (!player) return interaction.reply({ content: "That player is not in the eligible vote list.", ephemeral: true });
    await interaction.deferReply({ ephemeral: true });
    await db.run(
        "INSERT INTO potn_public_votes (poll_id, guild_id, user_id, player_id, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(poll_id, user_id) DO UPDATE SET player_id = excluded.player_id, created_at = excluded.created_at",
        [pollId, interaction.guildId, interaction.user.id, String(player.id), Date.now()]
    );
    const rows = await db.all("SELECT player_id, COUNT(*) AS votes FROM potn_public_votes WHERE poll_id = ? GROUP BY player_id", [pollId]);
    const counts = new Map(rows.map(row => [String(row.player_id), Number(row.votes)]));
    const channel = await interaction.client.channels.fetch(poll.channel_id).catch(() => null);
    const message = channel?.isTextBased() ? await channel.messages.fetch(poll.message_id).catch(() => null) : null;
    if (message) await message.edit({ embeds: [publicVoteEmbed(candidates, counts)], components: publicVoteComponents(pollId, candidates) });
    return interaction.editReply(`Your vote for **${player.name}** has been counted. You can vote again to change your choice.`);
}

async function handlePotnVotePositionSelect(interaction) {
    if (!canUseAdminCommands(interaction)) return interaction.reply({ content: "Only a server administrator or Manager can finish the POTN public vote.", ephemeral: true });
    const pollId = interaction.customId.split(":")[1];
    const poll = await db.get("SELECT * FROM potn_public_polls WHERE guild_id = ? AND poll_id = ? AND status = 'closing'", [interaction.guildId, pollId]);
    if (!poll) return interaction.reply({ content: "This public vote is no longer awaiting its card position.", ephemeral: true });
    const position = String(interaction.values[0] || "");
    if (!POTN_POSITIONS.some(([value]) => value === position)) return interaction.reply({ content: "Choose one of the listed player positions.", ephemeral: true });
    const proposal = await db.get("SELECT * FROM potn_proposals WHERE guild_id = ? AND match_id = ?", [interaction.guildId, poll.source_match_id]);
    if (!proposal) return interaction.reply({ content: "The original POTN session is no longer available.", ephemeral: true });
    let candidates = [];
    try { candidates = JSON.parse(poll.candidates_json || "[]"); } catch {}
    const winner = candidates.find(candidate => String(candidate.id) === String(poll.winner_player_id));
    if (!winner) return interaction.reply({ content: "I couldn't find the public vote winner in the session data.", ephemeral: true });
    await interaction.deferUpdate();
    const stats = {
        goals: n(winner.goals), assists: n(winner.assists), saves: n(winner.saves), rating: n(winner.rating),
        performanceIndex: n(winner.performanceIndex), apps: n(winner.apps), friendlyMatchCount: n(winner.apps),
        position, group: positionGroup(position), archetype: winner.archetype || "Club Star", clubName: winner.clubName || "FC Valenza",
        positionConfirmed: true,
        attributes: attributesFor(winner.performanceIndex, position, winner.archetype, `${proposal.club_id}:${winner.id}:${pollId}:${position}`)
    };
    const cardProposal = { club_id: proposal.club_id, match_id: pollId, player_id: winner.id, player_name: displayCardName(winner.name) };
    const channel = await interaction.client.channels.fetch(poll.channel_id).catch(() => null);
    if (!channel?.isTextBased()) return interaction.followUp({ content: "I can't access the channel where this POTN vote was posted.", ephemeral: true });
    let linked;
    try {
        const image = await cardForProposal(cardProposal, stats);
        linked = winner.discordId || (await db.get("SELECT discord_id FROM linked_players WHERE guild_id = ? AND player_id = ?", [interaction.guildId, String(winner.id)]))?.discord_id;
        const mention = linked ? `<@${linked}> · **${displayCardName(winner.name)}**` : `**${displayCardName(winner.name)}**`;
        await channel.send({
            content: potnAnnouncement(mention, stats),
            allowedMentions: { parse: ["everyone"], users: linked ? [String(linked)] : [] },
            files: [new AttachmentBuilder(image, { name: "player-of-the-night.png" })]
        });
    } catch (error) {
        console.error("Could not post the public vote winner's POTN card:", error);
        await db.run("UPDATE potn_public_polls SET status = 'open', winner_player_id = NULL WHERE poll_id = ?", [pollId]);
        const pollMessage = await channel.messages.fetch(poll.message_id).catch(() => null);
        const voteRows = await db.all("SELECT player_id, COUNT(*) AS votes FROM potn_public_votes WHERE poll_id = ? GROUP BY player_id", [pollId]);
        if (pollMessage) await pollMessage.edit({ content: "@everyone · Vote for your Player of the Night", allowedMentions: { parse: [] }, embeds: [publicVoteEmbed(candidates, new Map(voteRows.map(row => [String(row.player_id), Number(row.votes)])))], components: publicVoteComponents(pollId, candidates) }).catch(() => null);
        return interaction.followUp({ content: "I couldn't post the winning card. The vote has been reopened; check channel permissions and try closing it again.", ephemeral: true });
    }
    await db.run("UPDATE potn_public_polls SET status = 'closed', closed_at = ? WHERE poll_id = ?", [Date.now(), pollId]).catch(error => console.error("Could not close POTN poll:", error));
    await db.run("UPDATE potn_proposals SET status = 'approved', resolved_at = ? WHERE guild_id = ? AND match_id = ? AND status = 'pending'", [Date.now(), interaction.guildId, poll.source_match_id]).catch(error => console.error("Could not resolve POTN proposal:", error));
    const managerChannel = await interaction.client.channels.fetch(proposal.manager_channel_id).catch(() => null);
    const managerMessage = managerChannel?.isTextBased() ? await managerChannel.messages.fetch(proposal.message_id).catch(() => null) : null;
    if (managerMessage) await managerMessage.edit({ content: `🌟 Public POTN vote completed: **${displayCardName(winner.name)}** won and was posted in <#${poll.channel_id}>.`, components: [] }).catch(() => null);
    return interaction.message.edit({ content: `POTN vote completed. **${displayCardName(winner.name)}** was posted in <#${poll.channel_id}> as **${position}**.`, components: [] });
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
            components: potnComponents(matchId, selectedPosition, Array.isArray(stats.voteCandidates) && stats.voteCandidates.length > 0 && stats.voteCandidates.length <= 100)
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
        await message.edit({ embeds: [embed], files: [new AttachmentBuilder(image, { name: "potn-card.png" })], attachments: [], components: potnComponents(matchId, stats.position, Array.isArray(stats.voteCandidates) && stats.voteCandidates.length > 0 && stats.voteCandidates.length <= 100) });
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
    handlePotnModal,
    handlePotnVoteButton,
    handlePotnVoteChannelSelect,
    handlePotnPublicVoteSelect,
    handlePotnVotePositionSelect
};
