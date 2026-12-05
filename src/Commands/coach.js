const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const db = require("../Utils/db");
const eaApi = require("../Services/eaApi");
const { analyze, loadArchivedMatches, comparePlayers } = require("../Services/matchAnalyst");
const { FOOTER } = require("../Utils/embedStyle");

module.exports = {
    hidden: true,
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
        if (!club) return interaction.editReply("No club is linked yet. Ask a manager to use `/club server add`.");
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
        const embed = new EmbedBuilder().setColor(0x29c9ff).setTitle(summary.matches ? "🧠 FC Valenza Coach · Match Review" : "🧠 FC Valenza Coach")
            .setDescription(result.answer || result.error || "The analyst could not complete that review.")
            .setFooter({ text: `${FOOTER.text} · ${result.source || "In house football coach"}` });
        if (result.sections?.length) {
            embed.addFields(result.sections.map(section => ({
                name: section.name,
                value: String(section.value || "No relevant match data is available.").slice(0, 1024)
            })));
        } else if (!summary.matches) {
            embed.addFields({ name: "Club match data", value: "No recent match sample was available. This is a general coaching answer." });
        }
        if (result.evidence) embed.addFields({ name: "Match evidence", value: String(result.evidence).slice(0, 1024) });
        await interaction.editReply({ embeds: [embed] });
    }
};
