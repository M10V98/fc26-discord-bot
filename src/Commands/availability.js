const { EmbedBuilder, MessageFlags, SlashCommandBuilder } = require("discord.js");
const db = require("../Utils/db");
const { canUseAdminCommands } = require("../Utils/permissions");
const { FOOTER, escapeMarkdown } = require("../Utils/embedStyle");

function safeName(value) {
    return escapeMarkdown(String(value || "Club player")).replaceAll("@", "@\u200b");
}

function savedResponse(json, userId) {
    try {
        const ids = JSON.parse(json || "[]");
        return Array.isArray(ids) && ids.map(String).includes(String(userId));
    } catch {
        return false;
    }
}

async function playerNames(interaction, userIds) {
    const uniqueIds = [...new Set(userIds.map(String))];
    const resolved = await Promise.all(uniqueIds.map(async userId => {
        const member = interaction.guild.members.cache.get(userId) ||
            await interaction.guild.members.fetch(userId).catch(() => null);
        if (member) return [userId, `<@${member.id}>`];
        const user = await interaction.client.users.fetch(userId).catch(() => null);
        return [userId, safeName(user?.username || "Former club player")];
    }));
    return new Map(resolved);
}

function warningCountQuery() {
    return `SELECT COUNT(*) AS total FROM mod_infractions
            WHERE guild_id = ? AND user_id = ? AND type = 'warn'
            AND reason LIKE 'Automatic availability warning after % missed session responses.'`;
}

async function showMissed(interaction, selectedUser) {
    if (selectedUser) {
        const rows = await db.all(
            `SELECT session_id, session_title, missed_at FROM availability_misses
             WHERE guild_id = ? AND user_id = ? ORDER BY missed_at DESC`,
            [interaction.guildId, selectedUser.id]
        );
        const names = await playerNames(interaction, [selectedUser.id]);
        const name = names.get(selectedUser.id) || "Former club player";
        if (!rows.length) {
            return interaction.editReply({
                content: `No missed availability marks are recorded for **${name}**.`,
                allowedMentions: { parse: [] }
            });
        }
        const { total: warnings = 0 } = await db.get(
            warningCountQuery(), [interaction.guildId, selectedUser.id]
        ) || {};
        const kickSettings = await db.get(
            `SELECT enabled_from FROM availability_kick_settings WHERE guild_id = ?`,
            [interaction.guildId]
        );
        const kickCount = await db.get(
            `SELECT COUNT(*) AS total FROM availability_misses
             WHERE guild_id = ? AND user_id = ? AND missed_at >= ?`,
            [interaction.guildId, selectedUser.id, Number(kickSettings?.enabled_from || 0)]
        );
        const exemption = await db.get(
            `SELECT reason FROM availability_kick_exemptions WHERE guild_id = ? AND user_id = ?`,
            [interaction.guildId, selectedUser.id]
        );
        const history = await Promise.all(rows.slice(0, 15).map(async row => {
            const unix = Math.floor(Number(row.missed_at || 0) / 1000);
            const audit = await db.get(
                `SELECT can_play_json, cannot_play_json, maybe_play_json
                 FROM availability_session_audits
                 WHERE guild_id = ? AND session_id = ?`,
                [interaction.guildId, row.session_id]
            );
            const answered = audit && (
                savedResponse(audit.can_play_json, selectedUser.id) ||
                savedResponse(audit.cannot_play_json, selectedUser.id) ||
                savedResponse(audit.maybe_play_json, selectedUser.id)
            );
            const auditText = !audit
                ? " · legacy mark (no RSVP snapshot)"
                : answered
                    ? " · ⚠️ RSVP was saved at close; this mark should be cleared"
                    : " · no response saved at close";
            return `• **${safeName(row.session_title || "Scheduled session")}** · <t:${unix}:d>${auditText}`;
        }));
        const more = rows.length > history.length ? `\n…and ${rows.length - history.length} older mark(s).` : "";
        const embed = new EmbedBuilder()
            .setColor("#ffb74d")
            .setTitle("Player availability record")
            .setDescription(
                `**Player:** ${name}\n**${rows.length}** unanswered RSVP${rows.length === 1 ? "" : "s"} · **${warnings}** automatic warning${warnings === 1 ? "" : "s"}\n` +
                `**Auto-kick counter:** ${Number(kickCount?.total || 0)}/4${exemption ? " · exempt" : ""}\n\n` +
                history.join("\n") + more
            )
            .setFooter({ ...FOOTER, text: "Misses count only when no Can Play, Cannot Play, or Maybe response was saved. Legacy marks have no response snapshot." });
        return interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
    }

    const rows = await db.all(
        `SELECT user_id, COUNT(*) AS misses, MAX(missed_at) AS latest,
                (SELECT COUNT(*) FROM availability_misses k
                 WHERE k.guild_id = m.guild_id AND k.user_id = m.user_id
                 AND k.missed_at >= COALESCE((SELECT enabled_from FROM availability_kick_settings s WHERE s.guild_id = m.guild_id), 0)) AS kick_misses,
                EXISTS (SELECT 1 FROM availability_kick_exemptions e
                        WHERE e.guild_id = m.guild_id AND e.user_id = m.user_id) AS kick_exempt,
                (SELECT COUNT(*) FROM mod_infractions i
                 WHERE i.guild_id = m.guild_id AND i.user_id = m.user_id
                 AND i.type = 'warn'
                 AND i.reason LIKE 'Automatic availability warning after % missed session responses.') AS warnings
         FROM availability_misses m
         WHERE guild_id = ?
         GROUP BY user_id
         ORDER BY misses DESC, latest DESC
         LIMIT 25`,
        [interaction.guildId]
    );
    if (!rows.length) return interaction.editReply("No missed availability records yet.");
    const names = await playerNames(interaction, rows.map(row => row.user_id));
    const lines = rows.map(row => {
        const unix = Math.floor(Number(row.latest || 0) / 1000);
        return `• **${names.get(String(row.user_id)) || "Former club player"}** · ${row.misses} missed · kick counter ${row.kick_misses}/4${row.kick_exempt ? " · exempt" : ""} · ${row.warnings} warning${Number(row.warnings) === 1 ? "" : "s"} · last <t:${unix}:R>`;
    });
    const embed = new EmbedBuilder()
        .setColor("#ffb74d")
        .setTitle("Unanswered availability · Club summary")
        .setDescription(lines.join("\n").slice(0, 4096))
        .setFooter({ ...FOOTER, text: "Use /availability action:Review missed availability user:@player to view session history." });
    return interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
}

async function clearMisses(interaction, user, sessionId) {
    if (!user && !sessionId) {
        return interaction.editReply("Choose a player, a session, or both. Choosing only a session clears every missed mark from that session.");
    }

    const filters = ["guild_id = ?"];
    const params = [interaction.guildId];
    if (user) {
        filters.push("user_id = ?");
        params.push(user.id);
    }
    if (sessionId) {
        filters.push("session_id = ?");
        params.push(sessionId);
    }
    const where = filters.join(" AND ");
    const affectedRows = await db.all(
        `SELECT DISTINCT user_id, session_title FROM availability_misses WHERE ${where}`,
        params
    );
    if (!affectedRows.length) {
        return interaction.editReply("No missed availability marks matched that player and session.");
    }

    const result = await db.run(
        `DELETE FROM availability_misses WHERE ${where}`,
        params
    );
    let removedWarnings = 0;
    for (const { user_id: userId } of affectedRows) {
        const { total: remaining = 0 } = await db.get(
            `SELECT COUNT(*) AS total FROM availability_misses WHERE guild_id = ? AND user_id = ?`,
            [interaction.guildId, userId]
        ) || {};
        const warningRows = await db.all(
            `SELECT id, reason FROM mod_infractions
             WHERE guild_id = ? AND user_id = ? AND type = 'warn'
             AND reason LIKE 'Automatic availability warning after % missed session responses.'`,
            [interaction.guildId, userId]
        );
        const supportedThreshold = Math.floor(Number(remaining) / 3) * 3;
        for (const warning of warningRows) {
            const threshold = Number(warning.reason.match(/after (\d+) missed/)?.[1] || 0);
            if (threshold > supportedThreshold) {
                await db.run(`DELETE FROM mod_infractions WHERE id = ?`, [warning.id]);
                removedWarnings += 1;
            }
        }
    }

    const names = await playerNames(interaction, affectedRows.map(row => row.user_id));
    const affectedNames = [...new Set(affectedRows.map(row => names.get(String(row.user_id)) || "Former club player"))];
    const sessionTitle = affectedRows[0]?.session_title;
    const scope = sessionId
        ? `from **${safeName(sessionTitle || "the selected session")}**`
        : `for **${names.get(user.id) || "Former club player"}**`;
    const remainingText = user
        ? await db.get(
            `SELECT COUNT(*) AS total FROM availability_misses WHERE guild_id = ? AND user_id = ?`,
            [interaction.guildId, user.id]
        ).then(row => ` They now have **${Number(row?.total || 0)}** missed session${Number(row?.total) === 1 ? "" : "s"} recorded.`)
        : ` Affected players: ${affectedNames.join(", ")}.`;
    return interaction.editReply({
        content:
            `Removed **${Number(result.changes || 0)}** missed mark${result.changes === 1 ? "" : "s"} ${scope}.${remainingText}` +
            (removedWarnings ? ` Cleared **${removedWarnings}** automatic warning record(s) that no longer met the three-miss threshold.` : ""),
        allowedMentions: { parse: [] }
    });
}

async function setKickExemption(interaction, user, reason, exempt) {
    if (!user) return interaction.editReply("Choose a Discord user for this auto-kick setting.");
    if (exempt) {
        await db.run(
            `INSERT OR REPLACE INTO availability_kick_exemptions
             (guild_id, user_id, exempted_by, reason, created_at)
             VALUES (?, ?, ?, ?, ?)`,
            [interaction.guildId, user.id, interaction.user.id, reason || null, Date.now()]
        );
        return interaction.editReply({
            content: `✅ <@${user.id}> is exempt from automatic kicks for missed availability. Their responses and missed marks will still be tracked.`,
            allowedMentions: { parse: [] }
        });
    }

    const result = await db.run(
        `DELETE FROM availability_kick_exemptions WHERE guild_id = ? AND user_id = ?`,
        [interaction.guildId, user.id]
    );
    return interaction.editReply({
        content: Number(result?.changes || 0)
            ? `✅ Automatic-kick exemption removed for <@${user.id}>. Their existing marks remain; future unanswered checks count toward the threshold.`
            : `<@${user.id}> did not have an automatic-kick exemption.`,
        allowedMentions: { parse: [] }
    });
}

async function showKickExemptions(interaction) {
    const rows = await db.all(
        `SELECT user_id, reason, created_at FROM availability_kick_exemptions
         WHERE guild_id = ? ORDER BY created_at DESC`,
        [interaction.guildId]
    );
    if (!rows.length) return interaction.editReply("No players are exempt from automatic missed-availability kicks.");
    const names = await playerNames(interaction, rows.map(row => row.user_id));
    const lines = rows.map(row => {
        const reason = row.reason ? ` · ${safeName(row.reason)}` : "";
        return `• ${names.get(String(row.user_id)) || "Former club player"}${reason}`;
    });
    const embed = new EmbedBuilder()
        .setColor("#29c9ff")
        .setTitle("Availability auto-kick exemptions")
        .setDescription(lines.join("\n").slice(0, 4096))
        .setFooter(FOOTER);
    return interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("availability")
        .setDescription("Review or clear missed session availability")
        .addStringOption(option => option
            .setName("action")
            .setDescription("Choose what to do")
            .setRequired(true)
            .addChoices(
                { name: "Review missed availability", value: "missed" },
                { name: "Clear missed marks", value: "clear" },
                { name: "Exempt from automatic kick", value: "exempt" },
                { name: "Remove kick exemption", value: "restore" },
                { name: "List kick exemptions", value: "exemptions" }
            ))
        .addUserOption(option => option
            .setName("user")
            .setDescription("Optional player to inspect or clear"))
        .addStringOption(option => option
            .setName("session")
            .setDescription("Optional session; clear it alone to remove marks for everyone")
            .setAutocomplete(true))
        .addStringOption(option => option
            .setName("reason")
            .setDescription("Optional note for the kick exemption")
            .setMaxLength(200)),

    async autocomplete(interaction) {
        const user = interaction.options.getUser("user");
        const focused = interaction.options.getFocused().toLowerCase();
        const params = [interaction.guildId];
        let userFilter = "";
        if (user) {
            userFilter = "AND user_id = ?";
            params.push(user.id);
        }
        const rows = await db.all(
            `SELECT session_id, session_title, MAX(missed_at) AS missed_at, COUNT(*) AS misses
             FROM availability_misses
             WHERE guild_id = ? ${userFilter}
             GROUP BY session_id, session_title
             ORDER BY missed_at DESC LIMIT 100`,
            params
        );
        const options = rows
            .filter(row => `${row.session_title || ""} ${new Date(Number(row.missed_at)).toLocaleDateString("en-GB")}`.toLowerCase().includes(focused))
            .slice(0, 25)
            .map(row => ({
                name: `${row.session_title || "Scheduled session"} · ${new Date(Number(row.missed_at)).toLocaleDateString("en-GB")} · ${row.misses} mark(s)`.slice(0, 100),
                value: String(row.session_id).slice(0, 100)
            }));
        return interaction.respond(options);
    },

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!canUseAdminCommands(interaction)) {
            return interaction.editReply("Only administrators or Managers can review availability records.");
        }
        const action = interaction.options.getString("action");
        if (action === "missed") {
            return showMissed(interaction, interaction.options.getUser("user"));
        }
        if (action === "exempt") {
            return setKickExemption(
                interaction,
                interaction.options.getUser("user"),
                interaction.options.getString("reason"),
                true
            );
        }
        if (action === "restore") {
            return setKickExemption(interaction, interaction.options.getUser("user"), null, false);
        }
        if (action === "exemptions") return showKickExemptions(interaction);
        return clearMisses(
            interaction,
            interaction.options.getUser("user"),
            interaction.options.getString("session")
        );
    }
};
