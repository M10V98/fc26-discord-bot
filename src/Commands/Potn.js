const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const db = require("../Utils/db");
const eaApi = require("../Services/eaApi");
const { proposeFriendlyPotnSession } = require("../Services/potn");
const { canUseAdminCommands } = require("../Utils/permissions");

function isFriendly(match, clubId) {
    return /friendly/i.test(String(match.matchType || match.matchtype || match.clubs?.[String(clubId)]?.matchType || match.clubs?.[String(clubId)]?.matchtype || ""));
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("potn")
        .setDescription("Send a Player of the Night nomination to managers for approval")
        .addIntegerOption(option => option.setName("hours").setDescription("Include friendly matches from this many hours").addChoices(
            { name: "Last 2 hours", value: 2 }, { name: "Last 4 hours", value: 4 }, { name: "Last 8 hours", value: 8 },
            { name: "Last 12 hours", value: 12 }, { name: "Last 24 hours", value: 24 }
        )),
    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!canUseAdminCommands(interaction)) return interaction.editReply("Only administrators or Managers can nominate a Player of the Night.");
        const club = await db.get("SELECT * FROM guild_clubs WHERE guild_id = ? AND is_default = 1", [interaction.guild.id]);
        if (!club) return interaction.editReply("No club is linked yet. Ask a manager to use `/club server add`.");
        const hours = interaction.options.getInteger("hours") || 8;
        const since = Math.floor(Date.now() / 1000) - hours * 60 * 60;
        let matches = await db.all("SELECT match_json FROM match_archive WHERE guild_id = ? AND club_id = ? AND timestamp >= ? ORDER BY timestamp", [interaction.guild.id, String(club.club_id), since]);
        let parsed = matches.map(row => { try { return JSON.parse(row.match_json); } catch { return null; } }).filter(Boolean).filter(match => isFriendly(match, club.club_id));
        if (!parsed.length) {
            const live = await eaApi.getRecentMatches(club.club_id, { limit: 30 }).catch(() => []);
            parsed = live.filter(match => Number(match.timestamp || 0) >= since && isFriendly(match, club.club_id));
        }
        if (!parsed.length) return interaction.editReply(`No friendly matches were found in the last ${hours} hours.`);
        const proposed = await proposeFriendlyPotnSession(interaction.client, interaction.guild.id, club.club_id, parsed);
        if (!proposed) return interaction.editReply("I couldn't send a nomination. Set the manager approvals and Player of the Night channels with `/settings channel` first; this session may also already have a proposal.");
        return interaction.editReply(`Nomination sent to the manager chat for approval: **${proposed.name}** from ${parsed.length} friendly match${parsed.length === 1 ? "" : "es"}.`);
    }
};
