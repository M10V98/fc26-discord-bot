const { SlashCommandBuilder } = require("discord.js");
const adminclaim = require("./adminclaim");
const settings = require("./settings");
const syncstats = require("./syncstats");
const resetstats = require("./resetstats");
const eventcodes = require("./eventcodes");
const { KEYS } = require("../Services/settingsService");

const handlers = { adminclaim, syncstats, resetstats, eventcodes };

function proxyFor(interaction, action) {
    const targetOptions = interaction.options;
    const options = new Proxy(targetOptions, {
        get(target, property) {
            if (property === "getSubcommand") return () => action === "settings-set" ? "set" : "view";
            const value = target[property];
            return typeof value === "function" ? value.bind(target) : value;
        }
    });
    return new Proxy(interaction, {
        get(target, property) {
            if (property === "commandName") return action.startsWith("settings-") ? "settings" : action;
            if (property === "options") return options;
            const value = target[property];
            return typeof value === "function" ? value.bind(target) : value;
        }
    });
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("admin")
        .setDescription("Manager-only setup and maintenance")
        .addStringOption(option => option.setName("section").setDescription("Choose an admin tool").setRequired(true).addChoices(
            { name: "View Settings", value: "settings-view" },
            { name: "Update Settings", value: "settings-set" },
            { name: "Link a Player for a Member", value: "adminclaim" },
            { name: "Sync Match Stats", value: "syncstats" },
            { name: "Reset Tracked Stats", value: "resetstats" },
            { name: "Match Data Diagnostics", value: "eventcodes" }
        ))
        .addUserOption(option => option.setName("user").setDescription("Member to link a player for"))
        .addIntegerOption(option => option.setName("page").setDescription("Roster page").addChoices({ name: "Players 1–25", value: 1 }, { name: "Players 26–50", value: 2 }))
        .addIntegerOption(option => option.setName("matches").setDescription("Number of matches to process or inspect").setMinValue(1).setMaxValue(100))
        .addBooleanOption(option => option.setName("force").setDescription("Reprocess already synced matches"))
        .addStringOption(option => option.setName("setting").setDescription("Setting to update").addChoices(
            { name: "Default in-form window", value: KEYS.inFormWindow },
            { name: "Default competitive window", value: KEYS.compInFormWindow },
            { name: "Schedule reminder timing", value: KEYS.schedulePreTagMinutes }
        ))
        .addIntegerOption(option => option.setName("value").setDescription("New setting value").addChoices(
            { name: "5 matches", value: 5 }, { name: "10 matches", value: 10 },
            { name: "30 minutes", value: 30 }, { name: "45 minutes", value: 45 }
        ))
        .addStringOption(option => option.setName("mode").setDescription("Match data source").addChoices({ name: "League and playoff", value: "divisions" }, { name: "Friendly", value: "comp" }))
        .addStringOption(option => option.setName("player").setDescription("Optional player name filter")),
    async execute(interaction) {
        const action = interaction.options.getString("section");
        const command = action.startsWith("settings-") ? settings : handlers[action];
        if (!command) return interaction.reply("That admin tool is unavailable.");
        return command.execute(proxyFor(interaction, action));
    }
};
