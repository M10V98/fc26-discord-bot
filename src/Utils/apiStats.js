function normalizeKey(value) {
    return String(value || "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

function readStat(stats, keys, fallback = 0) {
    if (!stats || typeof stats !== "object") {
        return fallback;
    }

    for (const key of keys) {
        if (Object.prototype.hasOwnProperty.call(stats, key)) {
            return stats[key];
        }
    }

    const wanted =
        new Set(keys.map(normalizeKey));

    for (const [key, value] of Object.entries(stats)) {
        if (wanted.has(normalizeKey(key))) {
            return value;
        }
    }

    return fallback;
}

function numberStat(stats, keys, fallback = 0) {
    const value = Number(readStat(stats, keys, fallback) || 0);
    return Number.isFinite(value) ? value : fallback;
}

const SAVE_KEYS = [
    "saves",
    "save",
    "savesMade",
    "savesmade",
    "gkSaves",
    "gksaves",
    "gkSavesMade",
    "gksavesmade",
    "keeperSaves",
    "keepersaves",
    "keeperSavesMade",
    "keepersavesmade",
    "goalkeeperSaves",
    "goalkeepersaves",
    "goalkeeperSavesMade",
    "goalkeepersavesmade"
];

function saves(stats) {
    const namedSaves = numberStat(stats, SAVE_KEYS);
    // EA's named `saves` field is normally present. Its match event aggregate
    // provides an independently tracked shots-saved count (event 202), which
    // fills gaps in rows where the named field is missing or stale.
    const eventSaves = eventCount(stats, "202");
    return Math.max(namedSaves, eventSaves);
}

function eventCount(stats, wantedCode) {
    if (!stats || typeof stats !== "object") return 0;
    let total = 0;
    for (const [key, value] of Object.entries(stats)) {
        if (!/^match_event_aggregate_\d+$/.test(key) || typeof value !== "string") continue;
        for (const pair of value.split(",")) {
            const [code, rawCount] = pair.split(":").map(part => part.trim());
            if (code !== wantedCode) continue;
            const count = Number(rawCount);
            if (Number.isFinite(count)) total += count;
        }
    }
    return total;
}

module.exports = {
    SAVE_KEYS,
    numberStat,
    readStat,
    saves
};
