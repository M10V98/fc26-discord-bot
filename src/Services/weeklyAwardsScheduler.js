const cron = require("node-cron");
const db = require("../Utils/db");
const { getWeeklyAwards, previousWeekStart } = require("./clubAwards");
const { makeEmbed } = require("../Commands/awards");
const { buildWeeklyAwardsGraphic } = require("./weeklyAwardsGraphic");

const TZ = "Europe/London";
const LAST_POST_KEY = "weekly_awards_last_post_start";

async function postWeeklyAwards(client, guildId, expectedStart = previousWeekStart()) {
    const [channelId, club] = await Promise.all([
        db.get("SELECT value FROM guild_settings WHERE guild_id = ? AND key = ?", [guildId, "announcements_channel_id"]),
        db.get("SELECT * FROM guild_clubs WHERE guild_id = ? AND is_default = 1", [guildId])
    ]);
    if (!club) return { status: "not_configured" };
    const alreadyPosted = await db.get("SELECT value FROM guild_settings WHERE guild_id = ? AND key = ?", [guildId, LAST_POST_KEY]);
    if (Number(alreadyPosted?.value) === expectedStart) return { status: "already_posted" };
    const awards = await getWeeklyAwards(guildId, club.club_id, { start: expectedStart, end: expectedStart + 7 * 24 * 60 * 60 * 1000 });
    if (!awards.totalMatches) return { status: "no_matches" };
    let channel = channelId?.value ? await client.channels.fetch(channelId.value).catch(() => null) : null;
    if (!channel) {
        const guild = await client.guilds.fetch(guildId).catch(() => null);
        if (guild) {
            await guild.channels.fetch().catch(() => null);
            channel = guild.channels.cache.find(candidate => {
                const normalizedName = String(candidate.name || "").toLowerCase().replace(/[^a-z]/g, "");
                return candidate.isTextBased() && (normalizedName.includes("announcement") || normalizedName === "news");
            }) || null;
        }
    }
    if (!channel?.isTextBased()) return { status: "channel_unavailable" };
    const graphic = await buildWeeklyAwardsGraphic(awards, club.club_name || "Your Club");
    await channel.send({ embeds: [makeEmbed(awards, club.club_name || "Your Club")], files: [{ attachment: graphic, name: "weekly-awards.png" }] });
    await db.run("INSERT OR REPLACE INTO guild_settings (guild_id, key, value) VALUES (?, ?, ?)", [guildId, LAST_POST_KEY, expectedStart]);
    return { status: "posted" };
}

async function runWeeklyAwards(client) {
    const start = previousWeekStart();
    const guilds = await db.all("SELECT DISTINCT guild_id FROM guild_clubs WHERE is_default = 1");
    for (const { guild_id: guildId } of guilds) {
        try {
            const result = await postWeeklyAwards(client, guildId, start);
            if (result.status === "posted") console.log(`[WeeklyAwards] Posted awards for guild ${guildId}.`);
        } catch (error) {
            console.error(`[WeeklyAwards] Failed for guild ${guildId}:`, error.message);
        }
    }
}

function startWeeklyAwardsScheduler(client) {
    cron.schedule("0 15 * * 0", () => runWeeklyAwards(client), { timezone: TZ });
    const london = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
    const parts = Object.fromEntries(london.map(part => [part.type, part.value]));
    if (parts.weekday === "Sun" && Number(parts.hour) >= 15) runWeeklyAwards(client).catch(error => console.error("[WeeklyAwards] Startup catch-up failed:", error.message));
    console.log("[WeeklyAwards] Scheduler registered for Sundays at 15:00 Europe/London.");
}

module.exports = { startWeeklyAwardsScheduler, runWeeklyAwards, postWeeklyAwards };
