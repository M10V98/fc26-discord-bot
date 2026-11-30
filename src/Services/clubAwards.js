const db = require("../Utils/db");
const { enrichPlayerStats } = require("../Utils/matchEvents");
const { saves } = require("../Utils/apiStats");
const { normalizeFriendlyScore } = require("../Utils/matchScore");

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
const MIN_APPS = 3;

function n(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
}
function mondayStart(value = Date.now()) {
    const date = new Date(value);
    date.setUTCHours(7, 0, 0, 0);
    date.setUTCDate(date.getUTCDate() - date.getUTCDay());
    if (date.getTime() > value) date.setUTCDate(date.getUTCDate() - 7);
    return date.getTime();
}
function previousWeekStart(value = Date.now()) {
    return mondayStart(value) - WEEK;
}
function positionGroup(value) {
    const pos = String(value || "").toUpperCase();
    if (/GK|KEEP/.test(pos)) return "GK";
    if (/CB|LB|RB|LWB|RWB|DEF/.test(pos)) return "DEF";
    if (/CDM|CM|CAM|LM|RM|MID|MDF/.test(pos)) return "MDF";
    if (/ST|CF|LW|RW|ATT|FOR/.test(pos)) return "ATT";
    return "MDF";
}
function scoreRow(row) {
    const apps = Math.max(0, n(row.apps));
    const perAppearance = key => apps ? n(row[key]) / apps : 0;
    const avg = perAppearance("rating");
    const avgG = perAppearance("goals");
    const avgA = perAppearance("assists");
    const avgS = perAppearance("saves");
    const avgT = perAppearance("tackles");
    const avgI = perAppearance("interceptions");
    const avgD = perAppearance("dribbles");
    const passAttempts = n(row.passAttempts);
    const passPct = passAttempts > 0 ? Math.max(0, Math.min(1, n(row.passes) / passAttempts)) : 0;
    const contribution = avgG * 1.7 + avgA * 1.45;
    let roleScore;
    if (row.group === "GK") roleScore = avgS * 1.3 + avg * 2 + perAppearance("cleanSheets") * 4;
    else if (row.group === "DEF") roleScore = avgT * 0.45 + avgI * 0.5 + perAppearance("cleanSheets") * 3 + avg * 2;
    else if (row.group === "ATT") roleScore = contribution * 1.6 + avgD * 0.12 + avg * 1.6;
    else roleScore = contribution * 1.15 + avgT * 0.22 + avgI * 0.2 + avgD * 0.08 + avg * 1.8;
    const rawScore = 55 + roleScore * 1.6 + passPct * 2;
    const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, rawScore)) : 0;
    return { ...row, avgRating: avg, score };
}

async function getWeeklyAwards(guildId, clubId, options = {}) {
    const start = options.start ?? mondayStart();
    const end = options.end ?? start + WEEK;
    const archived = await db.all(
        `SELECT match_json FROM match_archive WHERE guild_id = ? AND club_id = ? AND timestamp >= ? AND timestamp < ? ORDER BY timestamp DESC`,
        [guildId, String(clubId), Math.floor(start / 1000), Math.floor(end / 1000)]
    );
    const players = new Map();
    for (const stored of archived) {
        let match;
        try { match = normalizeFriendlyScore(JSON.parse(stored.match_json), clubId); } catch { continue; }
        const our = match.clubs?.[String(clubId)];
        if (!our) continue;
        const opponent = Object.entries(match.clubs || {}).find(([id]) => id !== String(clubId))?.[1];
        const goalsFor = n(our.goals), goalsAgainst = n(opponent?.goals);
        const won = goalsFor > goalsAgainst;
        for (const [id, raw] of Object.entries(match.players?.[String(clubId)] || {})) {
            const p = enrichPlayerStats(raw);
            const key = String(id);
            const row = players.get(key) || {
                id: key, name: p.playername || key, apps: 0, rating: 0,
                goals: 0, assists: 0, shots: 0, saves: 0, passes: 0,
                passAttempts: 0, tackles: 0, interceptions: 0, dribbles: 0,
                cleanSheets: 0, wins: 0, motm: 0, groups: new Map()
            };
            row.apps++;
            row.rating += n(p.rating);
            row.goals += n(p.goals);
            row.assists += n(p.assists);
            row.shots += n(p.shots);
            row.saves += saves(p);
            row.passes += n(p.passesmade);
            row.passAttempts += n(p.passattempts);
            row.tackles += n(p.tacklesmade);
            row.interceptions += n(p.interceptions);
            row.dribbles += n(p.dribbles);
            row.cleanSheets += goalsAgainst === 0 ? 1 : 0;
            row.wins += won ? 1 : 0;
            row.motm += p.mom === "1" ? 1 : 0;
            const group = positionGroup(p.pos);
            row.groups.set(group, (row.groups.get(group) || 0) + 1);
            players.set(key, row);
        }
    }
    const qualified = [...players.values()]
        .filter(row => row.apps >= MIN_APPS)
        .map(row => {
            const group = [...row.groups.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "MDF";
            return { ...scoreRow({ ...row, group }), group };
        })
        .sort((a, b) => b.score - a.score || b.apps - a.apps || b.avgRating - a.avgRating);
    const pick = rows => rows.filter(row => !picked.has(row.id)).sort((a, b) => b.score - a.score)[0] || null;
    const picked = new Set();
    const mvp = qualified[0] || null;
    if (mvp) picked.add(mvp.id);
    const categories = {};
    for (const group of ["ATT", "MDF", "DEF", "GK"]) {
        const winner = pick(qualified.filter(row => row.group === group));
        if (winner) picked.add(winner.id);
        categories[group] = {
            winner,
            runnerUp: qualified.filter(row => row.group === group && row.id !== winner?.id).sort((a, b) => b.score - a.score)[0] || null
        };
    }
    const team = [];
    const selectedForTeam = new Set();
    const targets = { GK: 1, DEF: 4, MDF: 3, ATT: 3 };
    for (const [group, count] of Object.entries(targets)) {
        const selected = qualified.filter(row => row.group === group).slice(0, count);
        team.push(...selected);
        selected.forEach(row => selectedForTeam.add(row.id));
    }
    const substitutes = qualified.filter(row => !selectedForTeam.has(row.id)).slice(0, 7);
    return { start, end, totalMatches: archived.length, eligibleCount: qualified.length, mvp, categories, team, substitutes, qualified };
}

module.exports = { getWeeklyAwards, mondayStart, previousWeekStart, positionGroup, scoreRow };
