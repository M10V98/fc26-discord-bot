const {
    SlashCommandBuilder,
    MessageFlags
} = require("discord.js");

const {
    syncGuildStats
} = require("../Services/autoStatsSync");
const {
    addLinkedClub,
    getLinkedClubs,
    removeLinkedClub,
    setDefaultClub
} = require("../Services/clubLinks");
const { canUseAdminCommands } = require("../Utils/permissions");
const dataCommands = {
    stats: require("./stats"),
    members: require("./members"),
    top: require("./top"),
    fixtures: require("./fixtures"),
    staff: require("./staff"),
    siteawards: require("./siteAwards"),
    awards: require("./awards"),
    ratings: require("./Ratings")
};

function clubLabel(row) {
    return row.club_name
        ? `${row.club_name} (${row.club_id})`
        : String(row.club_id);
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("club")
        .setDescription("Club stats, squad info, fixtures, awards and setup")
        .addStringOption(option => option.setName("section").setDescription("Choose a club tool").setRequired(true).addChoices(
            { name: "Club Statistics", value: "stats" },
            { name: "Members", value: "members" },
            { name: "Top Players", value: "top" },
            { name: "Fixtures", value: "fixtures" },
            { name: "Staff", value: "staff" },
            { name: "Website Awards", value: "siteawards" },
            { name: "Weekly Awards", value: "awards" },
            { name: "Tracked Average Ratings", value: "ratings" },
            { name: "Add Linked Club", value: "add" },
            { name: "Choose Default Club", value: "default" },
            { name: "List Linked Clubs", value: "list" },
            { name: "Remove Linked Club", value: "remove" }
        ))
        .addStringOption(option => option.setName("clubid").setDescription("EA Club ID to link"))
        .addBooleanOption(option => option.setName("make_default").setDescription("Make this the server default"))
        .addStringOption(option => option.setName("club").setDescription("Linked club name or EA Club ID")),

    async execute(interaction) {
        const action = interaction.options.getString("section");
        if (dataCommands[action]) return dataCommands[action].execute(interaction);

        if (!canUseAdminCommands(interaction)) {
            return interaction.reply({
                content: "Only administrators or Managers can manage server clubs.",
                flags: MessageFlags.Ephemeral
            });
        }

        await interaction.deferReply({
            flags: MessageFlags.Ephemeral
        });

        try {
            const guildId =
                interaction.guild.id;

            if (action === "list") {
                const clubs =
                    await getLinkedClubs(guildId);

                if (!clubs.length) {
                    return interaction.editReply(
                        "No clubs are linked yet. Choose `/club` → Add Linked Club to connect one."
                    );
                }

                return interaction.editReply(
                    clubs
                        .map(row =>
                            `${Number(row.is_default) ? "Default: " : "Tracked: "}${clubLabel(row)}`
                        )
                        .join("\n")
                );
            }

            if (action === "add") {
                const clubId =
                    interaction.options.getString("clubid");
                const makeDefault =
                    interaction.options.getBoolean("make_default") ?? false;
                if (!clubId) return interaction.editReply("Enter the EA Club ID in the Club ID field to link a club.");
                const linked =
                    await addLinkedClub(
                        guildId,
                        clubId,
                        {
                            makeDefault
                        }
                    );
                const syncResult =
                    await syncGuildStats(
                        guildId,
                        linked.club_id,
                        {
                            forceRefresh: true
                        }
                    );

                return interaction.editReply(
                    `Added ${clubLabel(linked)}${Number(linked.is_default) ? " as the server default" : ""}.\nSynced ${syncResult.processed} recent match${syncResult.processed === 1 ? "" : "es"} automatically.`
                );
            }

            if (action === "default") {
                const clubInput =
                    interaction.options.getString("club");
                if (!clubInput) return interaction.editReply("Choose or enter a linked club name or ID.");
                const club =
                    await setDefaultClub(
                        guildId,
                        clubInput
                    );

                if (!club) {
                    return interaction.editReply(
                        "That club is not linked, or the name matches more than one linked club. Use `/club server list` to check the exact name."
                    );
                }

                return interaction.editReply(
                    `Server default club set to ${clubLabel(club)}.`
                );
            }

            if (action === "remove") {
                const clubInput =
                    interaction.options.getString("club");
                if (!clubInput) return interaction.editReply("Choose or enter a linked club name or ID.");
                const result =
                    await removeLinkedClub(
                        guildId,
                        clubInput
                    );

                if (!result.removed) {
                    return interaction.editReply(
                        "That club is not linked to this server, or the name matches more than one linked club."
                    );
                }

                return interaction.editReply(
                    result.nextDefault
                        ? `Removed ${clubInput}. New default club: ${clubLabel(result.nextDefault)}.`
                        : `Removed ${clubInput}. No clubs are linked now.`
                );
            }

            return interaction.editReply(
                "Unknown club command."
            );
        } catch (err) {
            console.error("club command error:", err);

            return interaction.editReply(
                err.message === "invalid_club_id"
                    ? "That is not a valid EA ClubID. Enter the numeric ClubID or paste an EA Clubs URL containing `clubId=`."
                    : "Failed to manage server clubs. Check bot logs for details."
            );
        }
    }
};
