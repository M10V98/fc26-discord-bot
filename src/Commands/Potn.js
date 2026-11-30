const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const db = require("../Utils/db");
const eaApi = require("../Services/eaApi");
const { proposeFriendlyPotnSession } = require("../Services/potn");
const { canUseAdminCommands } = require("../Utils/permissions");
const { isFriendly } = require("../Utils/matchScore");

const SESSION_CHOICES = [
    { name: "Latest AutoMode session", value: "latest" },
    { name: "Previous session", value: "previous" },
    { name: "3 sessions ago", value: "third" },
    { name: "4 sessions ago", value: "fourth" },
    { name: "5 sessions ago", value: "fifth" }
];
const SESSION_OFFSETS = { latest: 0, previous: 1, third: 2, fourth: 3, fifth: 4 };

module.exports = {
    data: new SlashCommandBuilder()
        .setName("potn")
        .setDescription("Nominate a Player of the Night for manager approval")
        .addStringOption(option => option.setName("session").setDescription("Choose a saved AutoMode session").addChoices(...SESSION_CHOICES))
        .addUserOption(option => option.setName("player").setDescription("Manually nominate a linked player from that session"))
        .addIntegerOption(option => option.setName("hours").setDescription("Without a saved session, use friendly matches from this many hours").addChoices(
            { name: "Last 2 hours", value: 2 }, { name: "Last 4 hours", value: 4 }, { name: "Last 8 hours", value: 8 },
            { name: "Last 12 hours", value: 12 }, { name: "Last 24 hours", value: 24 }
        )),
    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!canUseAdminCommands(interaction)) return interaction.editReply("Only administrators or Managers can nominate a Player of the Night.");
        const club = await db.get("SELECT * FROM guild_clubs WHERE guild_id = ? AND is_default = 1", [interaction.guild.id]);
        if (!club) return interaction.editReply("No club is linked yet. Ask a manager to use `/club server add`.");

        const requestedSession = interaction.options.getString("session");
        const selectedUser = interaction.options.getUser("player");
        const hours = interaction.options.getInteger("hours") || 8;
        let parsed = [];
        let startedAt = Date.now();
        let proposalId;
        let sessionDescription;

        if (requestedSession) {
            const offset = SESSION_OFFSETS[requestedSession] ?? 0;
            const sessions = await db.all(
                "SELECT * FROM automode_sessions WHERE guild_id = ? AND club_id = ? ORDER BY ended_at DESC LIMIT 1 OFFSET ?",
                [interaction.guild.id, String(club.club_id), offset]
            );
            const savedSession = sessions[0];
            if (!savedSession) return interaction.editReply(`There isn't a saved ${SESSION_CHOICES[offset]?.name?.toLowerCase() || "AutoMode session"} yet.`);
            startedAt = Number(savedSession.started_at);
            let ids = [];
            try { ids = JSON.parse(savedSession.match_ids_json || "[]"); } catch {}
            if (!Array.isArray(ids) || !ids.length) return interaction.editReply("That saved session has no archived matches.");
            const rows = await db.all(
                `SELECT match_json FROM match_archive WHERE guild_id = ? AND club_id = ? AND match_id IN (${ids.map(() => "?").join(",")}) ORDER BY timestamp`,
                [interaction.guild.id, String(club.club_id), ...ids.map(String)]
            );
            parsed = rows.map(row => { try { return JSON.parse(row.match_json); } catch { return null; } }).filter(Boolean);
            proposalId = `potn-${interaction.guild.id}-${club.club_id}-${startedAt}`;
            const date = new Date(Number(savedSession.ended_at) * 1000).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" });
            sessionDescription = `${SESSION_CHOICES[offset]?.name || "Saved session"} · ${date}`;
        } else {
            const since = Math.floor(Date.now() / 1000) - hours * 3600;
            const rows = await db.all("SELECT match_json FROM match_archive WHERE guild_id = ? AND club_id = ? AND timestamp >= ? ORDER BY timestamp", [interaction.guild.id, String(club.club_id), since]);
            parsed = rows.map(row => { try { return JSON.parse(row.match_json); } catch { return null; } }).filter(Boolean);
            parsed = parsed.filter(match => isFriendly(match, club.club_id));
            if (!parsed.length) {
                const live = await eaApi.getRecentMatches(club.club_id, { limit: 50 }).catch(() => []);
                parsed = live.filter(match => Number(match.timestamp || 0) >= since && isFriendly(match, club.club_id));
            }
            proposalId = `potn-manual-${interaction.guild.id}-${club.club_id}-${Date.now()}`;
            sessionDescription = `Last ${hours} hours`;
        }

        const friendlies = parsed.filter(match => isFriendly(match, club.club_id));
        if (!friendlies.length) return interaction.editReply("No friendly matches were found in that session. Competitive matches are excluded from Player of the Night.");
        try {
            const proposed = await proposeFriendlyPotnSession(interaction.client, interaction.guild.id, club.club_id, friendlies, {
                playerDiscordId: selectedUser?.id,
                proposalId,
                startedAt
            });
            if (!proposed) return interaction.editReply("I couldn't create a nomination. That session may already have a proposal.");
            return interaction.editReply(`Nomination sent to VIP-CHAT for manager approval: **${proposed.name}** · **${proposed.performanceIndex.toFixed(1)} PI** · ${friendlies.length} friendly match${friendlies.length === 1 ? "" : "es"} (${sessionDescription}).`);
        } catch (error) {
            return interaction.editReply(error.message || "I couldn't send the nomination to VIP-CHAT. Check my access to the approval and POTN channels.");
        }
    }
};
