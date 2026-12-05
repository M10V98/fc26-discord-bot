const {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    MessageFlags,
    SlashCommandBuilder
} = require("discord.js");

const BUILDER_URL = "https://proclubsbuilder.co.uk/builder";

module.exports = {
    hiddenFromDiscord: true,
    data: new SlashCommandBuilder()
        .setName("playerbuilds")
        .setDescription("Open the FC 27 player builder"),
    async execute(interaction) {
        const embed = new EmbedBuilder()
            .setColor(0x29c9ff)
            .setTitle("FC 27 Player Builder")
            .setDescription("Plan your Virtual Pro with the FC 27 archetypes, AP budget, physique settings and shareable builds. The level 55 cap is confirmed in game; the builder marks any estimated upgrade costs.")
            .setFooter({ text: "Opens Pro Clubs Builder · FC Valenza website integration can follow" });
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setLabel("Open Player Builder")
                .setStyle(ButtonStyle.Link)
                .setURL(BUILDER_URL)
        );
        return interaction.reply({ embeds: [embed], components: [row], flags: MessageFlags.Ephemeral });
    },
    async handleComponent(interaction) {
        return interaction.reply({ content: "The retired FC 26 builder has been replaced. Open the FC 27 builder to make and share a current build.", components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setLabel("Open FC 27 Player Builder").setStyle(ButtonStyle.Link).setURL(BUILDER_URL)
        )], flags: MessageFlags.Ephemeral });
    },
    async handleModal(interaction) {
        return interaction.reply({ content: "The retired FC 26 builder has been replaced. Open the FC 27 builder to make and share a current build.", components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setLabel("Open FC 27 Player Builder").setStyle(ButtonStyle.Link).setURL(BUILDER_URL)
        )], flags: MessageFlags.Ephemeral });
    }
};
