const { SlashCommandBuilder, AttachmentBuilder } = require("discord.js");
const db = require("../Utils/db");
const { buildSessionRecap } = require("../Services/sessionRecap");

module.exports = {
    hiddenFromDiscord: true,
    data: new SlashCommandBuilder()
        .setName("sessionrecap")
        .setDescription("Post a visual recap of your club's recent session")
        .addIntegerOption(option => option.setName("hours").setDescription("How far back to include matches").addChoices(
            { name: "Last 2 hours", value: 2 }, { name: "Last 4 hours", value: 4 }, { name: "Last 8 hours", value: 8 },
            { name: "Last 12 hours", value: 12 }, { name: "Last 24 hours", value: 24 }
        )),
    async execute(interaction) {
        await interaction.deferReply();
        const club = await db.get("SELECT * FROM guild_clubs WHERE guild_id = ? AND is_default = 1", [interaction.guild.id]);
        if (!club) return interaction.editReply("No club is linked yet. Ask a manager to use `/club server add`.");
        const hours = interaction.options.getInteger("hours") || 8;
        const end = Math.floor(Date.now() / 1000);
        const start = end - hours * 60 * 60;
        const image = await buildSessionRecap(interaction.guild.id, club.club_id, start, end);
        if (!image) return interaction.editReply(`No archived club matches found in the last ${hours} hours.`);
        return interaction.editReply({ content: `**${club.club_name || "Club"} · Session recap**`, files: [new AttachmentBuilder(image, { name: `session-recap-${start}.png` })] });
    }
};
