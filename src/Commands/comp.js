const {
    SlashCommandBuilder
} = require("discord.js");

const sections = {
    graphic: require("./Matches"),
    divisionform: require("./inform"),
    matches: require("./compmatches"),
    stats: require("./compstats"),
    top: require("./comptop"),
    ratings: require("./compratings"),
    player: require("./compplayerstats"),
    form: require("./compin-form")
};

function categoryCommand(name, description) {
    const sectionChoices = [
        { name: "Recent Matches", value: "matches" },
        { name: "Club Statistics", value: "stats" },
        { name: "Top Players", value: "top" },
        { name: "Rating Leaderboard", value: "ratings" },
        { name: "Player Statistics", value: "player" },
        { name: "In-form Players", value: "form" },
        { name: "Last Five Match Graphic", value: "graphic" }
    ];
    if (name === "casual") {
        sectionChoices.push({ name: "League / Playoff Form Trends", value: "divisionform" });
    }

    return new SlashCommandBuilder()
        .setName(name)
        .setDescription(description)
        .addStringOption(option =>
            option
                .setName("section")
                .setDescription("Choose the data to view")
                .setRequired(true)
                .addChoices(...sectionChoices)
        )
        .addUserOption(option =>
            option
                .setName("user")
                .setDescription("Discord user for Player Statistics")
        )
        .addStringOption(option =>
            option
                .setName("player")
                .setDescription("Claimed player for Player Statistics")
                .setAutocomplete(true)
        )
        .addIntegerOption(option =>
            option
                .setName("last")
                .setDescription("Recent match window for In-form Players")
                .addChoices(
                    { name: "Last 5 matches", value: 5 },
                    { name: "Last 10 matches", value: 10 }
                )
        );
}

module.exports = {
    data: categoryCommand("competitive", "View friendly match and player data"),
    casualData: categoryCommand("casual", "View league and playoff match data"),

    async autocomplete(interaction) {
        return sections.player.autocomplete(interaction);
    },

    async execute(interaction) {
        const section =
            interaction.options.getString("section");
        const command =
            sections[section];

        if (!command) {
            return interaction.reply(
                "That competitive section is unavailable."
            );
        }

        return command.execute(interaction);
    }
};
