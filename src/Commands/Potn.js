const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const db = require("../Utils/db");
const eaApi = require("../Services/eaApi");
const { startPotnPlayerSelection, aggregateFriendlySession } = require("../Services/potn");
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

async function loadFriendlyMatches(interaction, clubId, requestedSession, hours = 8) {
    if (requestedSession) {
        const offset = SESSION_OFFSETS[requestedSession] ?? 0;
        const sessions = await db.all(
            "SELECT * FROM automode_sessions WHERE guild_id = ? AND club_id = ? ORDER BY ended_at DESC LIMIT 1 OFFSET ?",
            [interaction.guild.id, String(clubId), offset]
        );
        const savedSession = sessions[0];
        if (!savedSession) return { error: `There isn't a saved ${SESSION_CHOICES[offset]?.name?.toLowerCase() || "AutoMode session"} yet.` };
        let ids = [];
        try { ids = JSON.parse(savedSession.match_ids_json || "[]"); } catch {}
        if (!Array.isArray(ids) || !ids.length) return { error: "That saved session has no archived matches." };
        const rows = await db.all(
            `SELECT match_json FROM match_archive WHERE guild_id = ? AND club_id = ? AND match_id IN (${ids.map(() => "?").join(",")}) ORDER BY timestamp`,
            [interaction.guild.id, String(clubId), ...ids.map(String)]
        );
        return {
            matches: rows.map(row => { try { return JSON.parse(row.match_json); } catch { return null; } }).filter(Boolean),
            startedAt: Number(savedSession.started_at),
            proposalId: `potn-manual-${interaction.guild.id}-${clubId}-${savedSession.started_at}-${Date.now()}`,
            sessionDescription: `${SESSION_CHOICES[offset]?.name || "Saved session"} · ${new Date(Number(savedSession.ended_at) * 1000).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" })}`
        };
    }

    const since = Math.floor(Date.now() / 1000) - hours * 3600;
    const rows = await db.all(
        "SELECT match_json FROM match_archive WHERE guild_id = ? AND club_id = ? AND timestamp >= ? ORDER BY timestamp",
        [interaction.guild.id, String(clubId), since]
    );
    let matches = rows.map(row => { try { return JSON.parse(row.match_json); } catch { return null; } }).filter(Boolean);
    matches = matches.filter(match => isFriendly(match, clubId));
    if (!matches.length) {
        const live = await eaApi.getRecentMatches(clubId, { limit: 50 }).catch(() => []);
        matches = live.filter(match => Number(match.timestamp || 0) >= since && isFriendly(match, clubId));
    }
    return {
        matches,
        startedAt: Date.now(),
        proposalId: `potn-manual-${interaction.guild.id}-${clubId}-${Date.now()}`,
        sessionDescription: `Last ${hours} hours`
    };
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("potn")
        .setDescription("Nominate a Player of the Night for manager approval")
        .addStringOption(option => option.setName("session").setDescription("Choose a saved AutoMode session").addChoices(...SESSION_CHOICES))
        .addIntegerOption(option => option.setName("hours").setDescription("Without a saved session, use friendly matches from this many hours").addChoices(
            { name: "Last 2 hours", value: 2 }, { name: "Last 4 hours", value: 4 }, { name: "Last 8 hours", value: 8 },
            { name: "Last 12 hours", value: 12 }, { name: "Last 24 hours", value: 24 }
        ))
        .addStringOption(option => option.setName("player").setDescription("Optional gamertag from the selected session; otherwise choose it after submitting").setAutocomplete(true))
        .addAttachmentOption(option => option
            .setName("image")
            .setDescription("Optional photo to use on the POTN card")),
    async autocomplete(interaction) {
        if (interaction.options.getFocused(true).name !== "player") return interaction.respond([]);
        const club = await db.get("SELECT * FROM guild_clubs WHERE guild_id = ? AND is_default = 1", [interaction.guild.id]);
        if (!club) return interaction.respond([]);
        const selectedSession = interaction.options.getString("session");
        const hours = interaction.options.getInteger("hours") || 8;
        const loaded = await loadFriendlyMatches(interaction, club.club_id, selectedSession, hours).catch(() => null);
        if (!loaded?.matches?.length) return interaction.respond([]);
        const focused = String(interaction.options.getFocused() || "").toLowerCase();
        const aggregated = aggregateFriendlySession(loaded.matches.filter(match => isFriendly(match, club.club_id)), club.club_id);
        const choices = (aggregated?.players || [])
            .filter(player => String(player.name).toLowerCase().includes(focused))
            .slice(0, 25)
            .map(player => ({
                name: `${player.name} · ${player.pi.toFixed(1)} PI · ${player.apps} app${player.apps === 1 ? "" : "s"}`.slice(0, 100),
                value: String(player.id).slice(0, 100)
            }));
        return interaction.respond(choices);
    },
    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!canUseAdminCommands(interaction)) return interaction.editReply("Only administrators or Managers can nominate a Player of the Night.");
        const club = await db.get("SELECT * FROM guild_clubs WHERE guild_id = ? AND is_default = 1", [interaction.guild.id]);
        if (!club) return interaction.editReply("No club is linked yet. Ask a manager to use `/club server add`.");

        const requestedSession = interaction.options.getString("session");
        const hours = interaction.options.getInteger("hours") || 8;
        const loaded = await loadFriendlyMatches(interaction, club.club_id, requestedSession, hours);
        if (loaded.error) return interaction.editReply(loaded.error);
        const friendlies = loaded.matches.filter(match => isFriendly(match, club.club_id));
        if (!friendlies.length) return interaction.editReply("No friendly matches were found in that session. Competitive matches are excluded from Player of the Night.");
        return startPotnPlayerSelection(interaction, friendlies, {
            clubId: club.club_id,
            proposalId: loaded.proposalId,
            startedAt: loaded.startedAt,
            photoUrl: interaction.options.getAttachment("image")?.url || null,
            selectedPlayerId: interaction.options.getString("player"),
            sessionDescription: `${loaded.sessionDescription} · ${friendlies.length} friendly ${friendlies.length === 1 ? "match" : "matches"}`
        });
    }
};
