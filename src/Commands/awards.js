const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const db = require("../Utils/db");
const { getWeeklyAwards, previousWeekStart, mondayStart } = require("../Services/clubAwards");
const { buildWeeklyAwardsGraphic } = require("../Services/weeklyAwardsGraphic");
const { number, FOOTER } = require("../Utils/embedStyle");

function line(player) {
    return player ? `**${player.name}** · ${number(player.score, 1)} PI · ${player.apps} apps · ${number(player.avgRating, 2)} avg rating` : "No eligible player";
}
function makeEmbed(awards, clubName) {
    const date = new Date(awards.start).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    const end = new Date(awards.end - 1).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    return new EmbedBuilder()
        .setColor(0x31d9a0)
        .setTitle(`🏆 ${clubName} · Players of the Week`)
        .setDescription(`**${date} – ${end}** · Weekly window starts Sunday 07:00 UTC\n${awards.totalMatches} matches · ${awards.eligibleCount} players met the ${3}-appearance minimum\n\nA role-balanced 0–100 score blends EA match rating, output and position-relevant actions. Ties favor appearances, then average match rating.`)
        .addFields(
            { name: "👑 Club MVP", value: line(awards.mvp) },
            { name: "⚔️ Attacker", value: line(awards.categories.ATT.winner) + (awards.categories.ATT.runnerUp ? `\n↳ Runner-up: **${awards.categories.ATT.runnerUp.name}** (${number(awards.categories.ATT.runnerUp.score, 1)})` : ""), inline: true },
            { name: "⚙️ Midfielder", value: line(awards.categories.MDF.winner) + (awards.categories.MDF.runnerUp ? `\n↳ Runner-up: **${awards.categories.MDF.runnerUp.name}** (${number(awards.categories.MDF.runnerUp.score, 1)})` : ""), inline: true },
            { name: "🛡️ Defender", value: line(awards.categories.DEF.winner) + (awards.categories.DEF.runnerUp ? `\n↳ Runner-up: **${awards.categories.DEF.runnerUp.name}** (${number(awards.categories.DEF.runnerUp.score, 1)})` : ""), inline: true },
            { name: "⭐ Team of the Week", value: awards.team.length ? awards.team.map((p, i) => (i + 1) + ". **" + p.name + "** · " + p.group + " · " + number(p.score, 1)).join("\n") : "Not enough eligible players to form a full XI." },
            { name: "🔁 Substitutes", value: awards.substitutes.length ? awards.substitutes.map(p => `**${p.name}** · ${p.group} · ${number(p.score, 1)}`).join("\n") : "No eligible substitutes this week." },
            { name: "Goalkeeper", value: line(awards.categories.GK.winner), inline: true }
        )
        .setImage("attachment://weekly-awards.png")
        .setFooter({ text: `${FOOTER.text} · Minimum 3 matches · Club awards` });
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
        const awards = await getWeeklyAwards(interaction.guild.id, club.club_id, { start, end: mondayStart() });
        if (!awards.totalMatches) return interaction.editReply("I haven't archived any matches in the last completed award week. Start AutoMode to collect match history, then run `/awards` again.");
        const clubName = club.club_name || "Your Club";
        const graphic = await buildWeeklyAwardsGraphic(awards, clubName);
        await interaction.editReply({ embeds: [makeEmbed(awards, clubName)], files: [{ attachment: graphic, name: "weekly-awards.png" }] });
    }
};
