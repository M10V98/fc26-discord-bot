const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require("discord.js");
const { FOOTER, infoBlock } = require("../Utils/embedStyle");
const { canUseAdminCommands } = require("../Utils/permissions");

function hasPermission(interaction, permission) {
    return Boolean(interaction.memberPermissions?.has(permission));
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("help")
        .setDescription("Browse FC Valenza bot commands"),

    async execute(interaction) {
        const manager = canUseAdminCommands(interaction);
        const moderator = manager || hasPermission(interaction, PermissionFlagsBits.ModerateMembers);
        const sections = [
            infoBlock([
                "Pick a category command and choose an option from its list.",
                "Competitive = friendly match data · Casual = league and playoff data."
            ]),
            "",
            "**⚽ Match analysis**",
            "`/competitive` → Recent Matches · Club Statistics · Top Players · Rating Leaderboard · Player Statistics · In-form Players · Last Five Match Graphic",
            "`/casual` → the same views for league and playoff matches, plus League / Playoff Form Trends.",
            "`/automode` → standalone live match tracking and end-of-session recap / POTN workflow.",
            "",
            "**👤 Player tools · `/player`**",
            "Achievements · Recent Form · Compare Players · Career Statistics · Club Player Statistics · Player Card · Player Builder · Player Chemistry · Claim / Unclaim · XP Tracking · XP Leaderboard.",
            "",
            "**🏟️ Club tools · `/club`**",
            "Club Statistics · Members · Top Players · VPG Fixtures and Results · Club Staff · Website Awards snapshot · Weekly Performance Index Awards · Tracked Average Ratings · linked club setup.",
            "Staff and website award cards are copied club records. VPG supplies fixtures only; CPG remains on the CPG app.",
            "",
            "**🗓️ Sessions · `/session`**",
            "Schedule a Session · Availability and Missed Marks · Session Recap · Player of the Night. Manual POTN: `/potn` lets you choose a saved session and search/select a gamertag from its players; leave Player blank to get the player dropdown after submitting. Then choose the card position. Dismissing an automatic suggestion opens the same player and position dropdowns for that session.",
            manager ? "Managers: `/availability action:Clear missed marks` removes false records for a player or selected session. `Exempt from automatic kick`, `Remove kick exemption`, and `List kick exemptions` manage the four unanswered-check kick rule. Only unanswered RSVPs count; missed records from before the rule went live are excluded." : null,
            "",
            "**💬 Club assistant**",
            "`/ask` → ask about FC Valenza players, matches, stats, fixtures, awards, staff and history. Follow-up questions work within the same hour.",
            "",
            "**🎮 Quiz · `/quiz`**",
            "Choose **Start a Quiz** for a timed football quiz or **Quiz Leaderboard** for the server standings.",
            "",
            moderator ? "**🛡️ Moderation · `/mod`**" : null,
            moderator ? "Choose an action from the menu, then fill in the member and any action details. Includes warnings, infractions, warning resets, timeouts and bans. Access is limited to managers and administrators." : null,
            "",
            manager ? "**⚙️ Server admin · `/admin`**" : null,
            manager ? "Settings · link a player for a member · sync stats · reset tracked stats · event codes." : null,
            "",
            "**Need help?** Run `/help` any time, then choose a category and its option."
        ].filter(value => value !== null);

        const embed = new EmbedBuilder()
            .setColor(0x27c3f3)
            .setTitle("FC Valenza Bot · Command Guide")
            .setDescription(sections.join("\n"))
            .setFooter(FOOTER);
        return interaction.reply({ embeds: [embed] });
    }
};
