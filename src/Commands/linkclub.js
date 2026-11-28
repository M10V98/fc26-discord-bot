const {
    SlashCommandBuilder,
    MessageFlags
} = require("discord.js");

const {
    syncGuildStats
} = require("../Services/autoStatsSync");
const {
    addLinkedClub
} = require("../Services/clubLinks");
const { canUseAdminCommands } = require("../Utils/permissions");

async function linkById(interaction, clubId) {
    console.log({
        guild: interaction.guild,
        guildId: interaction.guildId
    });

    const linked =
        await addLinkedClub(
            interaction.guild.id,
            clubId,
            {
                makeDefault: true
            }
        );

    const syncResult =
        await syncGuildStats(
            interaction.guild.id,
            clubId,
            {
                forceRefresh: true
            }
        );

    await interaction.editReply(
        `Club linked as the server default: ${linked.club_name || linked.club_id}\nSynced ${syncResult.processed} recent match${syncResult.processed === 1 ? "" : "es"} automatically.`
    );
}

module.exports = {
    hidden: true,
    data: new SlashCommandBuilder()
        .setName("linkclub")
        .setDescription("Link your EA club. Find your ClubID on the EA Clubs Ranking website.")
        .addStringOption(option =>
            option
                .setName("clubid")
                .setDescription("EA ClubID from the EA Clubs Ranking website")
                .setRequired(true)
        ),

    async execute(interaction) {
        if (!canUseAdminCommands(interaction)) {
            return interaction.reply({
                content: "You must be an administrator or Manager to use this command.",
                flags: MessageFlags.Ephemeral
            });
        }

        await interaction.deferReply({
            flags: MessageFlags.Ephemeral
        });

        try {
            return linkById(
                interaction,
                interaction.options.getString("clubid")
            );
        } catch (err) {
            console.error("linkclub error:", err);

            await interaction.editReply(
                err.message === "invalid_club_id"
                    ? "That is not a valid EA ClubID. Enter the numeric ClubID or paste an EA Clubs URL containing `clubId=`."
                    : "Failed to link club."
            );
        }
    }
};
