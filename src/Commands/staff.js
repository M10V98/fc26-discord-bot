const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const records = require("../Services/clubWebsiteRecords");
const { FOOTER } = require("../Utils/embedStyle");

module.exports = {
    hiddenFromDiscord: true,
    data: new SlashCommandBuilder().setName("staff").setDescription("View FC Valenza staff"),
    async execute(interaction) {
        const embed = new EmbedBuilder()
            .setColor(0x27c3f3)
            .setTitle("FC Valenza · Club Staff")
            .setDescription(records.staff.map(({ name, role }) => `**${name}** · ${role}`).join("\n"))
            .setFooter({ text: `${FOOTER.text} · Club website snapshot: ${records.snapshotDate}` })
            .setURL(records.sourceUrl);
        return interaction.reply({ embeds: [embed] });
    }
};
