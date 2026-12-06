const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const db = require("../Utils/db");
const { getWeeklyAwards, previousWeekStart, mondayStart } = require("../Services/clubAwards");
const { buildWeeklyAwardsGraphic } = require("../Services/weeklyAwardsGraphic");
const { number, FOOTER } = require("../Utils/embedStyle");

function line(player) {
    return player ? `${player.discordId ? `<@${player.discordId}> · ` : ""}**${player.name}** · ${number(player.score, 1)} PI · ${player.apps} friendlies · ${number(player.avgRating, 2)} avg EA rating${Number.isFinite(player.ratingStdDev) ? ` · rating spread ${number(player.ratingStdDev, 2)}` : ""}` : "No eligible player";
}
function leaderLine(player, key, label) {
    return player ? `${player.discordId ? `<@${player.discordId}> · ` : ""}**${player.name}** · ${number(player[key], 0)} ${label}` : "No qualifying leader";
}
function makeEmbed(awards, clubName, options = {}) {
    const date = new Date(awards.start).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    const end = new Date(awards.end - 1).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    return new EmbedBuilder()
        .setColor(0x31d9a0)
        .setTitle(`🏆 ${clubName} · Players of the Week`)
        .setDescription(`**${date} – ${end}** · Friendly matches only · weekly window starts Sunday 07:00 UK time\n${awards.totalMatches} friendlies · ${awards.eligibleCount} players met the ${3}-appearance minimum${awards.team.length < 11 ? `\nThe XI is partial (${awards.team.length}/11): not enough eligible players matched the available positions.` : ""}\n\n**Team of the Week · ${awards.formation || "4-2-3-1"}**\nThe 0–100 Performance Index averages each player's friendly data, including EA in-game rating, goals, assists and position-relevant actions. It also factors rating consistency, with more appearances making that signal more reliable. CAMs and wingers receive more weight from in-game rating and passing to account for build-up play, including second assists the API doesn't show. Positions use Starting XI posts, match data and linked Discord roles. Ties favor appearances, then average in-game rating.${options.pending ? "\n\n🛡️ **Awaiting manager approval in VIP Chat. Approve to publish these awards in Announcements.**" : ""}`)
        .addFields(
            { name: "⚽ Top goalscorer", value: leaderLine(awards.leaders?.goalscorer, "goals", "goals"), inline: true },
            { name: "🎯 Top assister", value: leaderLine(awards.leaders?.assister, "assists", "assists"), inline: true },
            { name: "🪄 Top passer", value: leaderLine(awards.leaders?.passer, "passes", "passes completed"), inline: true },
            { name: "🛡️ Top tackler", value: leaderLine(awards.leaders?.tackler, "tackles", "tackles"), inline: true },
            { name: "👑 Club MVP", value: line(awards.mvp) },
            { name: "⚔️ Attacker", value: line(awards.categories.ATT.winner) + (awards.categories.ATT.runnerUp ? `\n↳ Runner-up: ${awards.categories.ATT.runnerUp.discordId ? `<@${awards.categories.ATT.runnerUp.discordId}> · ` : ""}**${awards.categories.ATT.runnerUp.name}** (${number(awards.categories.ATT.runnerUp.score, 1)})` : ""), inline: true },
            { name: "⚙️ Midfielder", value: line(awards.categories.MDF.winner) + (awards.categories.MDF.runnerUp ? `\n↳ Runner-up: ${awards.categories.MDF.runnerUp.discordId ? `<@${awards.categories.MDF.runnerUp.discordId}> · ` : ""}**${awards.categories.MDF.runnerUp.name}** (${number(awards.categories.MDF.runnerUp.score, 1)})` : ""), inline: true },
            { name: "🛡️ Defender", value: line(awards.categories.DEF.winner) + (awards.categories.DEF.runnerUp ? `\n↳ Runner-up: ${awards.categories.DEF.runnerUp.discordId ? `<@${awards.categories.DEF.runnerUp.discordId}> · ` : ""}**${awards.categories.DEF.runnerUp.name}** (${number(awards.categories.DEF.runnerUp.score, 1)})` : ""), inline: true },
            { name: "⭐ Team of the Week · 4-2-3-1", value: awards.team.length ? awards.team.map((p, i) => (i + 1) + `. **${p.slot}** · ${p.discordId ? `<@${p.discordId}> · ` : ""}**${p.name}** · ${number(p.score, 1)} PI${Number.isFinite(p.ratingStdDev) ? ` · RTG spread ${number(p.ratingStdDev, 2)}` : ""}`).join("\n") : "Not enough eligible players to form an XI." },
            { name: "🔁 Substitutes", value: awards.substitutes.length ? awards.substitutes.map(p => `${p.discordId ? `<@${p.discordId}> · ` : ""}**${p.name}** · ${p.position || p.group} · ${number(p.score, 1)}`).join("\n") : "No eligible substitutes this week." },
            { name: "Goalkeeper", value: line(awards.categories.GK.winner), inline: true }
        )
        .setImage("attachment://weekly-awards.png")
        .setFooter({ text: `${FOOTER.text} · Friendly data · Minimum 3 appearances · Club awards` });
}

module.exports = {
    hiddenFromDiscord: true,
    data: new SlashCommandBuilder().setName("awards").setDescription("Show the last completed week's club awards and Team of the Week"),
    makeEmbed,
    async execute(interaction) {
        await interaction.deferReply();
        const club = await db.get("SELECT * FROM guild_clubs WHERE guild_id = ? AND is_default = 1", [interaction.guild.id]);
        if (!club) return interaction.editReply("No club is linked yet. Ask a manager to use `/club server add`.");
        const start = previousWeekStart();
        const awards = await getWeeklyAwards(interaction.guild.id, club.club_id, { start, end: mondayStart(), guild: interaction.guild });
        if (!awards.totalMatches) return interaction.editReply("I haven't archived any friendly matches in the last completed award week. Start AutoMode to collect friendly match history, then run `/awards` again.");
        const clubName = club.club_name || "Your Club";
        const graphic = await buildWeeklyAwardsGraphic(awards, clubName);
        await interaction.editReply({ embeds: [makeEmbed(awards, clubName)], files: [{ attachment: graphic, name: "weekly-awards.png" }] });
    }
};
