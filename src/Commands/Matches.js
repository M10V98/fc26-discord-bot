const { SlashCommandBuilder, EmbedBuilder, AttachmentBuilder } = require("discord.js");
const eaApi = require("../Services/eaApi");
const db = require("../Utils/db");
const { generateRecentMatchesInfographic } = require("../Services/matchInfographic");
const { FOOTER } = require("../Utils/embedStyle");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("matches")
        .setDescription("Show one graphic for your latest five matches"),

    async execute(interaction) {
        await interaction.deferReply();

        try {
            const club = await db.get(
                "SELECT * FROM guild_clubs WHERE guild_id = ? AND is_default = 1",
                [interaction.guild.id]
            );
            if (!club) return interaction.editReply("No club is linked yet. Ask a manager to use `/club server add`.");

            const clubId = String(club.club_id);
            const [matches, info] = await Promise.all([
                eaApi.getRecentMatches(club.club_id, { limit: 5 }),
                eaApi.getClubInfo(club.club_id).catch(() => null)
            ]);
            if (!matches?.length) return interaction.editReply("No matches found for this club yet.");

            const clubName = info?.[clubId]?.name || matches[0]?.clubs?.[clubId]?.details?.name || club.club_name || "Club";
            const graphic = await generateRecentMatchesInfographic(matches, clubId, clubName);
            if (!graphic) return interaction.editReply("I couldn't build the recent-match graphic because the match data was incomplete.");

            const embed = new EmbedBuilder()
                .setColor(0x29c9ff)
                .setTitle(`${clubName} · Last ${Math.min(matches.length, 5)} Matches`)
                .setDescription("All match types · Each result includes its MVP, goal scorers, and assisters.")
                .setImage("attachment://recent-matches.png")
                .setFooter(FOOTER);

            return interaction.editReply({
                embeds: [embed],
                files: [new AttachmentBuilder(graphic, { name: "recent-matches.png" })]
            });
        } catch (error) {
            console.error("matches error:", error);
            return interaction.editReply("Failed to load the recent-match graphic.");
        }
    }
};
