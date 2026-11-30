const db = require("../Utils/db");
const eaApi = require("./eaApi");

const archetypes = require("../Utils/archetypes");

const {
    calculateXP,
    getLevelFromXP
} = require("../Utils/xpSystem");
const {
    saves: saveCount
} = require("../Utils/apiStats");
const {
    isRealPlayerName
} = require("../Utils/embedStyle");
const {
    enrichPlayerStats,
    hiddenStats
} = require("../Utils/matchEvents");
const { normalizeFriendlyScore } = require("../Utils/matchScore");

const processingMatches = new Set();

async function archiveMatch(match, guildId, clubId) {
    match = normalizeFriendlyScore(match, clubId);
    const matchId = String(match?.matchId || "");
    const ourId = String(clubId || match?.club_id || "");
    if (!matchId || !ourId || !match?.clubs?.[ourId]) return false;
    await db.run(
        `INSERT INTO match_archive
         (guild_id, club_id, match_id, timestamp, match_json)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(guild_id, club_id, match_id) DO UPDATE SET
             timestamp = excluded.timestamp,
             match_json = excluded.match_json`,
        [guildId, ourId, matchId, Number(match.timestamp || 0), JSON.stringify(match)]
    );
    return true;
}

function isFriendlyMatch(match, ourClub) {
    const values = [
        match.matchType,
        match.matchtype,
        ourClub?.matchType,
        ourClub?.matchtype
    ];

    return values.some(value => {
        const normalized =
            String(value || "")
                .toLowerCase()
                .replace(/[\s_-]/g, "");

        return normalized === "friendlymatch" || normalized === "friendly";
    });
}

function normalizeMatchType(match, ourClub) {
    return String(
        match.matchType ||
        match.matchtype ||
        ourClub?.matchType ||
        ourClub?.matchtype ||
        ""
    )
        .toLowerCase()
        .replace(/[\s_-]/g, "");
}

function getOverallStatsRow(overallStats, clubId) {
    if (Array.isArray(overallStats)) {
        return overallStats.find(row =>
            String(row.clubId) === String(clubId)
        ) || overallStats[0];
    }

    return overallStats;
}

function getFinishCount(overallStats) {
    return Object.entries(overallStats || {})
        .filter(([key]) =>
            /^finishesInDivision\d+Group\d+$/.test(key)
        )
        .reduce(
            (total, [, value]) => total + Number(value || 0),
            0
        );
}

async function getSeasonStats(clubId, options = {}) {
    if (options.overallStats) {
        return getOverallStatsRow(
            options.overallStats,
            clubId
        );
    }

    const overallStats =
        await eaApi.getOverallStats(
            clubId,
            {
                forceRefresh: Boolean(options.forceRefreshSeasonStats)
            }
        );

    return getOverallStatsRow(
        overallStats,
        clubId
    );
}

async function updateSeasonState(guildId, clubId, match, ourClub, options = {}) {
    const matchType =
        normalizeMatchType(match, ourClub);
    const timestamp =
        Number(match.timestamp || 0);
    const seasonStats =
        await getSeasonStats(clubId, options).catch(err => {
            console.error(
                "season stats fetch failed:",
                err.message
            );
            return null;
        });
    const finishCount =
        getFinishCount(seasonStats);
    const existing =
        await db.get(
            `
            SELECT *
            FROM xp_seasons
            WHERE guild_id = ?
            AND club_id = ?
            `,
            [
                guildId,
                String(clubId)
            ]
        );

    if (
        existing &&
        timestamp &&
        Number(existing.last_match_timestamp || 0) > timestamp
    ) {
        return existing;
    }

    const shouldStartNewSeason =
        existing &&
        finishCount > Number(existing.last_finish_count || 0);
    const seasonNumber =
        Number(existing?.season_number || 1) +
        (shouldStartNewSeason ? 1 : 0);

    if (shouldStartNewSeason) {
        await db.run(
            `
            UPDATE players
            SET season_xp = 0,
                xp = 0
            WHERE guild_id = ?
            `,
            [guildId]
        );
    }

    await db.run(
        `
        INSERT OR REPLACE INTO xp_seasons
        (
            guild_id,
            club_id,
            season_number,
            last_match_type,
            last_match_timestamp,
            last_finish_count,
            updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
        `,
        [
            guildId,
            String(clubId),
            seasonNumber,
            matchType,
            timestamp,
            Math.max(
                finishCount,
                Number(existing?.last_finish_count || 0)
            ),
            Date.now()
        ]
    );

    return {
        season_number: seasonNumber,
        last_match_type: matchType,
        last_finish_count: finishCount
    };
}

function readPositionCounts(value) {
    try {
        const parsed = JSON.parse(value || "{}");
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
        return {};
    }
}

function writePositionCounts(existing, position) {
    const counts = readPositionCounts(existing);
    const key = String(position || "Unknown");

    counts[key] = Number(counts[key] || 0) + 1;

    return JSON.stringify(counts);
}

// =========================
// PROCESS MATCH XP
// =========================
//
// Expects EA Pro Clubs match shape:
//   match.matchId, match.timestamp, match.clubs, match.players
// "ourClubId" must be passed in - it's the guild's linked club id.

async function processMatchXP(match, guildId, options = {}) {

    const matchId = String(match.matchId);

    if (!matchId || matchId === "undefined") {
        return false;
    }

    const lockKey =
        `${guildId}:${matchId}`;
    let processedKey = null;

    try {
        const ourClubId =
            String(
                options.clubId ||
                match.club_id ||
                ""
            );

        if (!ourClubId) {
            return false;
        }

        processedKey =
            `${guildId}:${ourClubId}:${matchId}`;
        const legacyProcessedKey =
            `${guildId}:${matchId}`;

        if (processingMatches.has(processedKey) || processingMatches.has(lockKey)) {
            return false;
        }

        processingMatches.add(processedKey);
        processingMatches.add(lockKey);

        const exists = await db.get(
            `
            SELECT *
            FROM processed_matches
            WHERE match_id IN (?, ?)
            LIMIT 1
            `,
            [
                processedKey,
                legacyProcessedKey
            ]
        );

        if (exists && !options.force) {
            // Backfill the analytics archive when upgrading databases that
            // already marked the result processed before this feature existed.
            await archiveMatch(match, guildId, options.clubId);
            return false;
        }

        const ourClub =
            match.clubs?.[ourClubId];

        // Keep a compact historical window for analytics and weekly awards.
        // Archive all completed matches, including friendlies, before the XP
        // filter below so the analyst can explain every synced result.
        await archiveMatch(match, guildId, ourClubId);

        if (
            isFriendlyMatch(match, ourClub) &&
            !options.includeFriendlyStats
        ) {
            return false;
        }

        const oppClubEntry =
            Object.entries(match.clubs || {})
                .find(([id]) => id !== ourClubId);

        const oppClub = oppClubEntry?.[1];

        const ourGoals = Number(ourClub?.goals || 0);
        const oppGoals = Number(oppClub?.goals || 0);
        const won = ourGoals > oppGoals;

        const ourPlayers =
            match.players?.[ourClubId] || {};

        await updateSeasonState(
            guildId,
            ourClubId,
            match,
            ourClub,
            options
        );

        for (const [playerId, rawPlayer] of Object.entries(ourPlayers)) {
            const p =
                enrichPlayerStats(rawPlayer);
            const extra =
                hiddenStats(rawPlayer);
            const saves =
                saveCount(p);

            const cleanSheet =
                p.cleansheetsdef === "1" ||
                p.cleansheetsgk === "1";

            const baseXp = calculateXP({
                goals: Number(p.goals),
                assists: Number(p.assists),
                secondAssists: extra.secondAssists,
                tackles: Number(p.tacklesmade),
                interceptions: extra.interceptions,
                saves,
                passes: Number(p.passesmade),
                dribbles: extra.dribbles,
                cleanSheet,
                motm: p.mom === "1",
                rating: Number(p.rating),
                win: won
            });

            const xp =
                isFriendlyMatch(match, ourClub)
                    ? baseXp * 2
                    : baseXp;

            const existing = await db.get(
                `
                SELECT * FROM players
                WHERE guild_id = ?
                AND player_id = ?
                `,
                [
                    guildId,
                    playerId
                ]
            );

            const safePlayerName =
                isRealPlayerName(p.playername)
                    ? p.playername
                    : existing?.player_name || playerId;
            const allTimeXP =
                Number(existing?.all_time_xp || existing?.xp || 0) + xp;
            const seasonXP =
                Number(existing?.season_xp || existing?.xp || 0) + xp;

            const level =
                getLevelFromXP(allTimeXP);
            const positionCounts =
                writePositionCounts(
                    existing?.position_counts,
                    p.pos || "Unknown"
                );

            await db.run(`
            INSERT OR REPLACE INTO players (
                player_id,
                player_name,
                guild_id,
                xp,
                all_time_xp,
                season_xp,
                level,
                matches,
                goals,
                assists,
                second_assists,
                shots,
                passes,
                pass_attempts,
                tackles,
                tackle_attempts,
                interceptions,
                dribbles,
                saves,
                clean_sheets,
                motm,
                red_cards,
                total_rating,
                position_counts,
                archetype,
                position
            )
            VALUES (
                ?, ?, ?, ?, ?, ?, ?,
                COALESCE(?,0)+1,
                COALESCE(?,0)+?,
                COALESCE(?,0)+?,
                COALESCE(?,0)+?,
                COALESCE(?,0)+?,
                COALESCE(?,0)+?,
                COALESCE(?,0)+?,
                COALESCE(?,0)+?,
                COALESCE(?,0)+?,
                COALESCE(?,0)+?,
                COALESCE(?,0)+?,
                COALESCE(?,0)+?,
                COALESCE(?,0)+?,
                COALESCE(?,0)+?,
                COALESCE(?,0)+?,
                ?,
                ?,
                ?,
                ?
            )
        `,
            [
                playerId,
                safePlayerName,
                guildId,
                seasonXP,
                allTimeXP,
                seasonXP,
                level,

                existing?.matches,
                existing?.goals,
                Number(p.goals || 0),

                existing?.assists,
                Number(p.assists || 0),

                existing?.second_assists,
                extra.secondAssists,

                existing?.shots,
                Number(p.shots || 0),

                existing?.passes,
                Number(p.passesmade || 0),

                existing?.pass_attempts,
                Number(p.passattempts || 0),

                existing?.tackles,
                Number(p.tacklesmade || 0),

                existing?.tackle_attempts,
                Number(p.tackleattempts || 0),

                existing?.interceptions,
                extra.interceptions,

                existing?.dribbles,
                extra.dribbles,

                existing?.saves,
                saves,

                existing?.clean_sheets,
                cleanSheet ? 1 : 0,

                existing?.motm,
                p.mom === "1" ? 1 : 0,

                existing?.red_cards,
                p.redcards === "1" ? 1 : 0,

                (existing?.total_rating || 0) +
                Number(p.rating || 0),

                positionCounts,

                archetypes[p.archetypeid] || "Unknown",

                p.pos || "Unknown"
            ]);
        }

        await db.run(
            `INSERT OR IGNORE INTO processed_matches (match_id) VALUES (?)`,
            [processedKey]
        );

        return true;

    } finally {
        if (processedKey) {
            processingMatches.delete(processedKey);
        }

        processingMatches.delete(lockKey);
    }
}

module.exports = {
    processMatchXP,
    archiveMatch
};
