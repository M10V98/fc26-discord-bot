const eaApi = require("./eaApi");
const {
    getStatsStartedAt,
    isAfterStart,
    refreshAndGetCompetitiveMatches
} = require("./compStats");

function isCasualInteraction(interaction) {
    return interaction?.commandName === "casual";
}

async function getCompetitionMatches(interaction, guildId, clubId, options = {}) {
    if (!isCasualInteraction(interaction)) {
        return refreshAndGetCompetitiveMatches(guildId, clubId, options);
    }

    const maxResultCount = Number(options.maxResultCount || 100);
    const statsStartedAt = await getStatsStartedAt(guildId, clubId);
    const [league, playoff] = await Promise.all([
        eaApi.getMatches(clubId, "leagueMatch", {
            forceRefresh: Boolean(options.forceRefresh),
            maxResultCount
        }).catch(() => []),
        eaApi.getMatches(clubId, "playoffMatch", {
            forceRefresh: Boolean(options.forceRefresh),
            maxResultCount
        }).catch(() => [])
    ]);

    const byId = new Map();
    for (const match of [...(league || []), ...(playoff || [])]) {
        if (!match?.matchId || !isAfterStart(match, statsStartedAt)) continue;
        byId.set(String(match.matchId), match);
    }

    const matches = [...byId.values()]
        .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
    return options.limit ? matches.slice(0, Number(options.limit)) : matches;
}

function dataLabel(interaction) {
    return isCasualInteraction(interaction)
        ? "league and playoff"
        : "friendly";
}

module.exports = {
    dataLabel,
    getCompetitionMatches,
    isCasualInteraction
};
