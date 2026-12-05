const { EmbedBuilder, MessageFlags, SlashCommandBuilder } = require("discord.js");
const db = require("../Utils/db");
const { canUseAdminCommands } = require("../Utils/permissions");
const { FOOTER, escapeMarkdown } = require("../Utils/embedStyle");

function safeName(value) {
    return escapeMarkdown(String(value || "Club player")).replaceAll("@", "@\u200b");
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
            `SELECT session_title, missed_at FROM availability_misses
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
        const history = rows.slice(0, 15).map(row => {
            const unix = Math.floor(Number(row.missed_at || 0) / 1000);
            return `• **${safeName(row.session_title || "Scheduled session")}** · <t:${unix}:d>`;
        });
        const more = rows.length > history.length ? `\n…and ${rows.length - history.length} older mark(s).` : "";
        const embed = new EmbedBuilder()
            .setColor("#ffb74d")
            .setTitle("Player availability record")
            .setDescription(
                `**Player:** ${name}\n**${rows.length}** missed session${rows.length === 1 ? "" : "s"} · **${warnings}** automatic warning${warnings === 1 ? "" : "s"}\n\n` +
                history.join("\n") + more
            )
            .setFooter(FOOTER);
        return interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
    }

    const rows = await db.all(
        `SELECT user_id, COUNT(*) AS misses, MAX(missed_at) AS latest,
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
        return `• **${names.get(String(row.user_id)) || "Former club player"}** · ${row.misses} missed · ${row.warnings} warning${Number(row.warnings) === 1 ? "" : "s"} · last <t:${unix}:R>`;
    });
    const embed = new EmbedBuilder()
        .setColor("#ffb74d")
        .setTitle("Missed availability · Club summary")
        .setDescription(lines.join("\n").slice(0, 4096))
        .setFooter({ ...FOOTER, text: "Use /availability missed user to view a player's session history." });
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

module.exports = {
    data: new SlashCommandBuilder()
        .setName("availability")
        .setDescription("Review and manage missed session availability")
        .addSubcommand(subcommand => subcommand
            .setName("missed")
            .setDescription("View missed availability totals and session history")
            .addUserOption(option => option
                .setName("user")
                .setDescription("Optional player to inspect")))
        .addSubcommand(subcommand => subcommand
            .setName("clear")
            .setDescription("Remove an incorrect missed availability mark")
            .addUserOption(option => option
                .setName("user")
                .setDescription("Optional player; omit it to clear everyone for a selected session"))
            .addStringOption(option => option
                .setName("session")
                .setDescription("Choose a specific missed session; leave blank to clear all")
                .setAutocomplete(true))),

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
        const action = interaction.options.getSubcommand();
        if (action === "missed") {
            return showMissed(interaction, interaction.options.getUser("user"));
        }
        return clearMisses(
            interaction,
            interaction.options.getUser("user"),
            interaction.options.getString("session")
        );
    }
};
