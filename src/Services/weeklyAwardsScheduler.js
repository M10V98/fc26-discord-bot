const cron = require("node-cron");
const db = require("../Utils/db");
const { getWeeklyAwards, previousWeekStart, nextWeekStart } = require("./clubAwards");
const { makeEmbed } = require("../Commands/awards");
const { buildWeeklyAwardsGraphic } = require("./weeklyAwardsGraphic");
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");

const TZ = "Europe/London";
const LAST_POST_KEY = "weekly_awards_last_post_start";
const ANNOUNCEMENTS_CHANNEL_ID = "1569421943281553478";
const VIP_CHAT_CHANNEL_ID = "1571171842906005686";
const AWARDS_LOCK_TTL_MS = 10 * 60 * 1000;

function approvalComponents(guildId, start) {
    return [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`weekly_awards_approve:${guildId}:${start}`).setLabel("Approve · post awards").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`weekly_awards_dismiss:${guildId}:${start}`).setLabel("Dismiss nomination").setStyle(ButtonStyle.Secondary)
    )];
}

async function storeAwardHistory(awards, status = "pending") {
    const now = Date.now();
    for (const record of awards.records || []) {
        await db.run(
            `INSERT INTO club_award_history
             (guild_id, club_id, award_start, award_end, award_type, formation_slot, player_id, player_name, discord_id, value, stats_json, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(guild_id, club_id, award_start, award_type, formation_slot) DO UPDATE SET
                player_id = excluded.player_id, player_name = excluded.player_name, discord_id = excluded.discord_id,
                value = excluded.value, stats_json = excluded.stats_json,
                status = CASE WHEN club_award_history.status = 'approved' THEN 'approved' ELSE excluded.status END`,
            [record.guildId, record.clubId, record.start, record.end, record.type, record.slot, record.playerId, record.playerName, record.discordId, record.value, JSON.stringify(record.stats), status, now]
        );
    }
}

async function handleWeeklyAwardsApproval(interaction) {
    const { canUseAdminCommands } = require("../Utils/permissions");
    if (!canUseAdminCommands(interaction)) return interaction.reply({ content: "Only a server administrator or Manager can approve weekly awards.", ephemeral: true });
    const [action, guildId, startText] = interaction.customId.split(":");
    if (String(interaction.guildId) !== String(guildId)) return interaction.reply({ content: "This approval belongs to another server.", ephemeral: true });
    const start = Number(startText);
    const pending = await db.get("SELECT value FROM guild_settings WHERE guild_id = ? AND key = ?", [guildId, `weekly_awards_pending_${start}`]);
    if (!pending) return interaction.reply({ content: "This weekly awards proposal is already resolved.", ephemeral: true });
    const status = action === "weekly_awards_approve" ? "approved" : "dismissed";
    await db.run("UPDATE club_award_history SET status = ?, resolved_at = ? WHERE guild_id = ? AND award_start = ? AND status = 'pending'", [status, Date.now(), guildId, start]);
    await db.run("DELETE FROM guild_settings WHERE guild_id = ? AND key = ?", [guildId, `weekly_awards_pending_${start}`]);
    if (status === "dismissed") return interaction.update({ content: "Weekly award nominations dismissed. They remain in the history as dismissed, not official awards.", embeds: interaction.message.embeds, components: [] });

    try {
        const club = await db.get("SELECT * FROM guild_clubs WHERE guild_id = ? AND is_default = 1", [guildId]);
        if (!club) throw new Error("No default club is linked.");
        const guild = interaction.guild;
        const awards = await getWeeklyAwards(guildId, club.club_id, { start, end: nextWeekStart(start), guild });
        const channel = await interaction.client.channels.fetch(ANNOUNCEMENTS_CHANNEL_ID).catch(() => null);
        if (!channel?.isTextBased()) throw new Error("Announcements channel is unavailable.");
        const graphic = await buildWeeklyAwardsGraphic(awards, club.club_name || "Your Club");
        await channel.send({ embeds: [makeEmbed(awards, club.club_name || "Your Club")], files: [{ attachment: graphic, name: "weekly-awards.png" }], allowedMentions: { parse: [] } });
        await db.run("INSERT OR REPLACE INTO guild_settings (guild_id, key, value) VALUES (?, ?, ?)", [guildId, LAST_POST_KEY, start]);
        return interaction.update({ content: `Weekly awards approved and posted in <#${ANNOUNCEMENTS_CHANNEL_ID}>.`, embeds: interaction.message.embeds, components: [] });
    } catch (error) {
        await db.run("UPDATE club_award_history SET status = 'pending', resolved_at = NULL WHERE guild_id = ? AND award_start = ? AND status = 'approved'", [guildId, start]);
        await db.run("INSERT OR REPLACE INTO guild_settings (guild_id, key, value) VALUES (?, ?, ?)", [guildId, `weekly_awards_pending_${start}`, String(start)]);
        return interaction.reply({ content: `Approval saved, but I couldn't publish the awards: ${error.message}. The proposal remains pending for retry.`, ephemeral: true });
    }
}

async function postWeeklyAwards(client, guildId, expectedStart = previousWeekStart()) {
    const club = await db.get("SELECT * FROM guild_clubs WHERE guild_id = ? AND is_default = 1", [guildId]);
    if (!club) return { status: "not_configured" };
    const alreadyPosted = await db.get("SELECT value FROM guild_settings WHERE guild_id = ? AND key = ?", [guildId, LAST_POST_KEY]);
    if (Number(alreadyPosted?.value) === expectedStart) return { status: "already_posted" };
    const pending = await db.get("SELECT value FROM guild_settings WHERE guild_id = ? AND key = ?", [guildId, `weekly_awards_pending_${expectedStart}`]);
    if (pending) return { status: "awaiting_approval" };

    // Claim this weekly run atomically. The cron and startup catch-up can
    // overlap during a Sunday restart; without a claim, both could send drafts.
    const lockKey = `weekly_awards_building_${expectedStart}`;
    const claimValue = String(Date.now());
    let claim = await db.run(
        "INSERT OR IGNORE INTO guild_settings (guild_id, key, value) VALUES (?, ?, ?)",
        [guildId, lockKey, claimValue]
    );
    if (!claim.changes) {
        const existing = await db.get("SELECT value FROM guild_settings WHERE guild_id = ? AND key = ?", [guildId, lockKey]);
        if (existing && Date.now() - Number(existing.value || 0) < AWARDS_LOCK_TTL_MS) return { status: "already_running" };
        if (existing) await db.run("DELETE FROM guild_settings WHERE guild_id = ? AND key = ? AND value = ?", [guildId, lockKey, existing.value]);
        claim = await db.run(
            "INSERT OR IGNORE INTO guild_settings (guild_id, key, value) VALUES (?, ?, ?)",
            [guildId, lockKey, claimValue]
        );
        if (!claim.changes) return { status: "already_running" };
    }

    try {
        const currentPending = await db.get("SELECT value FROM guild_settings WHERE guild_id = ? AND key = ?", [guildId, `weekly_awards_pending_${expectedStart}`]);
        if (currentPending) return { status: "awaiting_approval" };
        const currentPosted = await db.get("SELECT value FROM guild_settings WHERE guild_id = ? AND key = ?", [guildId, LAST_POST_KEY]);
        if (Number(currentPosted?.value) === expectedStart) return { status: "already_posted" };

        const guild = client.guilds.cache.get(String(guildId)) || await client.guilds.fetch(String(guildId)).catch(() => null);
        const awards = await getWeeklyAwards(guildId, club.club_id, { start: expectedStart, end: nextWeekStart(expectedStart), guild });
        if (!awards.totalMatches) return { status: "no_matches" };
        const channel = await client.channels.fetch(VIP_CHAT_CHANNEL_ID).catch(() => null);
        if (!channel?.isTextBased()) return { status: "channel_unavailable" };
        const graphic = await buildWeeklyAwardsGraphic(awards, club.club_name || "Your Club");
        await storeAwardHistory(awards, "pending");
        await db.run("INSERT OR REPLACE INTO guild_settings (guild_id, key, value) VALUES (?, ?, ?)", [guildId, `weekly_awards_pending_${expectedStart}`, String(expectedStart)]);
        try {
            await channel.send({ embeds: [makeEmbed(awards, club.club_name || "Your Club", { pending: true })], files: [{ attachment: graphic, name: "weekly-awards.png" }], components: approvalComponents(guildId, expectedStart), allowedMentions: { parse: [] } });
        } catch (error) {
            await db.run("DELETE FROM guild_settings WHERE guild_id = ? AND key = ?", [guildId, `weekly_awards_pending_${expectedStart}`]);
            throw error;
        }
        return { status: "awaiting_approval" };
    } finally {
        await db.run("DELETE FROM guild_settings WHERE guild_id = ? AND key = ? AND value = ?", [guildId, lockKey, claimValue]).catch(() => null);
    }
}

async function runWeeklyAwards(client) {
    const start = previousWeekStart();
    const guilds = await db.all("SELECT DISTINCT guild_id FROM guild_clubs WHERE is_default = 1");
    for (const { guild_id: guildId } of guilds) {
        try {
            const result = await postWeeklyAwards(client, guildId, start);
            if (result.status === "awaiting_approval") console.log(`[WeeklyAwards] Sent weekly awards to VIP Chat for approval in guild ${guildId}.`);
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

module.exports = { startWeeklyAwardsScheduler, runWeeklyAwards, postWeeklyAwards, handleWeeklyAwardsApproval, storeAwardHistory };
