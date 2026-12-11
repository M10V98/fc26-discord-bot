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
const {
    FOOTER,
    underline,
    number,
    buildLinkedMaps,
    compactRankLine,
    displayName,
    getLinkedRows,
    splitDescription
} = require("../Utils/embedStyle");
const eaApi = require("../Services/eaApi");
const MIN_COMPETITIVE_RATING_APPEARANCES = 15;
const MIN_CASUAL_RATING_APPEARANCES = 10;

module.exports = {
    hidden: true,
    data: new SlashCommandBuilder()
        .setName("compratings")
        .setDescription("Match rating leaderboard for the selected category"),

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

            const minAppearances = interaction.commandName === "casual"
                ? MIN_CASUAL_RATING_APPEARANCES
                : MIN_COMPETITIVE_RATING_APPEARANCES;
            const players =
                aggregateCompetitivePlayers(matches, club.club_id)
                    .filter(player => Number(player.appearances || 0) >= minAppearances)
                    .sort((a, b) => b.avgRating - a.avgRating)
                    .slice(0, 50);

            if (!players.length) {
                return interaction.editReply(`No ${dataLabel(interaction)} rating data has players with at least ${minAppearances} appearances yet.`);
            }

            const linkedMaps = buildLinkedMaps(linkedRows);
            const clubName =
                info?.[String(club.club_id)]?.name || "Club";

            const lines =
                players
                    .map((player, index) =>
                        compactRankLine(
                            index,
                            displayName(player.name, linkedMaps, player.playerId),
                            `⭐ **${number(player.avgRating, 2)}** average rating (${number(player.appearances)} apps)`
                        )
                    );

            const embeds =
                splitDescription(lines)
                    .map((chunk, index) => {
                        const embed =
                            new EmbedBuilder()
                                .setColor("#ffffff")
                                .setTitle(
                                    index === 0
                                        ? `⭐ ${interaction.commandName === "casual" ? "Casual" : "Competitive"} Ratings for ${underline(clubName)}`
                                        : "⭐ Ratings Continued"
                                )
                                .setDescription(chunk)
                                .setFooter({
                                    ...FOOTER,
                                    text: `${FOOTER.text} · ${minAppearances}+ appearances`
                                });

                        if (crestUrl && index === 0) embed.setThumbnail(crestUrl);

                        return embed;
                    });

            await interaction.editReply({ embeds });
        } catch (err) {
            console.error("compratings error:", err);
            await interaction.editReply("Failed to load competitive ratings.");
        }
    }
};
