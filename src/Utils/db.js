const sqlite3 =
    require("sqlite3").verbose();

const fs = require("fs");
const path = require("path");

const databasePath =
    process.env.DATABASE_PATH ||
    path.join(__dirname, "../database.sqlite");

fs.mkdirSync(
    path.dirname(databasePath),
    {
        recursive: true
    }
);

const db = new sqlite3.Database(
    databasePath,

    err => {

        if (err) {

            console.error(
                "❌ Database connection failed:",
                err
            );

        } else {

            console.log(
                "✅ Connected to SQLite database."
            );
        }
    }
);

const initStatements = [
    `
    CREATE TABLE IF NOT EXISTS clubs (
        guild_id TEXT PRIMARY KEY,
        club_id TEXT,
        stats_started_at INTEGER
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS guild_clubs (
        guild_id TEXT,
        club_id TEXT,
        club_name TEXT,
        is_default INTEGER DEFAULT 0,
        stats_started_at INTEGER,
        linked_at INTEGER,
        PRIMARY KEY (guild_id, club_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS linked_players (
        discord_id TEXT,
        guild_id TEXT,
        player_id TEXT,
        player_name TEXT,
        PRIMARY KEY (guild_id, discord_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS world_cup_raffle_links (
        guild_id TEXT,
        discord_id TEXT,
        website_user_id TEXT,
        website_username TEXT,
        linked_at INTEGER,
        PRIMARY KEY (guild_id, discord_id)
    )
    `,
`
CREATE TABLE IF NOT EXISTS active_check_states (
    guild_id TEXT PRIMARY KEY,
    last_message_id TEXT,
    missed_checks_json TEXT DEFAULT '{}'
)
`,
    `
    CREATE TABLE IF NOT EXISTS players (
        player_id TEXT,
        player_name TEXT,
        guild_id TEXT,
        position TEXT,
        archetype TEXT,
        xp INTEGER DEFAULT 0,
        all_time_xp INTEGER DEFAULT 0,
        season_xp INTEGER DEFAULT 0,
        level INTEGER DEFAULT 1,
        matches INTEGER DEFAULT 0,
        goals INTEGER DEFAULT 0,
        assists INTEGER DEFAULT 0,
        second_assists INTEGER DEFAULT 0,
        shots INTEGER DEFAULT 0,
        saves INTEGER DEFAULT 0,
        passes INTEGER DEFAULT 0,
        pass_attempts INTEGER DEFAULT 0,
        tackles INTEGER DEFAULT 0,
        tackle_attempts INTEGER DEFAULT 0,
        interceptions INTEGER DEFAULT 0,
        dribbles INTEGER DEFAULT 0,
        clean_sheets INTEGER DEFAULT 0,
        motm INTEGER DEFAULT 0,
        red_cards INTEGER DEFAULT 0,
        total_rating REAL DEFAULT 0,
        position_counts TEXT DEFAULT '{}',
        PRIMARY KEY (guild_id, player_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS processed_matches (
        match_id TEXT PRIMARY KEY
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS xp_seasons (
        guild_id TEXT,
        club_id TEXT,
        season_number INTEGER DEFAULT 1,
        last_match_type TEXT,
        last_match_timestamp INTEGER,
        last_finish_count INTEGER DEFAULT 0,
        updated_at INTEGER,
        PRIMARY KEY (guild_id, club_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS automode (
        guild_id TEXT PRIMARY KEY,
        channel_id TEXT,
        last_match_id TEXT,
        last_club_id TEXT,
        last_match_ids_json TEXT DEFAULT '{}',
        started_at INTEGER,
        last_activity_at INTEGER
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS automode_sessions (
        session_id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL,
        club_id TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        ended_at INTEGER NOT NULL,
        match_ids_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL
    )
    `,
    `CREATE INDEX IF NOT EXISTS idx_automode_sessions_lookup ON automode_sessions (guild_id, club_id, ended_at DESC)`,
    `
    CREATE TABLE IF NOT EXISTS matches (
        match_id TEXT PRIMARY KEY,
        guild_id TEXT,
        club_name TEXT,
        opponent_name TEXT,
        goals_for INTEGER,
        goals_against INTEGER,
        result TEXT,
        match_type TEXT,
        match_date TEXT
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS match_archive (
        guild_id TEXT NOT NULL,
        club_id TEXT NOT NULL,
        match_id TEXT NOT NULL,
        timestamp INTEGER NOT NULL DEFAULT 0,
        match_json TEXT NOT NULL,
        PRIMARY KEY (guild_id, club_id, match_id)
    )
    `,
    `CREATE INDEX IF NOT EXISTS idx_match_archive_window ON match_archive (guild_id, club_id, timestamp DESC)`,
    `
    CREATE TABLE IF NOT EXISTS comp_matches (
        guild_id TEXT,
        club_id TEXT,
        match_id TEXT,
        timestamp INTEGER,
        match_json TEXT,
        created_at INTEGER,
        PRIMARY KEY (guild_id, match_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS legacy_player_stats (
        guild_id TEXT,
        player_id TEXT,
        player_name TEXT,
        matches INTEGER DEFAULT 0,
        goals INTEGER DEFAULT 0,
        assists INTEGER DEFAULT 0,
        second_assists INTEGER DEFAULT 0,
        shots INTEGER DEFAULT 0,
        saves INTEGER DEFAULT 0,
        passes INTEGER DEFAULT 0,
        tackles INTEGER DEFAULT 0,
        interceptions INTEGER DEFAULT 0,
        dribbles INTEGER DEFAULT 0,
        clean_sheets INTEGER DEFAULT 0,
        motm INTEGER DEFAULT 0,
        total_rating REAL DEFAULT 0,
        all_time_xp INTEGER DEFAULT 0,
        PRIMARY KEY (guild_id, player_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS legacy_club_stats (
        guild_id TEXT PRIMARY KEY,
        games INTEGER DEFAULT 0,
        wins INTEGER DEFAULT 0,
        losses INTEGER DEFAULT 0,
        draws INTEGER DEFAULT 0,
        goals_for INTEGER DEFAULT 0,
        goals_against INTEGER DEFAULT 0
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS guild_settings (
        guild_id TEXT,
        key TEXT,
        value TEXT,
        PRIMARY KEY (guild_id, key)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS club_award_history (
        award_id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        club_id TEXT NOT NULL,
        award_start INTEGER NOT NULL,
        award_end INTEGER NOT NULL,
        award_type TEXT NOT NULL,
        formation_slot TEXT NOT NULL DEFAULT '',
        player_id TEXT NOT NULL,
        player_name TEXT NOT NULL,
        discord_id TEXT,
        value REAL,
        stats_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL,
        resolved_at INTEGER,
        UNIQUE (guild_id, club_id, award_start, award_type, formation_slot)
    )
    `,
    `CREATE INDEX IF NOT EXISTS idx_club_award_history_player ON club_award_history (guild_id, player_id, status, award_start DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_club_award_history_discord ON club_award_history (guild_id, discord_id, status, award_start DESC)`,
    `
    CREATE TABLE IF NOT EXISTS potn_proposals (
        guild_id TEXT NOT NULL,
        club_id TEXT NOT NULL DEFAULT '',
        match_id TEXT NOT NULL,
        player_id TEXT NOT NULL,
        player_name TEXT NOT NULL,
        player_discord_id TEXT,
        stats_json TEXT DEFAULT '{}',
        manager_channel_id TEXT NOT NULL,
        potn_channel_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        message_id TEXT,
        created_at INTEGER NOT NULL,
        resolved_at INTEGER,
        PRIMARY KEY (guild_id, match_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS potn_public_polls (
        poll_id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL,
        source_match_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        message_id TEXT,
        candidates_json TEXT NOT NULL DEFAULT '[]',
        winner_player_id TEXT,
        status TEXT NOT NULL DEFAULT 'open',
        created_at INTEGER NOT NULL,
        closed_at INTEGER,
        UNIQUE (guild_id, source_match_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS potn_public_votes (
        poll_id TEXT NOT NULL,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        player_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (poll_id, user_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS polls (
        poll_id TEXT PRIMARY KEY,
        guild_id TEXT,
        channel_id TEXT,
        message_id TEXT,
        creator_id TEXT,
        question TEXT,
        options_json TEXT,
        created_at INTEGER
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS poll_votes (
        poll_id TEXT,
        guild_id TEXT,
        user_id TEXT,
        option_index INTEGER,
        voted_at INTEGER,
        PRIMARY KEY (poll_id, user_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS quiz_scores (
        guild_id TEXT,
        user_id TEXT,
        correct INTEGER DEFAULT 0,
        attempts INTEGER DEFAULT 0,
        xp_awarded INTEGER DEFAULT 0,
        updated_at INTEGER,
        PRIMARY KEY (guild_id, user_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS quiz_sessions (
        session_id TEXT PRIMARY KEY,
        guild_id TEXT,
        channel_id TEXT,
        message_id TEXT,
        creator_id TEXT,
        current_question_id TEXT,
        current_question_json TEXT,
        quiz_mode TEXT DEFAULT 'full',
        active INTEGER DEFAULT 1,
        asked_count INTEGER DEFAULT 0,
        created_at INTEGER,
        updated_at INTEGER
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS quiz_answers (
        session_id TEXT,
        guild_id TEXT,
        question_id TEXT,
        user_id TEXT,
        answer_index INTEGER,
        correct INTEGER DEFAULT 0,
        answered_at INTEGER,
        PRIMARY KEY (session_id, question_id, user_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS quiz_question_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT,
        question_key TEXT,
        asked_at INTEGER
    )
    `,
    `
    CREATE INDEX IF NOT EXISTS idx_quiz_question_history_guild_id
    ON quiz_question_history (guild_id, id DESC)
    `,
    `
    CREATE TABLE IF NOT EXISTS mod_infractions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT,
        user_id TEXT,
        moderator_id TEXT,
        type TEXT,
        reason TEXT,
        created_at INTEGER
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS ai_message_memory (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT,
        channel_id TEXT,
        author_id TEXT,
        author_name TEXT,
        content TEXT,
        intent TEXT,
        interpretation_json TEXT,
        should_reply INTEGER DEFAULT 0,
        created_at INTEGER
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS learned_knowledge (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT,
        question TEXT,
        answer TEXT,
        aliases_json TEXT DEFAULT '[]',
        source_url TEXT,
        status TEXT DEFAULT 'pending',
        submitted_by TEXT,
        approved_by TEXT,
        created_at INTEGER,
        updated_at INTEGER
    )
    `,
    `
    CREATE INDEX IF NOT EXISTS idx_learned_knowledge_guild_status
    ON learned_knowledge (guild_id, status)
    `,
    `
    CREATE TABLE IF NOT EXISTS scheduled_sessions (
        session_id TEXT PRIMARY KEY,
        guild_id TEXT,
        channel_id TEXT,
        message_id TEXT,
        role_id TEXT,
        creator_id TEXT,
        title TEXT,
        time_text TEXT,
        load_up_text TEXT,
        league TEXT,
        crest_url TEXT,
        load_up_at INTEGER,
        ends_at INTEGER,
        pre_tag_minutes INTEGER,
        pre_tag_sent_at INTEGER,
        starts_at INTEGER,
        can_play TEXT DEFAULT '[]',
        cannot_play TEXT DEFAULT '[]',
        maybe_play TEXT DEFAULT '[]',
        closing INTEGER NOT NULL DEFAULT 0,
        recurrence_days INTEGER,
        recurrence_post_minutes INTEGER,
        recurrence_delete_minutes INTEGER,
        next_recurrence_at INTEGER,
        response_reminder_sent_at INTEGER,
        maybe_reminder_sent_at INTEGER,
        created_at INTEGER
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS scheduled_session_notices (
        session_id TEXT,
        user_id TEXT,
        notice_type TEXT,
        sent_at INTEGER,
        PRIMARY KEY (session_id, user_id, notice_type)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS availability_misses (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        session_title TEXT,
        missed_at INTEGER NOT NULL,
        miss_count INTEGER,
        warning_dm_sent_at INTEGER,
        vip_notified_at INTEGER,
        auto_kick_attempted_at INTEGER,
        auto_kick_result TEXT,
        PRIMARY KEY (guild_id, user_id, session_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS availability_kick_settings (
        guild_id TEXT PRIMARY KEY,
        enabled_from INTEGER NOT NULL
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS availability_kick_exemptions (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        exempted_by TEXT,
        reason TEXT,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, user_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS availability_session_audits (
        guild_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        session_title TEXT,
        closed_at INTEGER NOT NULL,
        invited_json TEXT DEFAULT '[]',
        can_play_json TEXT DEFAULT '[]',
        cannot_play_json TEXT DEFAULT '[]',
        maybe_play_json TEXT DEFAULT '[]',
        missed_json TEXT DEFAULT '[]',
        PRIMARY KEY (guild_id, session_id)
    )
    `,
    `
    CREATE INDEX IF NOT EXISTS idx_availability_misses_member
    ON availability_misses (guild_id, user_id)
    `,
    `
    CREATE TABLE IF NOT EXISTS scheduled_session_admin_status (
        session_id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS spotify_accounts (
        discord_id TEXT PRIMARY KEY,
        spotify_user_id TEXT NOT NULL,
        spotify_display_name TEXT,
        refresh_token TEXT NOT NULL,
        linked_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS spotify_link_states (
        state TEXT PRIMARY KEY,
        discord_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS spotify_selected_playlists (
        discord_id TEXT,
        playlist_id TEXT,
        playlist_name TEXT NOT NULL,
        playlist_image_url TEXT,
        selected_at INTEGER NOT NULL,
        PRIMARY KEY (discord_id, playlist_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS schema_meta (
        key TEXT PRIMARY KEY,
        value TEXT
    )
    `
];

function run(sql, params = []) {

    return new Promise((resolve, reject) => {

        db.run(
            sql,
            params,

            function(err) {

                if (err) reject(err);
                else resolve(this);
            }
        );
    });
}

function get(sql, params = []) {

    return new Promise((resolve, reject) => {

        db.get(
            sql,
            params,

            (err, row) => {

                if (err) reject(err);
                else resolve(row);
            }
        );
    });
}

function all(sql, params = []) {

    return new Promise((resolve, reject) => {

        db.all(
            sql,
            params,

            (err, rows) => {

                if (err) reject(err);
                else resolve(rows || []);
            }
        );
    });
}

async function init() {

    for (const statement of initStatements) {
        await run(statement);
    }

    await migrateLinkedPlayersTable();

    await ensureColumn("potn_proposals", "club_id", "TEXT NOT NULL DEFAULT ''");
    await ensureColumn("potn_proposals", "stats_json", "TEXT DEFAULT '{}'");
    await ensureColumn("potn_proposals", "player_discord_id", "TEXT");

    await ensureColumn(
        "clubs",
        "stats_started_at",
        "INTEGER DEFAULT 0"
    );

    await ensureColumn(
        "guild_clubs",
        "club_name",
        "TEXT"
    );

    await ensureColumn(
        "guild_clubs",
        "is_default",
        "INTEGER DEFAULT 0"
    );

    await ensureColumn(
        "guild_clubs",
        "stats_started_at",
        "INTEGER DEFAULT 0"
    );

    await ensureColumn(
        "guild_clubs",
        "linked_at",
        "INTEGER"
    );

    await run(
        `
        UPDATE clubs
        SET stats_started_at = ?
        WHERE COALESCE(stats_started_at, 0) = 0
        `,
        [Date.now()]
    );

    await migrateGuildClubs();

    await ensureColumn(
        "automode",
        "last_match_id",
        "TEXT"
    );
    await ensureColumn("automode", "session_started_at", "INTEGER DEFAULT 0");
    await ensureColumn("automode", "session_match_ids_json", "TEXT DEFAULT '[]'");
    await ensureColumn("automode", "session_recap_sent_at", "INTEGER DEFAULT 0");

    await ensureColumn(
        "automode",
        "last_club_id",
        "TEXT"
    );

    await ensureColumn(
        "automode",
        "last_match_ids_json",
        "TEXT DEFAULT '{}'"
    );

    await ensureColumn(
        "automode",
        "started_at",
        "INTEGER"
    );

    await ensureColumn(
        "automode",
        "last_activity_at",
        "INTEGER"
    );

    await ensureColumn(
        "automode",
        "started_by",
        "TEXT"
    );

    await ensureColumn(
        "ai_message_memory",
        "interpretation_json",
        "TEXT"
    );

    await ensureColumn(
        "scheduled_sessions",
        "league",
        "TEXT"
    );

    await ensureColumn(
        "scheduled_sessions",
        "load_up_text",
        "TEXT"
    );

    await ensureColumn(
        "scheduled_sessions",
        "load_up_at",
        "INTEGER"
    );

    await ensureColumn(
        "scheduled_sessions",
        "ends_at",
        "INTEGER"
    );

    await ensureColumn(
        "scheduled_sessions",
        "pre_tag_minutes",
        "INTEGER"
    );

    await ensureColumn(
        "scheduled_sessions",
        "pre_tag_sent_at",
        "INTEGER"
    );

    await ensureColumn(
        "scheduled_sessions",
        "crest_url",
        "TEXT"
    );

    await ensureColumn(
        "scheduled_sessions",
        "can_play",
        "TEXT DEFAULT '[]'"
    );

    await ensureColumn(
        "scheduled_sessions",
        "cannot_play",
        "TEXT DEFAULT '[]'"
    );

    await ensureColumn(
        "scheduled_sessions",
        "maybe_play",
        "TEXT DEFAULT '[]'"
    );

    await ensureColumn("scheduled_sessions", "recurrence_days", "INTEGER");
    await ensureColumn("scheduled_sessions", "recurrence_post_minutes", "INTEGER");
    await ensureColumn("scheduled_sessions", "recurrence_delete_minutes", "INTEGER");
    await ensureColumn("scheduled_sessions", "next_recurrence_at", "INTEGER");
    await ensureColumn("scheduled_sessions", "response_reminder_sent_at", "INTEGER");
    await ensureColumn("scheduled_sessions", "maybe_reminder_sent_at", "INTEGER");
    await ensureColumn("scheduled_sessions", "closing", "INTEGER NOT NULL DEFAULT 0");
    await ensureColumn("availability_misses", "auto_kick_attempted_at", "INTEGER");
    await ensureColumn("availability_misses", "auto_kick_result", "TEXT");
    await ensureColumn("active_check_states", "admin_message_id", "TEXT");

    await ensureColumn(
        "players",
        "position_counts",
        "TEXT DEFAULT '{}'"
    );

    await ensureColumn(
        "players",
        "all_time_xp",
        "INTEGER DEFAULT 0"
    );

    await ensureColumn(
        "players",
        "season_xp",
        "INTEGER DEFAULT 0"
    );

    await ensureColumn(
        "xp_seasons",
        "last_finish_count",
        "INTEGER DEFAULT 0"
    );

    await ensureColumn(
        "quiz_sessions",
        "current_question_json",
        "TEXT"
    );

    await ensureColumn(
        "quiz_sessions",
        "quiz_mode",
        "TEXT DEFAULT 'full'"
    );

    await backfillXpColumns();

    // Schema migration: linked_players gains guild_id + player_id.
    await ensureColumn(
        "linked_players",
        "guild_id",
        "TEXT"
    );

    await ensureColumn(
        "linked_players",
        "player_id",
        "TEXT"
    );

    // Schema migration: players gains player_id (one-time fresh start).
    await runOnce(
        "players_reset_v2",
        async () => {

            await run(`DROP TABLE IF EXISTS players`);

            await run(`
                CREATE TABLE players (
                    player_id TEXT PRIMARY KEY,
                    player_name TEXT,
                    guild_id TEXT,
                    position TEXT,
                    archetype TEXT,
                    xp INTEGER DEFAULT 0,
                    all_time_xp INTEGER DEFAULT 0,
                    season_xp INTEGER DEFAULT 0,
                    level INTEGER DEFAULT 1,
                    matches INTEGER DEFAULT 0,
                    goals INTEGER DEFAULT 0,
                    assists INTEGER DEFAULT 0,
                    second_assists INTEGER DEFAULT 0,
                    shots INTEGER DEFAULT 0,
                    saves INTEGER DEFAULT 0,
                    passes INTEGER DEFAULT 0,
                    pass_attempts INTEGER DEFAULT 0,
                    tackles INTEGER DEFAULT 0,
                    tackle_attempts INTEGER DEFAULT 0,
                    interceptions INTEGER DEFAULT 0,
                    dribbles INTEGER DEFAULT 0,
                    clean_sheets INTEGER DEFAULT 0,
                    motm INTEGER DEFAULT 0,
                    red_cards INTEGER DEFAULT 0,
                    total_rating REAL DEFAULT 0,
                    position_counts TEXT DEFAULT '{}'
                )
            `);

            await run(
                `DELETE FROM processed_matches`
            );

            console.log(
                "Schema migration: players table reset to playerId-keyed schema."
            );
        }
    );

    await runOnce(
        "players_reset_v3",
        async () => {

            await run(`DROP TABLE IF EXISTS players`);

            await run(`
                CREATE TABLE players (
                    player_id TEXT,
                    player_name TEXT,
                    guild_id TEXT,
                    position TEXT,
                    archetype TEXT,
                    xp INTEGER DEFAULT 0,
                    all_time_xp INTEGER DEFAULT 0,
                    season_xp INTEGER DEFAULT 0,
                    level INTEGER DEFAULT 1,
                    matches INTEGER DEFAULT 0,
                    goals INTEGER DEFAULT 0,
                    assists INTEGER DEFAULT 0,
                    second_assists INTEGER DEFAULT 0,
                    shots INTEGER DEFAULT 0,
                    saves INTEGER DEFAULT 0,
                    passes INTEGER DEFAULT 0,
                    pass_attempts INTEGER DEFAULT 0,
                    tackles INTEGER DEFAULT 0,
                    tackle_attempts INTEGER DEFAULT 0,
                    interceptions INTEGER DEFAULT 0,
                    dribbles INTEGER DEFAULT 0,
                    clean_sheets INTEGER DEFAULT 0,
                    motm INTEGER DEFAULT 0,
                    red_cards INTEGER DEFAULT 0,
                    total_rating REAL DEFAULT 0,
                    position_counts TEXT DEFAULT '{}',
                    PRIMARY KEY (guild_id, player_id)
                )
            `);

            await run(
                `DELETE FROM processed_matches`
            );

            console.log(
                "Schema migration: players table reset to guild-scoped playerId schema."
            );
        }
    );

    await runOnce(
        "xp_recalc_pass_5_quiz_1_v1",
        recalculateStoredXpTotals
    );
}

async function backfillXpColumns() {
    await run(`
        UPDATE players
        SET all_time_xp = xp
        WHERE COALESCE(all_time_xp, 0) = 0
        AND COALESCE(xp, 0) > 0
    `);

    await run(`
        UPDATE players
        SET season_xp = xp
        WHERE COALESCE(season_xp, 0) = 0
        AND COALESCE(xp, 0) > 0
    `);
}

async function recalculateStoredXpTotals() {
    const {
        calculateXPBreakdown,
        getLevelFromXP
    } = require("./xpSystem");

    await run(`
        UPDATE quiz_scores
        SET xp_awarded = COALESCE(correct, 0) * 1
    `);

    const players =
        await all(`
            SELECT *
            FROM players
            ORDER BY guild_id, player_name
        `);

    let updated = 0;
    let beforeTotal = 0;
    let afterTotal = 0;

    for (const player of players) {
        const quiz =
            await get(
                `
                SELECT COALESCE(SUM(q.xp_awarded), 0) AS xp
                FROM quiz_scores q
                JOIN linked_players l
                  ON l.guild_id = q.guild_id
                 AND l.discord_id = q.user_id
                WHERE l.guild_id = ?
                AND (
                    l.player_id = ?
                    OR LOWER(l.player_name) = LOWER(?)
                )
                `,
                [
                    player.guild_id,
                    player.player_id,
                    player.player_name
                ]
            );
        const matchXp =
            calculateXPBreakdown(player).total;
        const quizXp =
            Number(quiz?.xp || 0);
        const totalXp =
            Math.max(
                0,
                Math.floor(matchXp + quizXp)
            );

        beforeTotal += Number(player.xp || 0);
        afterTotal += totalXp;

        await run(
            `
            UPDATE players
            SET xp = ?,
                season_xp = ?,
                all_time_xp = ?,
                level = ?
            WHERE guild_id = ?
            AND player_id = ?
            `,
            [
                totalXp,
                totalXp,
                totalXp,
                getLevelFromXP(totalXp),
                player.guild_id,
                player.player_id
            ]
        );

        updated += 1;
    }

    console.log(
        `XP migration recalculated ${updated} players. Total XP ${beforeTotal} -> ${afterTotal}.`
    );
}

async function migrateLinkedPlayersTable() {

    const columns =
        await all(`PRAGMA table_info(linked_players)`);

    const discordColumn =
        columns.find(row => row.name === "discord_id");

    const needsCompositeKey =
        discordColumn && Number(discordColumn.pk) === 1;

    if (!needsCompositeKey) {
        return;
    }

    await run(`
        CREATE TABLE IF NOT EXISTS linked_players_new (
            discord_id TEXT,
            guild_id TEXT,
            player_id TEXT,
            player_name TEXT,
            PRIMARY KEY (guild_id, discord_id)
        )
    `);

    const hasGuildId =
        columns.some(row => row.name === "guild_id");

    const hasPlayerId =
        columns.some(row => row.name === "player_id");

    const guildExpr =
        hasGuildId
            ? "COALESCE(guild_id, 'legacy')"
            : "'legacy'";

    const playerIdExpr =
        hasPlayerId
            ? "player_id"
            : "NULL";

    await run(`
        INSERT OR IGNORE INTO linked_players_new
        (discord_id, guild_id, player_id, player_name)
        SELECT
            discord_id,
            ${guildExpr},
            ${playerIdExpr},
            player_name
        FROM linked_players
    `);

    await run(`DROP TABLE linked_players`);

    await run(`ALTER TABLE linked_players_new RENAME TO linked_players`);

    console.log(
        "Schema migration: linked_players now uses guild-scoped claims."
    );
}

async function migrateGuildClubs() {
    await run(`
        INSERT OR IGNORE INTO guild_clubs
        (guild_id, club_id, is_default, stats_started_at, linked_at)
        SELECT
            guild_id,
            club_id,
            1,
            COALESCE(stats_started_at, ?),
            COALESCE(stats_started_at, ?)
        FROM clubs
        WHERE club_id IS NOT NULL
        AND TRIM(club_id) != ''
    `, [Date.now(), Date.now()]);

    const rows =
        await all(`
            SELECT guild_id
            FROM guild_clubs
            GROUP BY guild_id
            HAVING SUM(CASE WHEN is_default = 1 THEN 1 ELSE 0 END) = 0
        `);

    for (const row of rows) {
        const first =
            await get(
                `
                SELECT *
                FROM guild_clubs
                WHERE guild_id = ?
                ORDER BY linked_at ASC
                LIMIT 1
                `,
                [row.guild_id]
            );

        if (!first) {
            continue;
        }

        await run(
            `
            UPDATE guild_clubs
            SET is_default = CASE WHEN club_id = ? THEN 1 ELSE 0 END
            WHERE guild_id = ?
            `,
            [
                first.club_id,
                row.guild_id
            ]
        );

        await run(
            `
            INSERT OR REPLACE INTO clubs
            (guild_id, club_id, stats_started_at)
            VALUES (?, ?, ?)
            `,
            [
                row.guild_id,
                first.club_id,
                first.stats_started_at || Date.now()
            ]
        );
    }
}

async function ensureColumn(table, column, definition) {

    const columns =
        await all(`PRAGMA table_info(${table})`);

    const exists =
        columns.some(row => row.name === column);

    if (exists) {
        return;
    }

    await run(
        `ALTER TABLE ${table}
         ADD COLUMN ${column} ${definition}`
    );
}

async function runOnce(key, fn) {

    const existing =
        await get(
            `SELECT value FROM schema_meta WHERE key = ?`,
            [key]
        );

    if (existing) {
        return;
    }

    await fn();

    await run(
        `INSERT OR REPLACE INTO schema_meta (key, value)
         VALUES (?, ?)`,
        [key, String(Date.now())]
    );
}

function close() {

    return new Promise((resolve, reject) => {

        db.close(err => {

            if (err) reject(err);
            else resolve();
        });
    });
}

module.exports = {
    db,
    run,
    get,
    all,
    init,
    close
};
