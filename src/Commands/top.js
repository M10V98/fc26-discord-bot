const {
    EmbedBuilder,
    SlashCommandBuilder
} = require("discord.js");

const eaApi = require("../Services/eaApi");
const db = require("../Utils/db");
const {
    getCrestUrl
} = require("../Services/crests");
const {
    FOOTER,
    buildLinkedMaps,
    displayName,
    getLinkedRows,
    infoBlock,
    memberWinRate,
    number,
    underline
} = require("../Utils/embedStyle");

function n(value) {
    return Number(value || 0);
}

const MIN_GAMES_PLAYED = 10;
const MIN_PASSES_MADE = 50;
const MIN_TACKLES_MADE = 10;

function enrichMember(member) {
    return {
        ...member,
        winRate: memberWinRate(member)
    };
}

function formatValue(player, key) {
    if (key === "ratingAve") return `${number(player.ratingAve, 1)} average match rating`;
    if (key === "goals") return `${number(player.goals)} goals, ${number(player.shotSuccessRate)}% conversion`;
    if (key === "assists") return `${number(player.assists)} assists`;
    if (key === "passSuccessRate") return `${number(player.passSuccessRate)}% pass success (${number(player.passesMade)} passes)`;
    if (key === "tackleSuccessRate") return `${number(player.tackleSuccessRate)}% tackle success (${number(player.tacklesMade)} tackles)`;
    if (key === "redCards") return `${number(player.redCards)} red cards`;
    return number(player[key]);
}

function ranked(players, linkedMaps, key, options = {}) {
    const sorted =
        players
            .filter(player => n(player.gamesPlayed) >= MIN_GAMES_PLAYED)
            .filter(player => options.allowZero || n(player[key]) > 0)
            .filter(player => key !== "passSuccessRate" || n(player.passesMade) >= MIN_PASSES_MADE)
            .filter(player => key !== "tackleSuccessRate" || n(player.tacklesMade) >= MIN_TACKLES_MADE)
            .slice()
            .sort((a, b) => {
                const diff =
                    options.lowest
                        ? n(a[key]) - n(b[key])
                        : n(b[key]) - n(a[key]);

                if (diff !== 0) return diff;
                return n(b.gamesPlayed) - n(a.gamesPlayed);
            })
            .slice(0, options.limit || 3);

    if (!sorted.length) return "No data";

    return sorted
        .map(player => `${displayName(player.name, linkedMaps, player.playerId || player.player_id)} (${formatValue(player, key)})`)
        .join("\n");
}

function linkedRowFor(player, linkedMaps) {
    return (player.playerId || player.player_id)
        ? linkedMaps.byId.get(String(player.playerId || player.player_id)) || linkedMaps.byName.get(String(player.name || "").toLowerCase())
        : linkedMaps.byName.get(String(player.name || "").toLowerCase());
}

async function excludeFormerMembers(guild, players, linkedMaps) {
    const discordIds = [...new Set(players
        .map(player => linkedRowFor(player, linkedMaps)?.discord_id)
        .filter(Boolean)
        .map(String))];
    const departed = new Set();
    await Promise.all(discordIds.map(async discordId => {
        if (guild.members.cache.has(discordId)) return;
        try {
            await guild.members.fetch(discordId);
        } catch (error) {
            if (Number(error?.code) === 10007 || Number(error?.status) === 404) {
                departed.add(discordId);
            } else {
                console.warn(`Could not verify linked Discord member ${discordId}:`, error.message);
            }
        }
    }));
    return players.filter(player => {
        const discordId = linkedRowFor(player, linkedMaps)?.discord_id;
        return !discordId || !departed.has(String(discordId));
    });
}

module.exports = {
    hiddenFromDiscord: true,
    data: new SlashCommandBuilder()
        .setName("top")
        .setDescription("Show top players per stat"),

    async execute(interaction) {
        await interaction.deferReply();

        try {
            const club =
                await db.get(
                    `SELECT * FROM clubs WHERE guild_id = ?`,
                    [interaction.guild.id]
                );

            if (!club) {
                return interaction.editReply("No club linked. Use /club server add first.");
            }

            const [members, info, crestUrl, linkedRows] =
                await Promise.all([
                    eaApi.getMembersStats(club.club_id),
                    eaApi.getClubInfo(club.club_id),
                    getCrestUrl(club.club_id),
                    getLinkedRows(db, interaction.guild.id)
                ]);

            const players =
                (members?.members || [])
                    .map(enrichMember);

            if (!players.length) {
                return interaction.editReply("No member stats found for this club.");
            }

            const clubName =
                info?.[String(club.club_id)]?.name || "Club";
            const linkedMaps =
                buildLinkedMaps(linkedRows);
            const eligiblePlayers = await excludeFormerMembers(interaction.guild, players, linkedMaps);
            const description = [
                infoBlock([
                    "Uses EA member stats for this linked club.",
                    `Players need at least ${MIN_GAMES_PLAYED} games to qualify. Passers also need ${MIN_PASSES_MADE} completed passes; tacklers need ${MIN_TACKLES_MADE} tackles. Linked players who have left this Discord are excluded.`,
                    "Best passers and best tacklers are ranked by success percentage."
                ]),
                "",
                `⭐ **Highest AMR**\n${ranked(eligiblePlayers, linkedMaps, "ratingAve")}`,
                `⚽ **Top Goalscorers**\n${ranked(eligiblePlayers, linkedMaps, "goals")}`,
                `🎯 **Top Assisters**\n${ranked(eligiblePlayers, linkedMaps, "assists")}`,
                `🅿️ **Best Passers**\n${ranked(eligiblePlayers, linkedMaps, "passSuccessRate")}`,
                `🛡️ **Best Tacklers**\n${ranked(eligiblePlayers, linkedMaps, "tackleSuccessRate")}`,
                `🟥 **Most Red Cards**\n${ranked(eligiblePlayers, linkedMaps, "redCards")}`
            ].join("\n\n");

            const embed =
                new EmbedBuilder()
                    .setColor("#ffffff")
                    .setTitle(`Top Players for ${underline(clubName)}`)
                    .setDescription(description.slice(0, 4096))
                    .setFooter(FOOTER);

            if (crestUrl) embed.setThumbnail(crestUrl);

            await interaction.editReply({
                embeds: [embed]
            });
        } catch (err) {
            console.error("top error:", err);
            await interaction.editReply("Failed to load top players.");
        }
    }
};
