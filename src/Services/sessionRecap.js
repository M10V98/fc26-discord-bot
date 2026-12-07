const sharp = require("sharp");
const path = require("path");
const db = require("../Utils/db");
const { enrichPlayerStats } = require("../Utils/matchEvents");
const { saves } = require("../Utils/apiStats");
const { scoreRow, positionGroup } = require("./clubAwards");
const { normalizeFriendlyScore, isEligibleAwardMatch } = require("../Utils/matchScore");

const W = 1920, H = 1080;
const esc = value => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const n = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};
function text(x, y, value, size = 28, fill = "#f5f8ff", weight = 600, anchor = "start") {
    return `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${esc(value)}</text>`;
}
function panel(x, y, w, h, color = "#29c9ff") {
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="rgba(4,12,25,.89)" stroke="${color}" stroke-opacity=".65" stroke-width="2"/><rect x="${x}" y="${y}" width="${w}" height="6" rx="3" fill="${color}"/>`;
}

const PLAYER_TITLES = {
    MVP: [
        "The Difference Maker", "The Game Changer", "The Main Event", "The Matchwinner", "Star Performer",
        "The Standout", "The Big Influence", "One to Watch", "The Driving Force", "The Catalyst",
        "The Decider", "The Complete Performance", "The Spark", "The Clubhouse Star", "The Headliner"
    ],
    ATT: [
        "The Talisman", "The Finisher", "Goal Machine", "The Sharpshooter", "The Fox in the Box",
        "The Matchwinner", "The Danger Man", "Frontline Force", "The Clinical One", "The Golden Boot",
        "The Poacher", "The Net Breaker", "Backline Wrecker", "The Box Predator", "Forward Catalyst"
    ],
    MDF: [
        "The Engine Room", "The Metronome", "The Playmaker", "The General", "The Ball Winner",
        "Creative Spark", "The Tempo Setter", "Midfield Maestro", "The Link Man", "The Conductor",
        "The Press Breaker", "The Quarterback", "The Navigator", "The Two-Way Engine", "Ball Recovery King"
    ],
    DEF: [
        "The Lock", "The Wall", "The Enforcer", "Defensive Anchor", "The Last Stand",
        "The Shield", "The Ball Winner", "Brick Wall", "Backline Leader", "The Stopper",
        "The Interceptor", "The Sweeper", "Aerial Boss", "The Fortress", "The No-Nonsense One"
    ],
    GK: [
        "The Last Line", "Safe Hands", "The Shotstopper", "The Guardian", "The Wall",
        "Reflex King", "Clean Sheet Keeper", "Goal Denier", "Net Protector", "One-Man Barrier",
        "The Cat", "Commanding Presence", "The Glove", "Penalty Denier", "The Shot Magnet"
    ]
};

function playerTitle(group, player, sessionKey) {
    let choices = PLAYER_TITLES[group] || PLAYER_TITLES.MVP;
    if (group === "ATT" && !player.goals) {
        choices = choices.filter(title => !["The Finisher", "Goal Machine", "The Sharpshooter", "The Fox in the Box", "The Matchwinner", "The Clinical One", "The Golden Boot", "The Poacher", "The Net Breaker", "The Box Predator"].includes(title));
    }
    const key = `${sessionKey}:${group}:${player.id}`;
    let hash = 2166136261;
    for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
    return choices[hash % choices.length];
}

async function buildSessionRecap(guildId, clubId, startSeconds, endSeconds = Math.floor(Date.now() / 1000)) {
    const rows = await db.all(`SELECT match_json FROM match_archive WHERE guild_id = ? AND club_id = ? AND timestamp >= ? AND timestamp <= ? ORDER BY timestamp`, [guildId, String(clubId), startSeconds, endSeconds]);
    const matches = rows.map(row => { try { return normalizeFriendlyScore(JSON.parse(row.match_json), clubId); } catch { return null; } }).filter(Boolean);
    if (!matches.length) return null;
    let wins = 0, draws = 0, losses = 0, gf = 0, ga = 0;
    const players = new Map();
    for (const match of matches) {
        const club = match.clubs?.[String(clubId)];
        const opponent = Object.entries(match.clubs || {}).find(([id]) => id !== String(clubId))?.[1];
        if (!club || !opponent) continue;
        const ourGoals = n(club.goals), oppGoals = n(opponent.goals); gf += ourGoals; ga += oppGoals;
        if (ourGoals > oppGoals) wins++; else if (ourGoals < oppGoals) losses++; else draws++;
        // Keep the result in the session record, but don't let very short
        // matches distort player appearances or the recap Performance Index.
        if (!isEligibleAwardMatch(match, 15)) continue;
        for (const [id, raw] of Object.entries(match.players?.[String(clubId)] || {})) {
            const p = enrichPlayerStats(raw);
            const row = players.get(id) || { id, name: p.playername || id, apps: 0, rating: 0, goals: 0, assists: 0, shots: 0, passes: 0, passAttempts: 0, tackles: 0, tackleAttempts: 0, interceptions: 0, dribbles: 0, blocks: 0, saves: 0, cleanSheets: 0, motm: 0, roles: new Map(), positions: new Map() };
            row.apps++; row.rating += n(p.rating); row.goals += n(p.goals); row.assists += n(p.assists); row.shots += n(p.shots); row.passes += n(p.passesmade); row.passAttempts += n(p.passattempts); row.tackles += n(p.tacklesmade); row.tackleAttempts += n(p.tackleattempts); row.interceptions += n(p.interceptions); row.dribbles += n(p.dribbles); row.blocks += n(p.blocks); row.saves += saves(p); row.cleanSheets += oppGoals === 0 ? 1 : 0; row.motm += p.mom === "1" ? 1 : 0;
            const group = positionGroup(p.pos); row.roles.set(group, (row.roles.get(group) || 0) + 1);
            const position = String(p.pos || "").toUpperCase(); if (position) row.positions.set(position, (row.positions.get(position) || 0) + 1);
            players.set(id, row);
        }
    }
    const squad = [...players.values()].filter(p => p.apps >= 2).map(p => {
        const group = [...p.roles].sort((a, b) => b[1] - a[1])[0]?.[0] || positionGroup("MDF");
        const position = [...p.positions.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
        const scored = scoreRow({ ...p, group, position });
        return { ...scored, group, position, pi: scored.score };
    }).sort((a, b) => b.pi - a.pi);
    const sessionKey = `${guildId}:${clubId}:${startSeconds}`;
    const mvp = squad[0];
    if (mvp) mvp.awardTitle = playerTitle("MVP", mvp, sessionKey);
    const awards = {};
    for (const group of ["ATT", "MDF", "DEF", "GK"]) {
        // Role awards are independent: the overall MVP can also be the best
        // goalkeeper (or best player in another role) without leaving a blank.
        awards[group] = squad.find(p => p.group === group) || null;
        if (awards[group]) awards[group].award = playerTitle(group, awards[group], sessionKey);
    }
    const date = new Date(endSeconds * 1000).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }).toUpperCase();
    const attendance = squad.slice(0, 12);
    const goalkeeperAward = awards.GK;
    if (goalkeeperAward && !attendance.some(player => player.id === goalkeeperAward.id)) {
        attendance[attendance.length - 1] = goalkeeperAward;
        attendance.sort((a, b) => b.pi - a.pi);
    }
    const lines = [];
    const headers = [["APP", 1005], ["PI", 1080], ["RTG", 1160], ["G", 1260], ["A", 1340], ["SHT", 1420], ["PASS", 1520], ["TKL", 1620], ["INT", 1710], ["SAV", 1800]];
    const tableLeft = 545;
    lines.push(panel(60, 246, 460, 370, "#ffcf52"), text(100, 300, "SESSION MVP", 38, "#ffcf52", 900));
    lines.push(text(290, 420, mvp ? mvp.pi.toFixed(1) : "—", 108, "#ffcf52", 900, "middle"), text(290, 470, mvp?.awardTitle || "", 24, "#f3e3b2", 700, "middle"), text(290, 535, mvp ? `${mvp.name.slice(0, 15)}${mvp.name.length > 15 ? "…" : ""}` : "No data", 46, "#ffffff", 900, "middle"));
    if (mvp) lines.push(text(290, 580, `${mvp.group}  ·  ${mvp.apps} APPS  ·  ${mvp.goals} G  ·  ${mvp.assists} A`, 20, "#f3e3b2", 700, "middle"));
    const awardCards = [["ATT", 638], ["MDF", 730], ["DEF", 822], ["GK", 914]];
    for (const [group, y] of awardCards) {
        const p = awards[group]; const color = group === "ATT" ? "#ff5474" : group === "MDF" ? "#25dd91" : "#8792ff";
        const awardColor = group === "GK" ? "#a58bff" : color;
        lines.push(panel(60, y, 460, 82, awardColor), text(90, y + 31, p?.award || group, 22, awardColor, 900), text(90, y + 65, p?.name || "—", 23, "#f6f8ff", 800), text(480, y + 58, p ? p.pi.toFixed(1) : "—", 34, "#ffffff", 900, "end"));
    }
    lines.push(panel(tableLeft, 246, 1315, 768, "#29c9ff"), text(tableLeft + 30, 300, "SQUAD PERFORMANCE", 38, "#f6f8ff", 900));
    const matchesCount = matches.length, total = wins + draws + losses, rate = total ? Math.round(wins / total * 100) : 0;
    lines.push(panel(980, 55, 880, 150, "#29c9ff"), text(1030, 135, String(wins), 68, "#29c9ff", 900), text(1030, 170, "WINS", 20, "#d6dfef", 800), text(1170, 135, String(draws), 68, "#d6dfef", 900), text(1170, 170, "DRAWS", 20, "#d6dfef", 800), text(1310, 135, String(losses), 68, "#ff5474", 900), text(1310, 170, "LOSSES", 20, "#d6dfef", 800), text(1510, 135, `${gf}-${ga}`, 68, "#f6f8ff", 900), text(1510, 170, "GOALS", 20, "#d6dfef", 800), text(1690, 135, `${rate}%`, 68, "#29c9ff", 900), text(1690, 170, "WIN RATE", 20, "#d6dfef", 800));
    const clubName = (matches[0].clubs?.[String(clubId)]?.details?.name || "CLUB").toUpperCase();
    lines.push(text(70, 94, "SESSION RECAP", 28, "#29c9ff", 900), text(70, 180, `${clubName.slice(0, 15)}${clubName.length > 15 ? "…" : ""}`, 74, "#f6f8ff", 900), text(70, 218, `${date}  ·  ${matchesCount} MATCHES`, 26, "#d6dfef", 800));
    headers.forEach(([name, x]) => lines.push(text(x, 345, name, 18, "#becbe0", 900, "middle")));
    const shown = attendance;
    shown.forEach((p, i) => {
        const y = 397 + i * 49;
        lines.push(`<rect x="${tableLeft + 20}" y="${y - 31}" width="1275" height="43" fill="${i % 2 ? "rgba(14,26,44,.76)" : "rgba(3,10,20,.72)"}"/>`);
        lines.push(text(tableLeft + 38, y, String(i + 1).padStart(2, "0"), 19, i < 3 ? "#ffcf52" : "#aebbd0", 800));
        const c = p.group === "ATT" ? "#ff5474" : p.group === "MDF" ? "#25dd91" : "#8792ff";
        lines.push(`<rect x="${tableLeft + 82}" y="${y - 22}" width="55" height="26" rx="5" fill="${c}"/>`, text(tableLeft + 110, y - 3, p.group, 15, "#06101e", 900, "middle"), text(tableLeft + 153, y, p.name.slice(0, 17), 19, "#f6f8ff", 750));
        const row = [p.apps, p.pi.toFixed(1), p.avgRating.toFixed(1), p.goals, p.assists, p.shots, p.passAttempts ? `${Math.round(p.passes / p.passAttempts * 100)}%` : "—", `${p.tackles}/${p.tackleAttempts}`, p.interceptions, p.saves];
        row.forEach((v, j) => lines.push(text(headers[j][1], y, v, 18, j === 1 ? "#ffcf52" : j === 2 ? "#29c9ff" : "#eef3fb", 750, "middle")));
    });
    const brand = String(process.env.BOT_BRAND || "FC VALENZA").toUpperCase();
    lines.push(text(960, 1060, `${brand}  ·  SESSION RECAP`, 25, "#d5e0f1", 800, "middle"));
    const svg = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><style>text{font-family:Arial,'DejaVu Sans',sans-serif;letter-spacing:.4px}</style><rect width="100%" height="100%" fill="rgba(2,8,18,.22)"/>${lines.join("")}</svg>`);
    const template = path.join(__dirname, "../assets/automode-infographic.png");
    return sharp(template).resize(W, H, { fit: "cover" }).modulate({ brightness: 1.1, saturation: 1.05 }).composite([{ input: svg }]).png().toBuffer();
}

module.exports = { buildSessionRecap };
