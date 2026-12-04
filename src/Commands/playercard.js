const { ActionRowBuilder, AttachmentBuilder, SlashCommandBuilder, StringSelectMenuBuilder } = require("discord.js");
const sharp = require("sharp");
const { randomBytes } = require("crypto");

const db = require("../Utils/db");
const eaApi = require("../Services/eaApi");
const archetypes = require("../Utils/archetypes");
const { buildFutPlayerCard, displayCardName } = require("../Services/futPlayerCard");
const { getCrestUrl } = require("../Services/crests");
const playerCardPickers = new Map();
const CARD_POSITIONS = [
    ["GK", "Goalkeeper"], ["CB", "Centre-back"], ["LB", "Left-back"], ["RB", "Right-back"],
    ["CDM", "Defensive midfielder"], ["CM", "Central midfielder"], ["CAM", "Attacking midfielder"],
    ["LM", "Left midfielder"], ["RM", "Right midfielder"], ["LW", "Left winger"], ["RW", "Right winger"],
    ["ST", "Striker"], ["CF", "Centre-forward"]
];

const esc = value => String(value || "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[char]));
const number = value => Number(value || 0);

function footballerSearchName(value) {
    const normalized = String(value || "")
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[øö]/g, "o")
        .replace(/ß/g, "ss")
        .replace(/æ/g, "ae")
        .replace(/[^a-z0-9 ]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const aliases = {
        gyokores: "Viktor Gyökeres",
        gyokeres: "Viktor Gyökeres"
    };
    return aliases[normalized] || String(value || "").trim();
}

async function footballerPhoto(name) {
    if (!name) return null;
    const searchName = footballerSearchName(name);
    const tokens = searchName.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
    const surname = tokens[tokens.length - 1] || "";
    const queries = [`${searchName} football match`, `${searchName} goal celebration`, `${searchName} football action`];
    const results = await Promise.all(queries.map(async query => {
        const params = new URLSearchParams({
            action: "query", generator: "search", gsrsearch: query, gsrnamespace: "6", gsrwhat: "text",
            gsrlimit: "8", prop: "imageinfo", iiprop: "url", iiurlwidth: "900", format: "json"
        });
        const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
            headers: { "User-Agent": "FCValenza-App/1.0 (player cards; action-photo search)" },
            signal: AbortSignal.timeout(5000)
        }).catch(() => null);
        const json = response?.ok ? await response.json().catch(() => null) : null;
        return Object.values(json?.query?.pages || {}).flatMap(page => {
            const title = String(page.title || "");
            const normalizedTitle = title.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ");
            if (surname.length >= 3 && !normalizedTitle.includes(surname)) return [];
            const image = page.imageinfo?.[0]?.thumburl || page.imageinfo?.[0]?.url;
            if (!image) return [];
            const score = tokens.filter(token => normalizedTitle.includes(token)).length * 4 +
                (/goal|celebrat|match|action|shoot|play|football|game/i.test(title) ? 3 : 0);
            return [{ image, score }];
        });
    }));
    const actionPhoto = results.flat().sort((a, b) => b.score - a.score)[0]?.image;
    if (actionPhoto) return actionPhoto;

    // If Commons has no relevant action photo, fall back to the footballer's encyclopedia thumbnail.
    const params = new URLSearchParams({
        action: "query", generator: "search", gsrsearch: searchName, gsrnamespace: "0", gsrwhat: "text",
        gsrlimit: "1", prop: "pageimages", pithumbsize: "900", format: "json"
    });
    const response = await fetch(`https://en.wikipedia.org/w/api.php?${params}`, {
        headers: { "User-Agent": "FCValenza-App/1.0 (player cards)" },
        signal: AbortSignal.timeout(6000)
    }).catch(() => null);
    const json = response?.ok ? await response.json().catch(() => null) : null;
    const page = Object.values(json?.query?.pages || {})[0];
    return page?.thumbnail?.source || null;
}

async function imageBuffer(url) {
    if (!url) return null;
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) }).catch(() => null);
    if (!response?.ok) return null;
    return Buffer.from(await response.arrayBuffer());
}

function latestPlayer(matches, clubId, name, playerId) {
    const sorted = [...matches].sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
    for (const match of sorted) {
        const players = match.players?.[String(clubId)] || {};
        const found = Object.entries(players).find(([id, row]) =>
            (playerId && String(id) === String(playerId)) ||
            String(row.playername || "").toLowerCase() === String(name || "").toLowerCase()
        );
        if (found) return found[1];
    }
    return null;
}

function cardInfo(player, stats, positionOverride) {
    const overall = Math.min(99, Math.max(1, (Math.round(number(player?.proOverall || 0)) || 75) + 4));
    const rawPosition = String(positionOverride || stats?.pos || player?.favoritePosition || "").toUpperCase();
    const position = /GK|KEEP|GOAL/.test(rawPosition) ? "GK"
        : /LB/.test(rawPosition) ? "LB" : /RB/.test(rawPosition) ? "RB"
            : /CB|DEF|BACK/.test(rawPosition) ? "CB"
                : /CDM/.test(rawPosition) ? "CDM" : /CAM/.test(rawPosition) ? "CAM"
                    : /LM/.test(rawPosition) ? "LM" : /RM/.test(rawPosition) ? "RM"
                        : /LW/.test(rawPosition) ? "LW" : /RW/.test(rawPosition) ? "RW"
                            : /ST|CF|ATT|FORW/.test(rawPosition) ? "ST" : "CM";
    const archetype = stats?.archetype || archetypes[String(stats?.archetypeid)] || "Unconfirmed";
    const name = displayCardName(player?.name || stats?.playername || "Player");
    return { overall, position, archetype, name };
}

function cardSvg(player, stats, positionOverride) {
    const { overall, position, archetype, name } = cardInfo(player, stats, positionOverride);
    return `<svg width="1000" height="850" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#03162b"/><stop offset=".5" stop-color="#092b51"/><stop offset="1" stop-color="#05070f"/></linearGradient><linearGradient id="line" x2="1"><stop stop-color="#63f7d6"/><stop offset="1" stop-color="#527fff"/></linearGradient></defs>
      <rect width="1000" height="850" fill="url(#bg)"/><rect x="24" y="24" width="952" height="802" rx="28" fill="none" stroke="url(#line)" stroke-width="4"/>
      <rect x="540" y="130" width="370" height="550" rx="18" fill="#071525"/>
      <text x="70" y="120" fill="#63f7d6" font-family="Arial" font-size="30" font-weight="800">FC VALENZA</text>
      <text x="70" y="235" fill="white" font-family="Arial" font-size="130" font-weight="900">${overall}</text>
      <text x="80" y="290" fill="#9fb9d8" font-family="Arial" font-size="34" font-weight="700">${esc(String(position).toUpperCase())}</text>
      <text x="70" y="370" fill="white" font-family="Arial" font-size="48" font-weight="900">${esc(name).slice(0, 16)}</text>
      <text x="70" y="422" fill="#63f7d6" font-family="Arial" font-size="30" font-weight="800">${esc(archetype)}</text>
      <line x1="70" y1="470" x2="350" y2="470" stroke="#63f7d6" stroke-width="3"/>
      <text x="70" y="530" fill="#dce9ff" font-family="Arial" font-size="28">GAMES  <tspan fill="white" font-weight="800">${number(player?.gamesPlayed)}</tspan></text>
      <text x="70" y="585" fill="#dce9ff" font-family="Arial" font-size="28">GOALS  <tspan fill="white" font-weight="800">${number(player?.goals)}</tspan></text>
      <text x="70" y="640" fill="#dce9ff" font-family="Arial" font-size="28">ASSISTS  <tspan fill="white" font-weight="800">${number(player?.assists)}</tspan></text>
      <text x="70" y="695" fill="#dce9ff" font-family="Arial" font-size="28">RATING  <tspan fill="white" font-weight="800">${player?.ratingAve || stats?.rating || "-"}</tspan></text>
      <text x="70" y="775" fill="#8ca5c7" font-family="Arial" font-size="20">LIVE FC27 ARCHETYPE · LATEST MATCH</text>
    </svg>`;
}

function gamertagMenu(token, players) {
    return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
        .setCustomId(`playercard_gamertag:${token}`)
        .setPlaceholder("Choose a gamertag")
        .addOptions(players.slice(0, 25).map(player => ({
            label: String(player.name).slice(0, 100),
            value: String(player.id).slice(0, 100),
            description: `${player.position || "Position unknown"} · ${player.archetype || "No friendly archetype yet"}`.slice(0, 100)
        }))));
}

function positionMenu(token, player) {
    const lastPosition = cardInfo({ name: player.name }, player.stats).position;
    const description = `Last friendly: ${lastPosition} · ${player.archetype || "No friendly archetype yet"}`.slice(0, 100);
    return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
        .setCustomId(`playercard_position:${token}`)
        .setPlaceholder("Choose the position for this card")
        .addOptions(CARD_POSITIONS.map(([value, label]) => ({
            label: `${label} (${value})`, value, description, default: value === lastPosition
        }))));
}

function playersFromFriendlies(matches, clubId, members) {
    const players = new Map();
    const sorted = [...matches].sort((a, b) => Number(a.timestamp || 0) - Number(b.timestamp || 0));
    for (const match of sorted) {
        for (const [id, stats] of Object.entries(match.players?.[String(clubId)] || {})) {
            const name = String(stats.playername || id);
            players.set(String(id), {
                id: String(id), name, stats,
                position: cardInfo({ name }, stats).position,
                archetype: stats.archetype || archetypes[String(stats.archetypeid)] || "Club Star",
                lastFriendlyAt: Number(match.timestamp || 0)
            });
        }
    }
    for (const member of members || []) {
        const name = String(member.name || "").trim();
        if (!name || [...players.values()].some(player => player.name.toLowerCase() === name.toLowerCase())) continue;
        const id = `name:${name.toLowerCase()}`;
        players.set(id, { id, name, member, stats: null, position: "CM", archetype: "No friendly archetype yet", lastFriendlyAt: 0 });
    }
    return [...players.values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function createPlayerCard(client, guildId, club, player, position, options) {
    const member = player.member || (options.members || []).find(row => String(row.name).toLowerCase() === player.name.toLowerCase());
    const stats = player.stats || latestPlayer(options.matches, club.club_id, player.name, player.id);
    const cardStats = {
        ...(stats || {}),
        pos: position,
        archetype: player.archetype || stats?.archetype || archetypes[String(stats?.archetypeid)] || "Club Star"
    };
    const info = cardInfo({ ...(member || {}), name: player.name }, cardStats, position);
    const photoUrl = options.uploadUrl || await footballerPhoto(options.footballer);
    let photo = await imageBuffer(photoUrl);
    if (!photo) {
        const link = await db.get("SELECT discord_id FROM linked_players WHERE guild_id = ? AND player_id = ?", [guildId, player.id]).catch(() => null);
        const discordUser = link?.discord_id ? await client.users.fetch(link.discord_id).catch(() => null) : null;
        photo = await imageBuffer(discordUser?.displayAvatarURL({ extension: "png", size: 512 }) || "");
    }
    const style = options.style || "nxt";
    if (style === "fut") {
        const clubBadgeBuffer = await imageBuffer(await getCrestUrl(club.club_id).catch(() => null));
        return buildFutPlayerCard({
            name: info.name,
            position,
            positionGroup: position,
            archetype: info.archetype,
            overall: info.overall,
            seed: `${club.club_id}:${player.id}:${position}`,
            clubName: club.club_name || "FC VALENZA",
            photoBuffer: photo,
            clubBadgeBuffer
        });
    }
    let output = sharp(Buffer.from(cardSvg({ ...(member || {}), name: player.name }, cardStats, position)));
    if (photo) output = output.composite([{ input: await sharp(photo).resize(370, 550, { fit: "cover" }).png().toBuffer(), left: 540, top: 130 }]);
    return output.png().toBuffer();
}

async function handleGamertagSelect(interaction) {
    const token = interaction.customId.split(":")[1];
    const picker = playerCardPickers.get(token);
    if (!picker || picker.guildId !== interaction.guildId || picker.userId !== interaction.user.id || Date.now() - picker.createdAt > 15 * 60 * 1000) {
        return interaction.reply({ content: "That player list expired. Run `/playercard` again.", ephemeral: true });
    }
    const player = picker.players.find(row => row.id === String(interaction.values[0]));
    if (!player) return interaction.reply({ content: "Choose a gamertag from the list.", ephemeral: true });
    picker.selectedPlayerId = player.id;
    return interaction.update({
        content: `Choose the card position for **${displayCardName(player.name)}**. Their last friendly position was **${player.position}**, using **${player.archetype}**. The selected position and archetype will shape their attributes.`,
        components: [positionMenu(token, player)]
    });
}

async function handlePositionSelect(interaction) {
    const token = interaction.customId.split(":")[1];
    const picker = playerCardPickers.get(token);
    if (!picker || picker.guildId !== interaction.guildId || picker.userId !== interaction.user.id || Date.now() - picker.createdAt > 15 * 60 * 1000) {
        return interaction.reply({ content: "That position picker expired. Run `/playercard` again.", ephemeral: true });
    }
    const player = picker.players.find(row => row.id === picker.selectedPlayerId);
    const position = String(interaction.values[0] || "");
    if (!player || !CARD_POSITIONS.some(([value]) => value === position)) return interaction.reply({ content: "Choose a listed player and position.", ephemeral: true });
    await interaction.deferUpdate();
    try {
        const card = await createPlayerCard(interaction.client, picker.guildId, picker.club, player, position, picker.options);
        await picker.channel.send({ files: [new AttachmentBuilder(card, { name: "fc27-player-card.png" })] });
        playerCardPickers.delete(token);
        return interaction.message.edit({ content: `Posted **${displayCardName(player.name)}**'s **${position}** card using **${player.archetype}** from their latest friendly.`, components: [] });
    } catch (error) {
        console.error("Player card generation failed:", error);
        return interaction.followUp({ content: "I couldn't create the player card. Check the bot's photo and channel permissions, then try again.", ephemeral: true });
    }
}

module.exports = {
    footballerPhoto,
    handleGamertagSelect,
    handlePositionSelect,
    data: new SlashCommandBuilder().setName("playercard").setDescription("Create a position-specific FC27 player card")
        .addStringOption(option => option.setName("footballer").setDescription("Professional footballer photo to use"))
        .addStringOption(option => option.setName("style").setDescription("Card design").addChoices(
            { name: "Style 1 · FC Valenza", value: "nxt" },
            { name: "Style 2 · FUT inspired", value: "fut" }
        ))
        .addAttachmentOption(option => option.setName("image").setDescription("Your own card image")),
    async execute(interaction) {
        await interaction.deferReply({ ephemeral: true });
        const club = await db.get("SELECT * FROM clubs WHERE guild_id = ?", [interaction.guild.id]);
        if (!club) return interaction.editReply("No club linked. Use `/club server add` first.");
        const [membersResult, matchRows] = await Promise.all([
            eaApi.getMembersStats(club.club_id),
            eaApi.getMatches(club.club_id, "friendlyMatch", { maxResultCount: 100 }).catch(() => [])
        ]);
        const matches = Array.isArray(matchRows) ? matchRows : [];
        const players = playersFromFriendlies(matches, club.club_id, membersResult?.members || []);
        if (!players.length) return interaction.editReply("I couldn't find club gamertags for `/playercard` yet.");
        const token = randomBytes(8).toString("hex");
        playerCardPickers.set(token, {
            createdAt: Date.now(), guildId: interaction.guildId, userId: interaction.user.id,
            channel: interaction.channel, club, matches, players,
            options: {
                matches,
                members: membersResult?.members || [],
                footballer: interaction.options.getString("footballer"),
                style: interaction.options.getString("style") || "fut",
                uploadUrl: interaction.options.getAttachment("image")?.url
            }
        });
        for (const [key, picker] of playerCardPickers) if (Date.now() - picker.createdAt > 15 * 60 * 1000) playerCardPickers.delete(key);
        return interaction.editReply({
            content: `Choose a gamertag for the player card. The dropdown shows club players; any available archetype and position are taken from their latest friendly.`,
            components: [gamertagMenu(token, players)]
        });
    }
};
