const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const { FOOTER } = require("../Utils/embedStyle");

const TEAM_SLUG = process.env.VPG_TEAM_SLUG || "FC-Valenca";
const API = "https://api.virtualprogaming.com/public";
const TEAM_URL = `https://virtualprogaming.com/team/${TEAM_SLUG}/matches`;

async function getMatches(status) {
    const url = new URL(`${API}/teams/${encodeURIComponent(TEAM_SLUG)}/matches/`);
    url.searchParams.set("match_status", status);
    url.searchParams.set("limit", "100");
    url.searchParams.set("offset", "0");
    const response = await fetch(url, {
        headers: { "user-agent": "FCValenzaBot/1.0 (fixtures)" },
        signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error(`VPG fixture API returned ${response.status}`);
    const payload = await response.json();
    return Array.isArray(payload) ? payload : (payload.data || payload.results || []);
}

function formatKickoff(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "Kick-off TBC";
    return new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short",
        hour: "2-digit", minute: "2-digit", hour12: false
    }).format(date);
}

function fixtureText(match) {
    const home = String(match.home_name || "Home team").trim();
    const away = String(match.away_name || "Away team").trim();
    const comp = match.league_name || match.tournament_name || "VPG";
    return `**${home} vs ${away}**\n${formatKickoff(match.datetime)} · ${comp}`;
}

function resultText(match) {
    const home = String(match.home_name || "Home team").trim();
    const away = String(match.away_name || "Away team").trim();
    const hs = Number(match.home_score);
    const as = Number(match.away_score);
    const score = Number.isFinite(hs) && Number.isFinite(as) ? `${hs}–${as}` : "Result pending";
    return `**${home} ${score} ${away}**\n${formatKickoff(match.datetime)} · ${match.league_name || match.tournament_name || "VPG"}`;
}

module.exports = {
    hiddenFromDiscord: true,
    data: new SlashCommandBuilder()
        .setName("fixtures")
        .setDescription("View FC Valenza fixtures and results from VPG"),

    async execute(interaction) {
        await interaction.deferReply();
        try {
            const [scheduled, completed] = await Promise.all([
                getMatches("scheduled"), getMatches("complete")
            ]);
            const upcoming = scheduled
                .filter(match => match.datetime && Date.parse(match.datetime) >= Date.now())
                .sort((a, b) => Date.parse(a.datetime) - Date.parse(b.datetime))
                .slice(0, 8);
            const recent = completed
                .sort((a, b) => Date.parse(b.datetime) - Date.parse(a.datetime))
                .slice(0, 5);
            const embed = new EmbedBuilder()
                .setColor(0x22c9f4)
                .setTitle("📅 FC Valenza · VPG Fixtures")
                .setDescription("Official VPG schedule and completed results. Kick-off times shown in UK time.")
                .addFields(
                    { name: "UPCOMING", value: upcoming.length ? upcoming.map(fixtureText).join("\n\n") : "No upcoming VPG fixtures are listed." },
                    { name: "RECENT RESULTS", value: recent.length ? recent.map(resultText).join("\n\n") : "No completed VPG results are listed." }
                )
                .setFooter({ ...FOOTER, text: `${FOOTER.text} · Source: VPG` })
                .setURL(TEAM_URL);
            return interaction.editReply({ embeds: [embed] });
        } catch (error) {
            console.error("VPG fixtures error:", error);
            return interaction.editReply("I couldn't load the VPG fixtures right now. Please try again shortly.");
        }
    }
};
