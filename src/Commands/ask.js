const { SlashCommandBuilder } = require("discord.js");
const { answerClubQuestion } = require("../Services/clubAssistant");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("ask")
        .setDescription("Ask the FC Valenza club assistant")
        .addStringOption(option => option
            .setName("question")
            .setDescription("Ask about club players, matches, stats, fixtures, awards or staff")
            .setRequired(true)),

    async execute(interaction) {
        await interaction.deferReply();
        const question = interaction.options.getString("question");
        try {
            const response = await answerClubQuestion(interaction.guildId, interaction.user.id, question);
            return interaction.editReply(response);
        } catch (error) {
            console.error("FC Valenza /ask error:", error);
            return interaction.editReply("I couldn’t finish that club answer just now. Try asking in a different way, or check that the club records are available.");
        }
    }
};
