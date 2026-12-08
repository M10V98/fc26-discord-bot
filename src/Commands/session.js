const { SlashCommandBuilder } = require("discord.js");
const schedule = require("./schedule");
const availability = require("./availability");
const recap = require("./Sessionrecap");
const potn = require("./Potn");

const actions = {
    schedule,
    availability,
    recap,
    potn
};

function proxyFor(interaction, action) {
    const commandName = action === "recap" ? "sessionrecap" : action;
    const sourceOptions = interaction.options;
    const options = new Proxy(sourceOptions, {
        get(target, property) {
            if (property === "getSubcommand") {
                return () => interaction.options.getString("schedule_mode") === "guided" ? "guided" : "session";
            }
            if (property === "getString") {
                return (name, required) => {
                    if (action === "availability" && name === "action") name = "availability_action";
                    if (action === "availability" && name === "session") name = "availability_session";
                    if (action === "availability" && name === "reason") name = "availability_reason";
                    if (action === "potn" && name === "session") name = "potn_session";
                    return target.getString(name, required);
                };
            }
            const value = target[property];
            return typeof value === "function" ? value.bind(target) : value;
        }
    });
    return new Proxy(interaction, {
        get(target, property) {
            if (property === "commandName") return commandName;
            if (property === "options") return options;
            const value = target[property];
            return typeof value === "function" ? value.bind(target) : value;
        }
    });
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("session")
        .setDescription("Plan and review club sessions")
        .addStringOption(option => option.setName("section").setDescription("Choose a session tool").setRequired(true).addChoices(
            { name: "Schedule a Session", value: "schedule" },
            { name: "Availability and Missed Marks", value: "availability" },
            { name: "Session Recap", value: "recap" },
            { name: "Player of the Night", value: "potn" }
        ))
        .addStringOption(option => option.setName("schedule_mode").setDescription("Scheduling flow").addChoices({ name: "Guided", value: "guided" }, { name: "Enter details", value: "manual" }))
        .addStringOption(option => option.setName("date").setDescription("Session date, for example 2026-06-01"))
        .addStringOption(option => option.setName("load_up_time").setDescription("Load-up time, for example 19:45"))
        .addStringOption(option => option.setName("kickoff_time").setDescription("Kick-off time, for example 20:00"))
        .addStringOption(option => option.setName("duration").setDescription("Session length, for example 3 hours"))
        .addStringOption(option => option.setName("league").setDescription("League or competition name"))
        .addStringOption(option => option.setName("title").setDescription("Session title"))
        .addStringOption(option => option.setName("availability_action").setDescription("Availability action").addChoices({ name: "Review missed availability", value: "missed" }, { name: "Clear missed marks", value: "clear" }, { name: "Exempt from automatic kick", value: "exempt" }, { name: "Remove kick exemption", value: "restore" }, { name: "List kick exemptions", value: "exemptions" }))
        .addUserOption(option => option.setName("user").setDescription("Optional player to inspect or clear"))
        .addStringOption(option => option.setName("availability_session").setDescription("Session whose missed marks to inspect or clear").setAutocomplete(true))
        .addStringOption(option => option.setName("availability_reason").setDescription("Optional note for an automatic-kick exemption").setMaxLength(200))
        .addStringOption(option => option.setName("potn_session").setDescription("Saved AutoMode session").addChoices({ name: "Latest AutoMode session", value: "latest" }, { name: "Previous session", value: "previous" }, { name: "3 sessions ago", value: "third" }, { name: "4 sessions ago", value: "fourth" }, { name: "5 sessions ago", value: "fifth" }))
        .addIntegerOption(option => option.setName("hours").setDescription("Time window for recap or POTN").addChoices({ name: "Last 2 hours", value: 2 }, { name: "Last 4 hours", value: 4 }, { name: "Last 8 hours", value: 8 }, { name: "Last 12 hours", value: 12 }, { name: "Last 24 hours", value: 24 }))
        .addAttachmentOption(option => option.setName("image").setDescription("Optional photo for the POTN card")),
    async autocomplete(interaction) {
        if (interaction.options.getString("section") !== "availability") return interaction.respond([]);
        return availability.autocomplete(proxyFor(interaction, "availability"));
    },
    async execute(interaction) {
        const action = interaction.options.getString("section");
        if (!actions[action]) return interaction.reply("That session tool is unavailable.");
        return actions[action].execute(proxyFor(interaction, action));
    },
    async handleGuidedModal(interaction) {
        return schedule.handleGuidedModal(interaction);
    }
};
