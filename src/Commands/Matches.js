const { SlashCommandBuilder, AttachmentBuilder } = require("discord.js");
const eaApi = require("../Services/eaApi");
const { getDefaultClub } = require("../Services/clubLinks");
const { generateRecentMatchesInfographic } = require("../Services/matchInfographic");
const { getCompetitionMatches, dataLabel } = require("../Services/competitionData");

module.exports = {
    hiddenFromDiscord: true,
    data: new SlashCommandBuilder()
        .setName("matches")
        .setDescription("Show one graphic for your latest five matches"),

    async execute(interaction) {
        await interaction.deferReply();

        try {
            const club = await getDefaultClub(interaction.guild.id);
            if (!club) return interaction.editReply("No club is linked yet. Ask a manager to use `/club server add`.");

            const clubId = String(club.club_id);
            const [matches, info] = await Promise.all([
                getCompetitionMatches(interaction, interaction.guild.id, club.club_id, { limit: 5, forceRefresh: true }),
                eaApi.getClubInfo(club.club_id).catch(() => null)
            ]);
            if (!matches?.length) return interaction.editReply(`No ${dataLabel(interaction)} matches found for this club yet.`);

            const clubName = info?.[clubId]?.name || matches[0]?.clubs?.[clubId]?.details?.name || club.club_name || "Club";
            const sourceLabel = dataLabel(interaction) === "friendly"
                ? "FRIENDLIES ONLY"
                : "LEAGUE + PLAYOFFS";
            const graphic = await generateRecentMatchesInfographic(matches, clubId, clubName, sourceLabel);
            if (!graphic) return interaction.editReply("I couldn't build the recent-match graphic because the match data was incomplete.");

            return interaction.editReply({
                content: `**${clubName} · Last ${Math.min(matches.length, 5)} ${dataLabel(interaction)} matches** · MVPs, goals and assists`,
                files: [new AttachmentBuilder(graphic, { name: "recent-matches.png" })]
            });
        } catch (error) {
            console.error("recent match graphic error:", error);
            return interaction.editReply("I couldn’t build the recent-match graphic right now. Please try again shortly; the failure has been logged for repair.");
        }
    }
};
