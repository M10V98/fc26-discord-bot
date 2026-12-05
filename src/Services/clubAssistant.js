const OpenAI = require("openai");
const db = require("../Utils/db");
const { answerClubMatchQuestion } = require("./clubMatchQuestions");
const { answerLearnedKnowledge } = require("./learnedKnowledge");
const clubRecords = require("./clubWebsiteRecords");

const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
const client = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;
const conversations = new Map();
const HISTORY_LIMIT = 10;
const HISTORY_TTL = 60 * 60 * 1000;
const TEAM_SLUG = process.env.VPG_TEAM_SLUG || "FC-Valenca";

function trimHistory(key) {
    const state = conversations.get(key);
    if (!state || Date.now() - state.updatedAt > HISTORY_TTL) return [];
    return state.messages.slice(-HISTORY_LIMIT);
}

function isClubQuestion(question, names = []) {
    const text = String(question || "").toLowerCase();
    const clubTopic = /\b(we|us|our|club|squad|player|players|team|match|matches|fixture|fixtures|result|results|stats|statistics|form|award|awards|staff|manager|founder|availability|session|friendly|league|playoff|performance|goals?|assists?|rating|ratings|build|archetype|who is|who's|how did|how are|what did|when do we play)\b/i.test(text);
    return clubTopic || names.some(name => name && text.includes(name.toLowerCase()));
}

async function clubContext(guildId) {
    const club = await db.get(
        "SELECT club_id, club_name FROM guild_clubs WHERE guild_id = ? AND is_default = 1",
        [guildId]
    );
    const [players, archived] = await Promise.all([
        db.all("SELECT player_name, position, archetype, matches, goals, assists, shots, saves, passes, pass_attempts, tackles, tackle_attempts, interceptions, dribbles, clean_sheets, motm, total_rating FROM players WHERE guild_id = ? ORDER BY matches DESC LIMIT 40", [guildId]),
        club?.club_id
            ? db.all("SELECT match_json, timestamp FROM match_archive WHERE guild_id = ? AND club_id = ? ORDER BY timestamp DESC LIMIT 8", [guildId, club.club_id])
            : Promise.resolve([])
    ]);
    const matchLines = [];
    for (const row of archived) {
        try {
            const match = JSON.parse(row.match_json);
            const our = match.clubs?.[String(club.club_id)];
            const opponentEntry = Object.entries(match.clubs || {}).find(([id]) => id !== String(club.club_id));
            const opponent = opponentEntry?.[1];
            if (our && opponent) {
                const goals = Object.values(match.players?.[String(club.club_id)] || {});
                const scorers = goals.filter(p => Number(p.goals || 0) > 0).map(p => `${p.playername || "Unknown"} (${p.goals}G)`).slice(0, 5);
                matchLines.push(`${new Date(Number(match.timestamp || row.timestamp)).toISOString().slice(0, 10)}: ${our.name || club.club_name} ${Number(our.goals || 0)}-${Number(opponent.goals || 0)} ${opponent.name || "opposition"}; scorers: ${scorers.join(", ") || "not recorded"}`);
            }
        } catch { /* skip malformed archive rows */ }
    }

    let fixtures = [];
    try {
        const url = new URL(`https://api.virtualprogaming.com/public/teams/${encodeURIComponent(TEAM_SLUG)}/matches/`);
        url.searchParams.set("match_status", "scheduled");
        url.searchParams.set("limit", "30");
        url.searchParams.set("offset", "0");
        const response = await fetch(url, { signal: AbortSignal.timeout(7000) });
        if (response.ok) {
            const payload = await response.json();
            fixtures = (payload.data || payload.results || []).filter(m => Date.parse(m.datetime) >= Date.now()).slice(0, 8).map(m => `${m.datetime}: ${String(m.home_name).trim()} vs ${String(m.away_name).trim()} (${m.league_name || "VPG"})`);
        }
    } catch { /* fixtures can be absent when VPG is unreachable */ }

    return {
        club: club ? { name: club.club_name || "FC Valenza", id: club.club_id } : null,
        players,
        matches: matchLines,
        fixtures,
        staff: clubRecords.staff,
        websiteAwards: { teamOfTheWeek: clubRecords.teamOfTheWeek, matchMvpCards: clubRecords.matchMvpCards, snapshotDate: clubRecords.snapshotDate }
    };
}

async function answerClubQuestion(guildId, userId, question) {
    const context = await clubContext(guildId);
    const knownNames = context.players.map(p => p.player_name);
    if (!isClubQuestion(question, knownNames)) {
        return "I’m set up for FC Valenza questions: players, matches, stats, fixtures, awards, staff and club history. Ask me something about the club and I’ll help.";
    }

    // Prefer exact, sourced answers for match questions before asking the model to interpret context.
    const directMatchAnswer = await answerClubMatchQuestion(guildId, question);
    if (directMatchAnswer) return directMatchAnswer;
    const learnedAnswer = await answerLearnedKnowledge(guildId, question);
    if (learnedAnswer) return learnedAnswer;
    if (!client) {
        return "I can only give a reliable answer from the club records I can read right now. The conversational club analysis model isn’t configured on this bot yet.";
    }

    const key = `${guildId}:${userId}`;
    const history = trimHistory(key);
    const response = await client.chat.completions.create({
        model,
        temperature: 0.25,
        max_tokens: 700,
        messages: [
            {
                role: "system",
                content: "You are FC Valenza's helpful club assistant. Answer naturally and intelligently, using football terminology where useful. Only answer about this club, its people, matches, stats, fixtures, awards, staff and history. Use only the supplied records. Never invent figures, events, staff, awards, or player identities. If evidence is incomplete, say what is missing and give a cautious, clearly labeled inference only when useful. For tactical interpretation, distinguish what the stats prove from what they suggest. Be concise but substantive."
            },
            { role: "system", content: `Current FC Valenza records (JSON):\n${JSON.stringify(context).slice(0, 26000)}` },
            ...history,
            { role: "user", content: question }
        ]
    });
    const text = response.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error("Club assistant returned an empty answer");
    conversations.set(key, {
        updatedAt: Date.now(),
        messages: [...history, { role: "user", content: question }, { role: "assistant", content: text }].slice(-HISTORY_LIMIT)
    });
    return text.slice(0, 1900);
}

module.exports = { answerClubQuestion, isClubQuestion };
