const OpenAI = require("openai");
const { enrichPlayerStats } = require("../Utils/matchEvents");
const { saves } = require("../Utils/apiStats");

const client = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;
const model = process.env.OPENAI_MODEL || "gpt-5.4-nano";
const n = value => Number(value || 0);

function summarizeMatch(match, clubId) {
    const ourId = String(clubId);
    const our = match.clubs?.[ourId];
    const opponent = Object.entries(match.clubs || {}).find(([id]) => id !== ourId)?.[1];
    if (!our || !opponent) return null;
    const players = Object.entries(match.players?.[ourId] || {}).map(([id, raw]) => {
        const p = enrichPlayerStats(raw);
        return { id, name: p.playername || id, position: p.pos, rating: n(p.rating), goals: n(p.goals), assists: n(p.assists), shots: n(p.shots), passesMade: n(p.passesmade), passAttempts: n(p.passattempts), tackles: n(p.tacklesmade), tackleAttempts: n(p.tackleattempts), interceptions: n(p.interceptions), dribbles: n(p.dribbles), saves: saves(p), motm: p.mom === "1" };
    });
    return { date: new Date(n(match.timestamp) * 1000).toISOString(), matchType: match.matchType || "League", score: `${n(our.goals)}-${n(opponent.goals)}`, opponent: opponent.details?.name || "Opponent", players };
}

function aggregate(matches) {
    const stats = { matches: matches.length, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, shots: 0, opponentShots: 0, passesMade: 0, passAttempts: 0, tackles: 0, tackleAttempts: 0, players: new Map(), opponents: new Map() };
    for (const match of matches) {
        const [forGoals, againstGoals] = match.score.split("-").map(Number);
        stats.goalsFor += forGoals; stats.goalsAgainst += againstGoals;
        if (forGoals > againstGoals) stats.wins++; else if (forGoals < againstGoals) stats.losses++; else stats.draws++;
        const opp = stats.opponents.get(match.opponent) || { matches: 0, gf: 0, ga: 0 };
        opp.matches++; opp.gf += forGoals; opp.ga += againstGoals; stats.opponents.set(match.opponent, opp);
        for (const p of match.players) {
            const row = stats.players.get(p.name) || { name: p.name, apps: 0, rating: 0, goals: 0, assists: 0, shots: 0, passesMade: 0, passAttempts: 0, tackles: 0, tackleAttempts: 0, interceptions: 0, dribbles: 0, saves: 0, motm: 0, positions: new Map() };
            row.apps++; row.rating += p.rating; row.goals += p.goals; row.assists += p.assists; row.shots += p.shots; row.passesMade += p.passesMade; row.passAttempts += p.passAttempts; row.tackles += p.tackles; row.tackleAttempts += p.tackleAttempts; row.interceptions += p.interceptions; row.dribbles += p.dribbles; row.saves += p.saves; row.motm += p.motm ? 1 : 0;
            const position = p.position || "Unknown"; row.positions.set(position, (row.positions.get(position) || 0) + 1); stats.players.set(p.name, row);
        }
        stats.shots += match.players.reduce((a, p) => a + p.shots, 0);
    }
    stats.players = [...stats.players.values()].map(p => ({ ...p, avgRating: p.apps ? p.rating / p.apps : 0, passAccuracy: p.passAttempts ? p.passesMade / p.passAttempts * 100 : null, tackleSuccess: p.tackleAttempts ? p.tackles / p.tackleAttempts * 100 : null, goalContributions: p.goals + p.assists })).sort((a, b) => b.avgRating - a.avgRating);
    stats.opponents = [...stats.opponents.entries()].map(([name, value]) => ({ name, ...value }));
    stats.goalDifference = stats.goalsFor - stats.goalsAgainst;
    stats.avgGoalsFor = stats.matches ? stats.goalsFor / stats.matches : 0;
    stats.avgGoalsAgainst = stats.matches ? stats.goalsAgainst / stats.matches : 0;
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

async function analyze(matches, question, context = {}) {
    const summary = aggregate(matches);
    if (!client) return { summary, answer: null, error: "AI is unavailable because OPENAI_API_KEY is not configured." };
    try {
        const response = await client.chat.completions.create({ model, temperature: 0.2, max_tokens: 1000, messages: [{ role: "user", content: promptFor(summary, question, context) }] });
        return { summary, answer: response.choices?.[0]?.message?.content?.trim() || "The analyst returned no answer." };
    } catch (error) {
        console.error("match analyst error:", error.message);
        return { summary, answer: null, error: "The AI analyst could not finish this review right now. The match summary is still available." };
    }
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
