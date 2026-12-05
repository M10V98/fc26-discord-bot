const {
    SlashCommandBuilder,
    EmbedBuilder
} = require("discord.js");

const db = require("../Utils/db");
const { getCompetitionMatches } = require("../Services/competitionData");
const eaApi = require("../Services/eaApi");

const {
    getCrestUrl
} = require("../Services/crests");

const {
    FOOTER
} = require("../Utils/embedStyle");

module.exports = {
    hidden: true,

    data:
        new SlashCommandBuilder()
            .setName("compstats")
            .setDescription(
                "View club competition statistics"
            ),

    async execute(interaction) {

        await interaction.deferReply();

        try {

            const club = await db.get(
                `SELECT * FROM clubs WHERE guild_id = ?`,
                [interaction.guild.id]
            );

            if (!club) {
                return interaction.editReply("No club linked. Ask a manager to choose `/club` → Add Linked Club.");
            }

            const clubId = String(club.club_id);
            const [matches, clubInfo, crestUrl] = await Promise.all([
                getCompetitionMatches(
                    interaction,
                    interaction.guild.id,
                    club.club_id,
                    { forceRefresh: true }
                ),
                eaApi.getClubInfo(club.club_id),
                getCrestUrl(club.club_id)
            ]);

            const stats = (matches || []).reduce((summary, match) => {
                const clubs = match.clubs || {};
                const ours = clubs[clubId];
                if (!ours) return summary;

                const goalsFor = Number(ours.goals) || 0;
                const opponentId = Object.keys(clubs).find(id => id !== clubId);
                const goalsAgainst = Number(clubs[opponentId]?.goals) || 0;
                summary.total += 1;
                summary.goalsFor += goalsFor;
                summary.goalsAgainst += goalsAgainst;
                if (goalsFor > goalsAgainst) summary.wins += 1;
                else if (goalsFor < goalsAgainst) summary.losses += 1;
                else summary.draws += 1;
                for (const playerId of Object.keys(match.players?.[clubId] || {})) {
                    summary.players.add(playerId);
                }
                return summary;
            }, {
                total: 0,
                wins: 0,
                draws: 0,
                losses: 0,
                goalsFor: 0,
                goalsAgainst: 0,
                players: new Set()
            });
            stats.activePlayers = stats.players.size;
            stats.winRate = stats.total
                ? `${Math.round((stats.wins / stats.total) * 100)}%`
                : "0%";
            const clubName = clubInfo?.[clubId]?.name || "Club";

            const category = interaction.commandName === "casual" ? "Casual · League & Playoff" : "Competitive · Friendly";
            const embed =
                new EmbedBuilder()
                    .setColor("#ffffff")
                    .setTitle(
                        `📊 ${category} Statistics · ${clubName}`
                    )
                    .addFields(
                        {
                            name: "🏆 Results",
                            value:
                                `✅ Wins: **${stats.wins ?? 0}**\n` +
                                `🤝 Draws: **${stats.draws ?? 0}**\n` +
                                `❌ Losses: **${stats.losses ?? 0}**`,
                            inline: true
                        },
                        {
                            name: "⚽ Activity",
                            value:
                                `🎮 Matches: **${stats.total ?? 0}**\n` +
                                `👥 Players: **${stats.activePlayers}**`,
                            inline: true
                        },
                        {
                            name: "🥇 Achievements",
                            value:
                                `📈 Win Rate: **${stats.winRate}**\n` +
                                `⚽ Goals: **${stats.goalsFor} for / ${stats.goalsAgainst} against**`,
                            inline: true
                        }
                    )
                    .setFooter({
                        text: FOOTER.text,
                        iconURL: FOOTER.iconURL
                    });

            if (crestUrl) embed.setThumbnail(crestUrl);

            await interaction.editReply({
                embeds: [embed]
            });

        } catch (err) {

            console.error(
                "CompStats error:",
                err
            );

            await interaction.editReply(
                "Failed to load competition statistics."
            );
        }
    }
};
