const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const records = require("../Services/clubWebsiteRecords");
const { FOOTER } = require("../Utils/embedStyle");

function cardLine(card) {
    return `**${card.name}** · ${card.overall} OVR · ${card.position} · ${card.archetype}\n${card.stats}`;
}

module.exports = {
    hiddenFromDiscord: true,
    data: new SlashCommandBuilder().setName("siteawards").setDescription("View awards copied from the FC Valenza website"),
    async execute(interaction) {
        const embed = new EmbedBuilder()
            .setColor(0xffc94a)
            .setTitle("🏆 FC Valenza · Website Awards")
            .setDescription(`Club award cards copied from the FC Valenza website (${records.snapshotDate}).`)
            .addFields(
                { name: "🌍 Team of the Week", value: records.teamOfTheWeek.map(cardLine).join("\n\n") },
                { name: "⭐ Match MVP Cards", value: records.matchMvpCards.map(cardLine).join("\n\n") }
            )
            .setFooter({ text: `${FOOTER.text} · Website snapshot; not a live sync` })
            .setURL(records.sourceUrl);
        return interaction.reply({ embeds: [embed] });
    }
};
