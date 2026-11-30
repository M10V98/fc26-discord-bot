const { enrichPlayerStats } = require("../Utils/matchEvents");
const { saves } = require("../Utils/apiStats");
const { coachAnswer } = require("./localCoach");
const { normalizeFriendlyScore } = require("../Utils/matchScore");
const n = value => Number(value || 0);

function summarizeMatch(match, clubId) {
    match = normalizeFriendlyScore(match, clubId);
    const ourId = String(clubId);
    const our = match.clubs?.[ourId];
    const opponent = Object.entries(match.clubs || {}).find(([id]) => id !== ourId)?.[1];
    if (!our || !opponent) return null;
    const players = Object.entries(match.players?.[ourId] || {}).map(([id, raw]) => {
        const p = enrichPlayerStats(raw);
        return { id, name: p.playername || id, position: p.pos, rating: n(p.rating), goals: n(p.goals), assists: n(p.assists), shots: n(p.shots), passesMade: n(p.passesmade), passAttempts: n(p.passattempts), tackles: n(p.tacklesmade), tackleAttempts: n(p.tackleattempts), interceptions: n(p.interceptions), dribbles: n(p.dribbles), possessionWon: n(p.possessionwon || p.possessionswon || p.posswon), saves: saves(p), motm: p.mom === "1" };
    });
    return { date: new Date(n(match.timestamp) * 1000).toISOString(), matchType: match.matchType || "League", score: `${n(our.goals)}-${n(opponent.goals)}`, opponent: opponent.details?.name || "Opponent", players };
}

function aggregate(matches) {
    const stats = { matches: matches.length, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, shots: 0, passesMade: 0, passAttempts: 0, tackles: 0, tackleAttempts: 0, interceptions: 0, dribbles: 0, possessionWon: 0, saves: 0, results: [], players: new Map(), opponents: new Map() };
    for (const match of matches) {
        const [forGoals, againstGoals] = match.score.split("-").map(Number);
        stats.goalsFor += forGoals; stats.goalsAgainst += againstGoals;
        if (forGoals > againstGoals) stats.wins++; else if (forGoals < againstGoals) stats.losses++; else stats.draws++;
        stats.results.push({ date: match.date, opponent: match.opponent, goalsFor: forGoals, goalsAgainst: againstGoals, result: forGoals > againstGoals ? "W" : forGoals < againstGoals ? "L" : "D" });
        const opp = stats.opponents.get(match.opponent) || { matches: 0, gf: 0, ga: 0 };
        opp.matches++; opp.gf += forGoals; opp.ga += againstGoals; stats.opponents.set(match.opponent, opp);
        for (const p of match.players) {
            const row = stats.players.get(p.name) || { name: p.name, apps: 0, rating: 0, goals: 0, assists: 0, shots: 0, passesMade: 0, passAttempts: 0, tackles: 0, tackleAttempts: 0, interceptions: 0, dribbles: 0, saves: 0, motm: 0, positions: new Map() };
            row.apps++; row.rating += p.rating; row.goals += p.goals; row.assists += p.assists; row.shots += p.shots; row.passesMade += p.passesMade; row.passAttempts += p.passAttempts; row.tackles += p.tackles; row.tackleAttempts += p.tackleAttempts; row.interceptions += p.interceptions; row.dribbles += p.dribbles; row.saves += p.saves; row.motm += p.motm ? 1 : 0;
            stats.shots += p.shots; stats.passesMade += p.passesMade; stats.passAttempts += p.passAttempts; stats.tackles += p.tackles; stats.tackleAttempts += p.tackleAttempts; stats.interceptions += p.interceptions; stats.dribbles += p.dribbles; stats.possessionWon += p.possessionWon; stats.saves += p.saves;
            const position = p.position || "Unknown"; row.positions.set(position, (row.positions.get(position) || 0) + 1); stats.players.set(p.name, row);
        }
    }
    stats.players = [...stats.players.values()].map(p => ({ ...p, avgRating: p.apps ? p.rating / p.apps : 0, passAccuracy: p.passAttempts ? p.passesMade / p.passAttempts * 100 : null, tackleSuccess: p.tackleAttempts ? p.tackles / p.tackleAttempts * 100 : null, goalContributions: p.goals + p.assists })).sort((a, b) => b.avgRating - a.avgRating);
    stats.opponents = [...stats.opponents.entries()].map(([name, value]) => ({ name, ...value }));
    stats.goalDifference = stats.goalsFor - stats.goalsAgainst;
    stats.avgGoalsFor = stats.matches ? stats.goalsFor / stats.matches : 0;
    stats.avgGoalsAgainst = stats.matches ? stats.goalsAgainst / stats.matches : 0;
    stats.goalDifference = stats.goalsFor - stats.goalsAgainst;
    stats.avgShots = stats.matches ? stats.shots / stats.matches : 0;
    stats.passAccuracy = stats.passAttempts ? stats.passesMade / stats.passAttempts * 100 : null;
    stats.tackleSuccess = stats.tackleAttempts ? stats.tackles / stats.tackleAttempts * 100 : null;
    stats.cleanSheets = stats.results.filter(match => match.goalsAgainst === 0).length;
    stats.oneGoalLosses = stats.results.filter(match => match.result === "L" && match.goalsAgainst - match.goalsFor === 1).length;
    stats.points = stats.wins * 3 + stats.draws;
    return stats;
}

function comparePlayers(summary, first, second) {
    const locate = name => summary.players.find(p => p.name.toLowerCase() === name.toLowerCase() || p.name.toLowerCase().includes(name.toLowerCase()));
    const a = locate(first), b = locate(second);
    return { playerA: a || { requested: first, available: false }, playerB: b || { requested: second, available: false }, note: "Comparison is limited to players present in these archived matches." };
}

function promptFor(summary, question, context = {}) {
    return `You are an experienced, constructive football coach and analyst. Answer in coherent footballing language that players and managers can use. Begin with a direct answer, then explain the evidence, the tactical interpretation, and 2-4 practical actions. Use concepts such as build-up, progression, width, depth, support angles, third-player combinations, rest defence, compactness, pressing triggers, transition moments, and chance quality only when they fit the evidence. For general coaching questions, draw on sound principles: realistic game-related practices, decision-rich activities, purposeful transitions, clear objectives, positive and specific feedback, and guided questions that help players recognise solutions. Be positive but candid; critique the team behaviour, not a player's character. Distinguish measured facts from hypotheses. Stats describe outcomes and actions, not video: never claim to know formation, spacing, pressing shape, passing direction, chance quality, or causes that are not represented in the supplied data. Consider opponent, scoreline, sample size, role, and opportunity. Do not overinterpret one match or raw totals; use per-match rates and efficiency where supplied. Say plainly when the evidence cannot answer the question and suggest what would help. Avoid generic advice.\nQuestion: ${question}\nEvidence: ${JSON.stringify({ summary, context })}`;
}

function localCoachAnswer(summary, question) {
    if (!summary.matches) {
        return "I can give you a stats based match review once the club has synced match data. For a general tactical question, the AI service needs its OpenAI credits restored.";
    }
    const leaders = summary.players.filter(player => player.apps > 0);
    const bestRated = leaders[0];
    const mostProductive = leaders.slice().sort((a, b) => b.goalContributions - a.goalContributions)[0];
    const bestPasser = leaders.filter(player => player.passAccuracy !== null && player.passAttempts >= 10).sort((a, b) => b.passAccuracy - a.passAccuracy)[0];
    const form = `${summary.wins} wins, ${summary.draws} draws and ${summary.losses} losses from ${summary.matches} matches`;
    const paragraphs = [`**Coach's read:** ${form}, with ${summary.goalsFor} goals scored and ${summary.goalsAgainst} conceded (${summary.avgGoalsFor.toFixed(1)} for and ${summary.avgGoalsAgainst.toFixed(1)} against per match).`];
    if (bestRated) paragraphs.push(`**Reliable performance:** ${bestRated.name} leads the sample at ${bestRated.avgRating.toFixed(1)} average rating over ${bestRated.apps} appearances${bestRated.goalContributions ? `, with ${bestRated.goalContributions} goal contributions` : ""}.`);
    if (mostProductive && mostProductive.name !== bestRated?.name && mostProductive.goalContributions > 0) paragraphs.push(`**Attacking output:** ${mostProductive.name} has ${mostProductive.goals} goals and ${mostProductive.assists} assists. Build the next review around how the team creates their opportunities; the stats alone do not show the movement or chance quality.`);
    if (bestPasser) paragraphs.push(`**On the ball:** ${bestPasser.name} completed ${bestPasser.passesMade}/${bestPasser.passAttempts} passes (${Math.round(bestPasser.passAccuracy)}%). Use this as a starting point to review support angles and forward options, rather than treating completion rate alone as proof of effective progression.`);
    const actions = [];
    if (summary.avgGoalsAgainst > summary.avgGoalsFor) actions.push("Review the five seconds after losing possession: identify who presses the ball and who protects the space behind that pressure.");
    else if (summary.avgGoalsFor > summary.avgGoalsAgainst) actions.push("Keep the attacking patterns that are producing goals, and check whether the team can repeat them against a set defence.");
    if (summary.losses > summary.wins) actions.push("In the next session, rehearse compact recovery runs and clear cover responsibilities before adding more pressing intensity.");
    else actions.push("Reinforce the strongest repeatable behaviours with a small sided game that rewards quick support and good decisions after turnovers.");
    paragraphs.push(`**Next session:** ${actions.slice(0, 2).join(" ")} These are data led prompts, not video confirmed causes.`);
    if (/credit|billing|api key/i.test(question || "")) paragraphs.push("**Service note:** the AI coach could not reach its language model because the OpenAI account has no available credits. This is a limited local stats review.");
    return paragraphs.join("\n\n");
}

async function analyze(matches, question, context = {}) {
    const summary = aggregate(matches);
    return { summary, ...coachAnswer(summary, question, context) };
}

async function loadArchivedMatches(guildId, clubId, limit = 10) {
    const rows = await require("../Utils/db").all(
        `SELECT match_json FROM match_archive WHERE guild_id = ? AND club_id = ? ORDER BY timestamp DESC LIMIT ?`,
        [guildId, String(clubId), Math.max(1, Math.min(50, Number(limit) || 10))]
    );
    return rows.map(row => {
        try { return summarizeMatch(JSON.parse(row.match_json), clubId); } catch { return null; }
    }).filter(Boolean);
}

module.exports = { summarizeMatch, aggregate, comparePlayers, analyze, loadArchivedMatches };
