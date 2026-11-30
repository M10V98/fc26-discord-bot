const {
    SlashCommandBuilder,
    EmbedBuilder,
    PermissionFlagsBits
} = require("discord.js");

const { FOOTER, infoBlock } = require("../Utils/embedStyle");
const { canUseAdminCommands } = require("../Utils/permissions");

function hasPermission(interaction, permission) {
    return Boolean(interaction.memberPermissions?.has(permission));
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("help")
        .setDescription("Show the bot's main commands"),

    async execute(interaction) {
        const isManager = canUseAdminCommands(interaction);
        const canModerate = isManager || hasPermission(interaction, PermissionFlagsBits.ModerateMembers);
        const lines = [
            infoBlock([
                isManager
                    ? "Link your EA club, claim your player, then use the commands below to track your squad."
                    : "Claim your player to see your profile and club stats.",
                "League and playoff stats stay separate from competitive friendly stats."
            ]),
            "",
            "**Matches & awards**",
            "`/matches` shows recent results and match graphics. `/automode` posts live results and a recap when the session ends after 1 hour without activity.",
            "`/sessionrecap` makes a recap on demand. `/awards` shows the last completed week; `/potn` nominates from a saved session or recent friendlies for manager approval.",
            "",
            "**Players & club stats**",
            "`/stats`, `/members`, `/fixtures`, `/top`, `/ratings`, `/leaderboard`, and `/in-form` cover club results, squad stats, and form.",
            "`/player` has achievements, form, and player comparisons. `/playerstats` and `/career` show player records. `/playerbuilds` opens the FC 27 builder.",
            "`/competitive` opens friendly-only match, player, rating, and form stats. `/claim` and `/unclaim` link or unlink your player.",
            "",
            "**Football help**",
            "`/coach` gives tactical advice or reviews recent matches. `/ask` answers general football questions.",
            "",
            "**Sessions & community**",
            "`/schedule` manages team sessions and RSVPs. `/quiz`, `/inform`, and `/staff` support the community.",
            isManager ? "" : null,
            isManager ? "**Manager tools**" : null,
            isManager ? "`/club` manages linked clubs. `/adminclaim` links a player for another member. `/settings` configures bot channels. `/syncstats` updates match history." : null,
            isManager ? "`/mod` manages moderation and staff actions." : null,
            canModerate ? "" : null,
            canModerate ? "**Moderation**" : null,
            canModerate ? "Use `/mod` to warn, timeout, or ban members and review infractions." : null
        ].filter(value => value !== null);

        const embed = new EmbedBuilder()
            .setColor("#27c3f3")
            .setTitle("FC Valenza Bot · Help")
            .setDescription(lines.join("\n"))
            .setFooter(FOOTER);

        await interaction.reply({ embeds: [embed] });
    }
};
