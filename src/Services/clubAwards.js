const db = require("../Utils/db");
const { enrichPlayerStats } = require("../Utils/matchEvents");
const { saves } = require("../Utils/apiStats");
const { normalizeFriendlyScore, isFriendly, isEligibleAwardMatch } = require("../Utils/matchScore");
const { rolePositions } = require("./recommendedLineup");

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
const MIN_AWARD_APPS = 3;
const MIN_TEAM_APPS = 5;
const MIN_TEAM_SESSIONS = 2;
const STARTING_XI_CHANNEL_ID = "1569421943281553487";
const POSITION_ALIASES = {
    GK: ["gk", "goalkeeper", "keeper"], LB: ["lb", "left back", "lwb", "left wing back"],
    CB: ["cb", "lcb", "rcb", "centre back", "center back"], RB: ["rb", "right back", "rwb", "right wing back"],
    CDM: ["cdm", "dm", "defensive midfielder", "holding midfielder"], CM: ["cm", "central midfielder", "centre mid", "center mid"],
    CAM: ["cam", "attacking midfielder", "attacking mid"], LAM: ["lam", "left attacking midfielder"],
    RAM: ["ram", "right attacking midfielder"], LW: ["lw", "left wing", "left winger"],
    RW: ["rw", "right wing", "right winger"], ST: ["st", "striker", "cf", "centre forward", "center forward"]
};
const FORMATION_4231 = ["GK", "LB", "CB", "CB", "RB", "CDM", "CDM", "LW", "CAM", "RW", "ST"];

function n(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
}
function londonParts(value) {
    return Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit",
        weekday: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    }).formatToParts(new Date(value)).map(part => [part.type, part.value]));
}
function londonOffset(value) {
    const parts = londonParts(value);
    return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second)) - value;
}
function londonDateAtSeven(year, month, day) {
    const target = Date.UTC(year, month - 1, day, 7, 0, 0, 0);
    return target - londonOffset(target);
}
function londonSundayStart(value = Date.now(), weekOffset = 0) {
    const parts = londonParts(value);
    const days = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[parts.weekday] ?? 0;
    const date = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) - days + weekOffset * 7));
    let start = londonDateAtSeven(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    if (weekOffset === 0 && start > value) {
        date.setUTCDate(date.getUTCDate() - 7);
        start = londonDateAtSeven(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    }
    return start;
}
function mondayStart(value = Date.now()) {
    return londonSundayStart(value);
}
function previousWeekStart(value = Date.now()) {
    return londonSundayStart(value, -1);
}
function nextWeekStart(value) {
    const parts = londonParts(value);
    const date = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + 7));
    return londonDateAtSeven(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}
function positionGroup(value) {
    const pos = String(value || "").toUpperCase();
    if (/GK|KEEP/.test(pos)) return "GK";
    if (/CB|LB|RB|LWB|RWB|DEF/.test(pos)) return "DEF";
    if (/CDM|CM|CAM|LM|RM|MID|MDF/.test(pos)) return "MDF";
    if (/ST|CF|LW|RW|LAM|RAM|ATT|FOR/.test(pos)) return "ATT";
    return "MDF";
}
function scoreRow(row) {
    const apps = Math.max(0, n(row.apps));
    const perAppearance = key => apps ? n(row[key]) / apps : 0;
    const ratingApps = Math.max(0, n(row.ratingApps));
    const avg = ratingApps ? n(row.rating) / ratingApps : perAppearance("rating");
    const avgG = perAppearance("goals");
    const avgA = perAppearance("assists");
    const avgS = perAppearance("saves");
    const avgT = perAppearance("tackles");
    const avgI = perAppearance("interceptions");
    const avgD = perAppearance("dribbles");
    const passAttempts = n(row.passAttempts);
    const passPct = passAttempts > 0 ? Math.max(0, Math.min(1, n(row.passes) / passAttempts)) : 0;
    const tackleAttempts = n(row.tackleAttempts);
    const tacklePct = tackleAttempts > 0 ? Math.max(0, Math.min(1, n(row.tackles) / tackleAttempts)) : 0;
    const position = String(row.position || [...(row.positions || new Map()).entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "").toUpperCase();
    const isKeeper = row.group === "GK" || /GK|KEEP/.test(position);
    const isCentreBack = /CB|CENTRE.?BACK|CENTER.?BACK/.test(position);
    const isFullback = /LB|RB|LWB|RWB|FULL.?BACK/.test(position);
    const isHoldingMid = /CDM|DEFENSIVE.?MID/.test(position);
    const isCentralMid = /(^|\b)CM(\b|$)|CENTRAL.?MID/.test(position);
    const isAttackingMid = /CAM|ATTACKING.?MID/.test(position);
    const isWide = /LM|RM|LW|RW|LAM|RAM|WINGER|WIDE/.test(position);
    const isForward = /ST|CF|STRIKER|FORWARD/.test(position);
    const ratingStdDev = ratingApps > 1
        ? Math.sqrt(Math.max(0, n(row.ratingSquares) / ratingApps - avg * avg))
        : null;
    // Use EA's in-game match rating to capture creative involvement the API
    // omits (notably second-assist build-up for CAMs and wide players).
    const consistencyConfidence = ratingApps > 1 ? Math.min(1, Math.sqrt(ratingApps / 5)) : 0;
    const consistencyModifier = ratingStdDev === null
        ? 0
        : Math.max(-2.5, Math.min(2.5, (1.25 - ratingStdDev) * 2)) * consistencyConfidence;
    const goalWeight = isKeeper ? 0.35 : isCentreBack ? 0.85 : isFullback ? 1.05 : isHoldingMid ? 1.2 : isCentralMid ? 1.4 : isAttackingMid ? 1.6 : isWide ? 1.75 : isForward ? 1.9 : 1.35;
    // A small assist-only uplift (roughly 7–9%) rewards direct creation while
    // keeping in-game rating, goals, and defensive work as the main PI drivers.
    const assistWeight = isKeeper ? 0.7 : isCentreBack ? 1.2 : isFullback ? 1.4 : isHoldingMid ? 1.6 : isCentralMid ? 1.8 : isAttackingMid ? 1.95 : isWide ? 1.9 : isForward ? 1.75 : 1.55;
    const contribution = avgG * goalWeight + avgA * assistWeight;
    const passWeight = isKeeper ? 0.9 : isCentreBack ? 2.2 : isFullback ? 2.25 : isHoldingMid ? 2.6 : isCentralMid ? 2.5 : isAttackingMid ? 2.7 : isWide ? 2.2 : isForward ? 1.5 : 2;
    const tackleWeight = isKeeper ? 0.2 : isCentreBack ? 1.8 : isFullback ? 1.6 : isHoldingMid ? 1.6 : isCentralMid ? 1.25 : isAttackingMid ? 0.75 : isWide ? 0.55 : isForward ? 0.3 : 1;
    const passingScore = passPct * Math.min(1, passAttempts / 10) * passWeight;
    const tackleScore = tacklePct * Math.min(1, tackleAttempts / 3) * tackleWeight;
    let roleScore;
    if (row.group === "GK") roleScore = avgS * 1.3 + avg * 2 + perAppearance("cleanSheets") * 4 + contribution * 0.25;
    else if (row.group === "DEF") roleScore = avgT * 0.45 + avgI * 0.5 + perAppearance("cleanSheets") * 3 + avg * 2 + contribution * 0.5;
    else if (isAttackingMid || (row.group === "ATT" && isWide)) roleScore = contribution * 1.45 + avgD * 0.16 + avgT * 0.12 + avgI * 0.12 + avg * 2.15;
    else if (row.group === "ATT") roleScore = contribution * 1.65 + avgD * 0.12 + avg * 1.6;
    else roleScore = contribution * 1.2 + avgT * 0.22 + avgI * 0.2 + avgD * 0.08 + avg * 1.8;
    const rawScore = 55 + roleScore * 1.6 + passingScore + tackleScore + consistencyModifier;
    const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, rawScore)) : 0;
    return { ...row, avgRating: avg, ratingStdDev, consistencyModifier, score };
}

function awardRecord(guildId, clubId, awards, type, player, slot = "") {
    if (!player) return null;
    const valueKey = { top_goalscorer: "goals", top_assister: "assists", top_passer: "passes", top_tackler: "tackles" }[type];
    return {
        guildId: String(guildId), clubId: String(clubId), start: awards.start, end: awards.end,
        type, slot, playerId: String(player.id), playerName: String(player.name),
        discordId: player.discordId || null, value: Number(valueKey ? player[valueKey] : player.score || 0),
        stats: {
            performanceIndex: player.score,
            apps: player.apps, sessionApps: player.sessionApps || 0, sessions: player.sessions?.size || 0,
            rating: player.avgRating, ratingStdDev: player.ratingStdDev,
            goals: player.goals, assists: player.assists, passes: player.passes, tackles: player.tackles,
            interceptions: player.interceptions, saves: player.saves, cleanSheets: player.cleanSheets,
            position: player.position, slot: player.slot
        }
    };
}

function normalizeName(value) { return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
function exactPosition(value) {
    const text = String(value || "").toUpperCase().replace(/[^A-Z]/g, "");
    if (/^(GK|KEEPER|GOALKEEPER)$/.test(text)) return "GK";
    if (/^(LB|LWB)$/.test(text)) return "LB";
    if (/^(RB|RWB)$/.test(text)) return "RB";
    if (/^(CB|LCB|RCB)$/.test(text)) return "CB";
    if (/^(CDM|DM)$/.test(text)) return "CDM";
    if (/^(CM|LCM|RCM)$/.test(text)) return "CM";
    if (/^(CAM|AM)$/.test(text)) return "CAM";
    if (text === "LAM") return "LAM";
    if (text === "RAM") return "RAM";
    if (text === "LW") return "LW";
    if (text === "RW") return "RW";
    if (/^(ST|CF|LS|RS)$/.test(text)) return "ST";
    return "";
}
function rolePositionFor(member, group) {
    if (!member) return "";
    const positions = rolePositions(member);
    const exact = positions.map(exactPosition).filter(Boolean);
    const matching = exact.filter(position => positionGroup(position) === group);
    if (matching.length === 1) return matching[0];
    return exact.length === 1 ? exact[0] : "";
}
function messageText(message) {
    const parts = [message.content || ""];
    for (const embed of message.embeds || []) {
        parts.push(embed.title || "", embed.description || "");
        for (const field of embed.fields || []) parts.push(field.name || "", field.value || "");
        if (embed.author?.name) parts.push(embed.author.name);
    }
    return parts.join("\n");
}
function parseLineupPositions(text, players, linkedByDiscord) {
    const found = new Map();
    const escapedNames = players.map(player => ({ player, normalized: normalizeName(player.name) })).filter(item => item.normalized.length >= 3);
    let activePosition = "";
    for (const rawLine of String(text || "").split(/\r?\n/)) {
        const line = rawLine.replace(/\*\*/g, " ").replace(/`/g, " ");
        const upper = line.toUpperCase();
        let explicitPosition = "";
        for (const [slot, aliases] of Object.entries(POSITION_ALIASES)) {
            const hit = aliases.find(alias => {
                const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
                return new RegExp(`(^|[^A-Z])${escaped.toUpperCase()}([^A-Z]|$)`, "i").test(upper);
            });
            if (hit) { explicitPosition = slot; break; }
        }
        if (explicitPosition) activePosition = explicitPosition;
        const matchedPlayers = new Map();
        const mentions = [...line.matchAll(/<@!?(\d+)>/g)];
        for (const mention of mentions) {
            const player = linkedByDiscord.get(mention[1]);
            if (player) matchedPlayers.set(String(player.id), player);
        }
        const normalizedLine = normalizeName(line);
        for (const item of escapedNames) {
            if (normalizedLine.includes(item.normalized)) matchedPlayers.set(String(item.player.id), item.player);
        }
        const position = explicitPosition || activePosition;
        if (!position) continue;
        for (const player of matchedPlayers.values()) {
            const current = found.get(player.id) || new Map();
            current.set(position, (current.get(position) || 0) + 1);
            found.set(player.id, current);
        }
    }
    return found;
}
async function enrichPositions(guild, guildId, players, start, end) {
    if (!guild) return;
    const linked = await db.all("SELECT discord_id, player_id, player_name FROM linked_players WHERE guild_id = ?", [guildId]).catch(() => []);
    const byId = new Map(players.map(player => [String(player.id), player]));
    const byName = new Map(players.map(player => [normalizeName(player.name), player]));
    const linkedByDiscord = new Map();
    const discordByPlayer = new Map();
    for (const link of linked) {
        const player = byId.get(String(link.player_id)) || byName.get(normalizeName(link.player_name));
        if (player && link.discord_id) {
            linkedByDiscord.set(String(link.discord_id), player);
            discordByPlayer.set(String(player.id), String(link.discord_id));
            player.discordId = String(link.discord_id);
        }
    }
    const channel = await guild.channels.fetch(STARTING_XI_CHANNEL_ID).catch(() => null);
    if (channel?.isTextBased() && channel.messages?.fetch) {
        if (channel.messages?.fetch) {
            const cutoff = start - 60 * DAY;
            const messages = [];
            let before;
            for (let page = 0; page < 5; page++) {
                const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
                if (!batch?.size) break;
                const older = [...batch.values()];
                messages.push(...older.filter(message => message.createdTimestamp >= cutoff));
                before = older[older.length - 1]?.id;
                if (!before || older.some(message => message.createdTimestamp < cutoff) || batch.size < 100) break;
            }
            messages.sort((a, b) => b.createdTimestamp - a.createdTimestamp);
            for (const message of messages) {
                if (message.createdTimestamp < start || message.createdTimestamp >= end) continue;
                const parsed = parseLineupPositions(messageText(message), players, linkedByDiscord);
                for (const [id, positions] of parsed) {
                    const player = byId.get(String(id));
                    if (!player) continue;
                    player.lineupPositions ||= new Map();
                    for (const [position, count] of positions) {
                        const vote = player.lineupPositions.get(position) || { count: 0, latest: 0 };
                        vote.count += count;
                        vote.latest = Math.max(vote.latest, message.createdTimestamp);
                        player.lineupPositions.set(position, vote);
                    }
                }
            }
        }
    }
    const memberCache = guild.members?.cache;
    for (const player of players) {
        player.lineupPosition = [...(player.lineupPositions || new Map()).entries()]
            .sort((a, b) => b[1].count - a[1].count || b[1].latest - a[1].latest)[0]?.[0] || "";
        player.rolePosition = "";
        const discordId = discordByPlayer.get(String(player.id));
        if (!discordId || !memberCache) continue;
        let member = memberCache.get(discordId);
        if (!member) member = await guild.members.fetch(discordId).catch(() => null);
        const dominantGroup = [...(player.groups || new Map()).entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "MDF";
        player.rolePosition = rolePositionFor(member, dominantGroup);
    }
}
function positionFit(player, slot) {
    const group = player.group;
    const pos = player.position;
    if (slot === "GK") return group === "GK" ? (pos === "GK" ? 6 : 1) : -1;
    if (slot === "LB" || slot === "RB") {
        if (pos === slot) return 8;
        if ((slot === "LB" && pos === "LWB") || (slot === "RB" && pos === "RWB")) return 6;
        if (group === "DEF" && !["LB", "RB", "LWB", "RWB"].includes(pos)) return 2;
        return -1;
    }
    if (slot === "CB") return group === "DEF" ? (pos === "CB" ? 8 : ["LB", "RB", "LWB", "RWB"].includes(pos) ? 1 : 5) : -1;
    if (slot === "CDM") return group === "MDF" ? (pos === "CDM" ? 8 : pos === "CM" ? 5 : 2) : -1;
    if (slot === "CAM") return group === "MDF" || group === "ATT" ? (pos === "CAM" ? 8 : pos === "CM" ? 5 : 2) : -1;
    if (slot === "LW" || slot === "RW") {
        if (group !== "ATT" && group !== "MDF") return -1;
        if (pos === slot || (slot === "LW" && pos === "LAM") || (slot === "RW" && pos === "RAM")) return 8;
        return ["LW", "RW", "LM", "RM", "LAM", "RAM"].includes(pos) ? 5 : 1;
    }
    if (slot === "ST") return group === "ATT" ? (["ST", "CF"].includes(pos) ? 8 : 3) : -1;
    return -1;
}
function selectFormation(qualified) {
    const available = [...qualified];
    const openSlots = FORMATION_4231.map((slot, index) => ({ slot, index }));
    const team = [];

    // Secure the three highest-PI eligible players first, then fit them into
    // their best compatible slots as a group. This avoids a greedy early slot
    // choice pushing a top performer onto the bench later in the formation.
    const anchors = available.slice(0, 3);
    const findAnchorSlots = (anchorIndex, slots, assignments) => {
        if (anchorIndex >= anchors.length) return { assignments, fit: 0, count: 0, priority: 0 };
        const skipped = findAnchorSlots(anchorIndex + 1, slots, assignments);
        let best = skipped;
        for (let index = 0; index < slots.length; index++) {
            const fit = positionFit(anchors[anchorIndex], slots[index].slot);
            if (fit < 0) continue;
            const nextSlots = slots.filter((_, slotIndex) => slotIndex !== index);
            const candidate = findAnchorSlots(anchorIndex + 1, nextSlots, [...assignments, { player: anchors[anchorIndex], slot: slots[index], fit }]);
            const priority = candidate?.priority + anchors.length - anchorIndex;
            const fitTotal = candidate?.fit + fit;
            if (candidate && (candidate.count + 1 > best.count ||
                (candidate.count + 1 === best.count && priority > best.priority) ||
                (candidate.count + 1 === best.count && priority === best.priority && fitTotal > best.fit))) {
                best = { assignments: candidate.assignments, fit: fitTotal, count: candidate.count + 1, priority };
            }
        }
        return best;
    };
    const anchored = findAnchorSlots(0, openSlots, []);
    for (const assignment of anchored?.assignments || []) {
        const availableIndex = available.findIndex(player => player.id === assignment.player.id);
        if (availableIndex >= 0) available.splice(availableIndex, 1);
        const slotIndex = openSlots.findIndex(slot => slot.index === assignment.slot.index);
        if (slotIndex >= 0) openSlots.splice(slotIndex, 1);
        team.push({ ...assignment.player, slot: assignment.slot.slot, positionSource: assignment.player.lineupPosition ? "Starting XI" : assignment.player.positionSource || "EA match data" });
    }

    for (const { slot } of openSlots) {
        const bestIndex = available.reduce((best, player, index) => {
            const fit = positionFit(player, slot);
            if (fit < 0) return best;
            const value = player.score + fit * 0.55;
            return !best || value > best.value ? { index, value } : best;
        }, null);
        if (!bestIndex) continue;
        const [player] = available.splice(bestIndex.index, 1);
        team.push({ ...player, slot, positionSource: player.lineupPosition ? "Starting XI" : player.positionSource || "EA match data" });
    }
    return { team, remaining: available };
}

async function getWeeklyAwards(guildId, clubId, options = {}) {
    const start = options.start ?? mondayStart();
    const end = options.end ?? start + WEEK;
    const archived = await db.all(
        `SELECT match_json FROM match_archive WHERE guild_id = ? AND club_id = ? AND timestamp >= ? AND timestamp < ? ORDER BY timestamp DESC`,
        [guildId, String(clubId), Math.floor(start / 1000), Math.floor(end / 1000)]
    );
    const archivedSessions = await db.all(
        `SELECT session_id, match_ids_json FROM automode_sessions
         WHERE guild_id = ? AND club_id = ? AND started_at < ? AND ended_at >= ?`,
        [guildId, String(clubId), Math.floor(end / 1000), Math.floor(start / 1000)]
    ).catch(() => []);
    const activeSessions = await db.all(
        `SELECT guild_id, session_started_at FROM automode
         WHERE guild_id = ? AND session_started_at > 0`,
        [guildId]
    ).catch(() => []);
    const sessionsByMatch = new Map();
    for (const session of archivedSessions) {
        let matchIds = [];
        try { matchIds = JSON.parse(session.match_ids_json || "[]"); } catch { continue; }
        for (const matchId of matchIds) {
            const key = String(matchId);
            const ids = sessionsByMatch.get(key) || new Set();
            ids.add(String(session.session_id));
            sessionsByMatch.set(key, ids);
        }
    }
    const players = new Map();
    let friendlyMatchCount = 0;
    for (const stored of archived) {
        let match;
        try { match = normalizeFriendlyScore(JSON.parse(stored.match_json), clubId); } catch { continue; }
        if (!isFriendly(match, clubId) || !isEligibleAwardMatch(match, 15)) continue;
        friendlyMatchCount++;
        const our = match.clubs?.[String(clubId)];
        if (!our) continue;
        const opponent = Object.entries(match.clubs || {}).find(([id]) => id !== String(clubId))?.[1];
        const goalsFor = n(our.goals), goalsAgainst = n(opponent?.goals);
        const won = goalsFor > goalsAgainst;
        const matchSessions = new Set(sessionsByMatch.get(String(match.matchId)) || []);
        const matchTimestamp = n(match.timestamp);
        for (const session of activeSessions) {
            const activeStart = Math.floor(n(session.session_started_at));
            if (matchTimestamp >= activeStart && matchTimestamp < Math.floor(end / 1000)) {
                matchSessions.add(`active:${session.guild_id}:${activeStart}`);
            }
        }
        for (const [id, raw] of Object.entries(match.players?.[String(clubId)] || {})) {
            const p = enrichPlayerStats(raw);
            const key = String(id);
            const row = players.get(key) || {
                id: key, name: p.playername || key, apps: 0, rating: 0, ratingSquares: 0, ratingApps: 0,
                goals: 0, assists: 0, shots: 0, saves: 0, passes: 0,
                passAttempts: 0, tackles: 0, tackleAttempts: 0, interceptions: 0, dribbles: 0,
                cleanSheets: 0, wins: 0, motm: 0, groups: new Map(), positions: new Map(),
                sessions: new Set(), sessionApps: 0
            };
            row.apps++;
            if (matchSessions.size) {
                row.sessionApps++;
                for (const sessionId of matchSessions) row.sessions.add(sessionId);
            }
            const gameRating = Number(p.rating);
            if (p.rating !== null && p.rating !== undefined && p.rating !== "" && Number.isFinite(gameRating) && gameRating > 0) {
                row.rating += gameRating;
                row.ratingSquares += gameRating * gameRating;
                row.ratingApps++;
            }
            row.goals += n(p.goals);
            row.assists += n(p.assists);
            row.shots += n(p.shots);
            row.saves += saves(p);
            row.passes += n(p.passesmade);
            row.passAttempts += n(p.passattempts);
            row.tackles += n(p.tacklesmade);
            row.tackleAttempts += n(p.tackleattempts);
            row.interceptions += n(p.interceptions);
            row.dribbles += n(p.dribbles);
            row.cleanSheets += goalsAgainst === 0 ? 1 : 0;
            row.wins += won ? 1 : 0;
            row.motm += p.mom === "1" ? 1 : 0;
            const group = positionGroup(p.pos);
            row.groups.set(group, (row.groups.get(group) || 0) + 1);
            const pos = String(p.pos || "").toUpperCase();
            if (pos) row.positions.set(pos, (row.positions.get(pos) || 0) + 1);
            players.set(key, row);
        }
    }
    const playerRows = [...players.values()];
    await enrichPositions(options.guild, guildId, playerRows, start, end);
    const qualified = playerRows
        .filter(row => row.apps >= MIN_AWARD_APPS)
        .map(row => {
            const group = [...row.groups.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "MDF";
            const eaPosition = [...row.positions.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
            const lineupPosition = row.lineupPosition || "";
            const rolePosition = row.rolePosition || "";
            const preciseEaPosition = exactPosition(eaPosition);
            const position = lineupPosition || preciseEaPosition || rolePosition || eaPosition || "";
            const effectiveGroup = position ? positionGroup(position) : group;
            return { ...scoreRow({ ...row, group: effectiveGroup, position }), group: effectiveGroup, position, lineupPosition, rolePosition, positionSource: lineupPosition ? "Starting XI" : eaPosition ? "EA match data" : rolePosition ? "Discord role" : "position group", discordId: row.discordId || null };
        })
        .sort((a, b) => b.score - a.score || b.apps - a.apps || b.avgRating - a.avgRating);
    const picked = new Set();
    const mvp = qualified[0] || null;
    if (mvp) picked.add(mvp.id);
    const categories = {};
    for (const group of ["ATT", "MDF", "DEF", "GK"]) {
        const candidates = qualified.filter(row => row.group === group && !picked.has(row.id));
        const winner = candidates[0] || null;
        if (winner) picked.add(winner.id);
        categories[group] = {
            winner,
            runnerUp: candidates.find(row => row.id !== winner?.id) || null
        };
    }
    const leader = key => qualified.filter(player => n(player[key]) > 0)
        .sort((a, b) => n(b[key]) - n(a[key]) || b.score - a.score || b.apps - a.apps)[0] || null;
    const leaders = {
        goalscorer: leader("goals"), assister: leader("assists"), passer: leader("passes"), tackler: leader("tackles")
    };
    const teamEligible = qualified.filter(row => row.apps >= MIN_TEAM_APPS && row.sessionApps >= MIN_TEAM_APPS && row.sessions.size >= MIN_TEAM_SESSIONS);
    const formation = selectFormation(teamEligible);
    const team = formation.team;
    const selectedForTeam = new Set(team.map(row => row.id));
    const substitutes = teamEligible.filter(row => !selectedForTeam.has(row.id)).slice(0, 7);
    const awards = { start, end, totalMatches: friendlyMatchCount, eligibleCount: teamEligible.length, awardEligibleCount: qualified.length, formation: "4-2-3-1", leaders, team, substitutes, mvp, categories, qualified };
    const records = [];
    records.push(awardRecord(guildId, clubId, awards, "player_of_week", mvp));
    for (const [group, awardType] of [["ATT", "attacker_of_week"], ["MDF", "midfielder_of_week"], ["DEF", "defender_of_week"], ["GK", "goalkeeper_of_week"]]) {
        records.push(awardRecord(guildId, clubId, awards, awardType, categories[group].winner));
    }
    for (const player of team) records.push(awardRecord(guildId, clubId, awards, "team_of_week", player, player.slot));
    for (const [key, awardType] of [["goalscorer", "top_goalscorer"], ["assister", "top_assister"], ["passer", "top_passer"], ["tackler", "top_tackler"]]) {
        records.push(awardRecord(guildId, clubId, awards, awardType, leaders[key]));
    }
    awards.records = records.filter(Boolean);
    return awards;
}

module.exports = { getWeeklyAwards, mondayStart, previousWeekStart, nextWeekStart, positionGroup, scoreRow, selectFormation, parseLineupPositions, MIN_AWARD_APPS, MIN_TEAM_APPS, MIN_TEAM_SESSIONS };
