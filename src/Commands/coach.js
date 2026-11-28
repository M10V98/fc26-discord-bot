const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const db = require("../Utils/db");
const eaApi = require("../Services/eaApi");
const { analyze, loadArchivedMatches, comparePlayers } = require("../Services/matchAnalyst");
const { FOOTER } = require("../Utils/embedStyle");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("coach")
        .setDescription("Ask your AI football coach for a clear, evidence-led answer")
        .addStringOption(o => o.setName("question").setDescription("Ask about tactics, performance, or what to change").setRequired(true))
        .addIntegerOption(o => o.setName("matches").setDescription("Use the latest number of archived matches").addChoices({ name: "Last match", value: 1 }, { name: "Last 3", value: 3 }, { name: "Last 5", value: 5 }, { name: "Last 10", value: 10 }, { name: "Last 20", value: 20 }))
        .addStringOption(o => o.setName("player_one").setDescription("First player for a comparison"))
        .addStringOption(o => o.setName("player_two").setDescription("Second player for a comparison")),
    async execute(interaction) {
        await interaction.deferReply();
        const club = await db.get("SELECT * FROM guild_clubs WHERE guild_id = ? AND is_default = 1", [interaction.guild.id]);
        if (!club) return interaction.editReply("No club is linked yet. Ask a manager to use `/linkclub`.");
        const count = interaction.options.getInteger("matches") || 5;
        let matches = await loadArchivedMatches(interaction.guild.id, club.club_id, count);
        if (!matches.length) {
            const live = await eaApi.getRecentMatches(club.club_id, { limit: count }).catch(() => []);
            matches = live.map(match => require("../Services/matchAnalyst").summarizeMatch(match, club.club_id)).filter(Boolean);
        }
        const first = interaction.options.getString("player_one");
        const second = interaction.options.getString("player_two");
        const question = interaction.options.getString("question");
        let context = {};
        if (first && second) context.comparison = comparePlayers(require("../Services/matchAnalyst").aggregate(matches), first, second);
        const result = await analyze(matches, question, context);
        const summary = result.summary;
        const evidence = summary.matches
            ? `**Match sample:** ${summary.matches} matches · ${summary.wins}W ${summary.draws}D ${summary.losses}L · ${summary.goalsFor} scored / ${summary.goalsAgainst} conceded · ${summary.avgGoalsFor.toFixed(1)} for and ${summary.avgGoalsAgainst.toFixed(1)} against per match`
            : "No match sample available. This is a general coaching answer, not a review of your club's results.";
        const embed = new EmbedBuilder().setColor(0x29c9ff).setTitle(summary.matches ? "🧠 AI Coach · Match Review" : "🧠 AI Coach")
            .setDescription(result.answer || result.error || "The analyst could not complete that review.")
            .addFields({ name: "Match evidence", value: evidence })
            .setFooter({ text: summary.matches ? `${FOOTER} · Based on synced EA match stats` : `${FOOTER} · General football coaching` });
        if (result.error && result.summary.matches) embed.addFields({ name: "Coach status", value: result.error });
        await interaction.editReply({ embeds: [embed] });
    }
};
