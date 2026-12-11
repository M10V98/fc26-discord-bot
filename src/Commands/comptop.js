const {
    SlashCommandBuilder,
    EmbedBuilder
} = require("discord.js");

const db = require("../Utils/db");
const { aggregateCompetitivePlayers } = require("../Services/compStats");
const { getCompetitionMatches, dataLabel } = require("../Services/competitionData");
const {
    getCrestUrl
} = require("../Services/crests");
const eaApi = require("../Services/eaApi");
const {
    FOOTER,
    underline,
    number,
    buildLinkedMaps,
    displayName,
    getLinkedRows,
    infoBlock
} = require("../Utils/embedStyle");

function n(value) {
    return Number(value || 0);
}

const MIN_COMPETITIVE_APPEARANCES = 15;

function valueFor(player, key) {
    if (key === "avgRating") return `${number(player.avgRating, 1)} average match rating`;
    if (key === "goals") return `${number(player.goals)} goals, ${number(player.shotPercent)}% conversion rate`;
    if (key === "assists") return `${number(player.assists)} assists`;
    if (key === "passPercent") return `${number(player.passPercent)}% pass success (${number(player.passes)} passes)`;
    if (key === "tacklePercent") return `${number(player.tacklePercent)}% tackle success (${number(player.tackles)} tackles)`;
    if (key === "redCards") return `${number(player.redCards)} red cards`;
    return number(player[key]);
}

function ranked(players, linkedMaps, key, options = {}) {
    const sorted =
        players
            .filter(player => options.allowZero || n(player[key]) > 0)
            .slice()
            .sort((a, b) => {
                const diff =
                    options.lowest
                        ? n(a[key]) - n(b[key])
                        : n(b[key]) - n(a[key]);

                if (diff !== 0) return diff;
                return n(b.appearances) - n(a.appearances);
            })
            .slice(0, options.limit || 3);

    if (!sorted.length) return "No data";

    return sorted
        .map(player =>
            `${displayName(player.name, linkedMaps, player.playerId)} (${valueFor(player, key)})`
        )
        .join("\n");
}

module.exports = {
    hidden: true,
    data: new SlashCommandBuilder()
        .setName("comptop")
        .setDescription("Show top players from the selected category"),

    async execute(interaction) {
        await interaction.deferReply();

        try {
            const club =
                await db.get(
                    `SELECT * FROM clubs WHERE guild_id = ?`,
                    [interaction.guild.id]
                );

            if (!club) {
                return interaction.editReply("No club linked. Ask a manager to choose `/club` → Add Linked Club.");
            }

            const [matches, info, crestUrl, linkedRows] =
                await Promise.all([
                    getCompetitionMatches(
                        interaction,
                        interaction.guild.id,
                        club.club_id,
                        { forceRefresh: true }
                    ),
                    eaApi.getClubInfo(club.club_id),
                    getCrestUrl(club.club_id),
                    getLinkedRows(db, interaction.guild.id)
                ]);
            const allPlayers = aggregateCompetitivePlayers(matches, club.club_id);
            const players = interaction.commandName === "casual"
                ? allPlayers
                : allPlayers.filter(player => n(player.appearances) >= MIN_COMPETITIVE_APPEARANCES);

            if (!players.length) {
                return interaction.editReply(interaction.commandName === "casual"
                    ? `No ${dataLabel(interaction)} match data found yet.`
                    : `No ${dataLabel(interaction)} player data has players with at least ${MIN_COMPETITIVE_APPEARANCES} friendly appearances yet.`);
            }

            const clubId = String(club.club_id);
            const clubName =
                info?.[clubId]?.name || "Club";
            const linkedMaps =
                buildLinkedMaps(linkedRows);
            const description = [
                infoBlock([
                    interaction.commandName === "casual"
                        ? "Casual stats use League and Playoff matches only; friendlies are excluded."
                        : `Competitive stats use Friendly matches only; league and playoff matches are excluded. Players need at least ${MIN_COMPETITIVE_APPEARANCES} friendly appearances to qualify.`,
                    "Match data is refreshed from EA before calculating these totals."
                ]),
                "",
                `\u2B50 **Highest AMR**\n${ranked(players, linkedMaps, "avgRating")}`,
                `\u26BD **Top Goalscorers**\n${ranked(players, linkedMaps, "goals")}`,
                `\u{1F3AF} **Top Assisters**\n${ranked(players, linkedMaps, "assists")}`,
                `\u{1F45F} **Best Passers**\n${ranked(players, linkedMaps, "passPercent")}`,
                `\u{1F6E1}\uFE0F **Best Tacklers**\n${ranked(players, linkedMaps, "tacklePercent")}`,
                `\u{1F7E5} **Most Red Cards**\n${ranked(players, linkedMaps, "redCards")}`
            ].join("\n\n");
            const embed =
                new EmbedBuilder()
                    .setColor("#ffffff")
                    .setTitle(`\u{1F3C5} ${interaction.commandName === "casual" ? "Casual" : "Competitive"} Top Players for ${underline(clubName)}`)
                    .setDescription(description.slice(0, 4096))
                    .setFooter(FOOTER);

            if (crestUrl) embed.setThumbnail(crestUrl);

            await interaction.editReply({ embeds: [embed] });
        } catch (err) {
            console.error("comptop error:", err);
            await interaction.editReply("Failed to load competitive top players.");
        }
    }
};
