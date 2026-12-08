const path = require("path");
const fs = require("fs");
const os = require("os");

const FONT_DIR = path.join(__dirname, "../assets/fonts");
const FONTCONFIG_FILE = path.join(
    os.tmpdir(),
    "automode-fonts.conf"
);

if (!fs.existsSync(FONTCONFIG_FILE)) {
    fs.writeFileSync(
        FONTCONFIG_FILE,
        `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>${FONT_DIR.replace(/\\/g, "/")}</dir>
  <cachedir>${path.join(os.tmpdir(), "fontconfig-cache").replace(/\\/g, "/")}</cachedir>
  <match target="pattern">
    <test qual="any" name="family">
      <string>sans-serif</string>
    </test>
    <edit name="family" mode="assign" binding="same">
      <string>Arial</string>
    </edit>
  </match>
</fontconfig>`
    );
}

process.env.FONTCONFIG_FILE =
    process.env.FONTCONFIG_FILE ||
    FONTCONFIG_FILE;

process.env.FONTCONFIG_PATH =
    process.env.FONTCONFIG_PATH ||
    FONT_DIR;

const sharp = require("sharp");

const archetypes = require("../Utils/archetypes");
const { FOOTER } = require("../Utils/embedStyle");
const { normalizeFriendlyScore } = require("../Utils/matchScore");

const {
    buildCrestUrl,
    getCrestUrl
} = require("./crests");
const {
    saves: saveCount
} = require("../Utils/apiStats");
const {
    enrichPlayerStats,
    hasAnyEventAggregateData
} = require("../Utils/matchEvents");

const TEMPLATE_PATH = path.join(
    __dirname,
    "../assets/automode-infographic.png"
);

const WIDTH = 1920;
const HEIGHT = 1080;
const RECENT_WIDTH = 1920;
const RECENT_HEIGHT = 2300;
const BADGE_SIZE = 128;

let fontCss;

const FONT_CANDIDATES = [
    {
        family: "AutomodeUI",
        weight: "400 900",
        paths: [
            path.join(FONT_DIR, "arial.ttf"),
            "C:/Windows/Fonts/segoeui.ttf",
            "C:/Windows/Fonts/arial.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf"
        ]
    }
];

function getFontCss() {

    if (fontCss) {
        return fontCss;
    }

    const faces =
        FONT_CANDIDATES
            .map(font => {

                const fontPath =
                    font.paths.find(candidate =>
                        fs.existsSync(candidate)
                    );

                if (!fontPath) {
                    return "";
                }

                const data =
                    fs.readFileSync(fontPath)
                        .toString("base64");

                return (
                    "@font-face{" +
                    `font-family:'${font.family}';` +
                    `font-weight:${font.weight};` +
                    "font-style:normal;" +
                    "src:url('data:font/truetype;base64," +
                    data +
                    "') format('truetype');" +
                    "}"
                );
            })
            .join("");

    fontCss =
        faces +
        "text{" +
        "font-family:'AutomodeUI','DejaVu Sans','Liberation Sans',Arial,sans;" +
        "dominant-baseline:alphabetic;" +
        "}";

    return fontCss;
}

function escapeXml(value) {

    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

function truncate(value, maxLength) {

    const text = String(value ?? "");

    if (text.length <= maxLength) {
        return text;
    }

    return `${text.slice(0, maxLength - 1)}\u2026`;
}

function toNumber(value) {
    const parsed = Number(value || 0);
    return Number.isFinite(parsed) ? parsed : 0;
}

function percent(made, attempts) {

    const madeNumber = toNumber(made);
    const attemptNumber = toNumber(attempts);

    if (!attemptNumber) {
        return 0;
    }

    return Math.round(
        (madeNumber / attemptNumber) * 100
    );
}

function formatMatchType(value) {

    return String(value || "Match")
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .replace(/\b\w/g, char => char.toUpperCase());
}

function titleCase(value) {

    return String(value || "")
        .replace(/\b\w/g, char => char.toUpperCase());
}

function formatDate(timestamp) {
    const value = Number(timestamp);
    if (!Number.isFinite(value) || value <= 0) return "Date TBC";
    return new Date(value * 1000)
        .toLocaleDateString("en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long"
        });
}

function getInitials(name) {

    return String(name || "?")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(part => part[0])
        .join("")
        .toUpperCase();
}

function getMinutesPlayed(players) {

    const seconds =
        Math.max(
            0,
            ...Object.values(players || {})
                .map(player => toNumber(player.secondsPlayed))
        );

    if (!seconds) {
        return null;
    }

    return Math.round(seconds / 60);
}

function buildRows(players) {

    return Object.entries(players || {})
        .sort(([, a], [, b]) =>
            toNumber(b.rating) - toNumber(a.rating)
        )
        .map(([, rawPlayer]) => {

            const player =
                enrichPlayerStats(rawPlayer);
            const isMotm = String(player.mom ?? "") === "1";
            const position = player.pos || player.position || player.positionName || player.favoritePosition || "Player";

            const hasPassData = rawPlayer.passattempts != null || rawPlayer.passesmade != null;
            const hasTackleData = rawPlayer.tackleattempts != null || rawPlayer.tacklesmade != null;
            const passes = hasPassData
                ? `${player.passesmade || 0}/${player.passattempts || 0}`
                : "—";

            const tackles = hasTackleData
                ? `${player.tacklesmade || 0}/${player.tackleattempts || 0}`
                : "—";

            const badges = [
                isMotm ? "MOTM" : ""
            ].filter(Boolean);

            return {
                name: player.playername || "Player",
                motm: isMotm,
                badges: badges.join(" "),
                position: titleCase(position),
                archetype: player.archetype || archetypes[String(player.archetypeid)] || "—",
                rating: player.rating || "0.0",
                goals: player.goals || "0",
                shots: player.shots || "0",
                assists: player.assists || "0",
                keypasses: player.keypasses ?? player.keyPasses ?? "—",
                passAccuracy: percent(player.passesmade, player.passattempts),
                passAttempts: String(player.passattempts || 0),
                minutes: toNumber(player.secondsPlayed) ? String(Math.round(toNumber(player.secondsPlayed) / 60)) : "—",
                secondAssists: String(player.secondassists || player.secondAssists || 0),
                passes,
                tackles,
                tackleAccuracy: percent(player.tacklesmade, player.tackleattempts),
                tackleAttempts: String(player.tackleattempts || 0),
                hasPassData,
                hasTackleData,
                dribbles: String(player.dribbles || 0),
                interceptions: String(player.interceptions || 0),
                saves: String(saveCount(player))
            };
        });
}

function text(x, y, value, options = {}) {

    const {
        size = 28,
        weight = 500,
        fill = "#ffffff",
        anchor = "start",
        opacity = 1
    } = options;

    return (
        `<text x="${x}" y="${y}" ` +
        `font-size="${size}" font-weight="${weight}" ` +
        `fill="${fill}" text-anchor="${anchor}" opacity="${opacity}">` +
        `${escapeXml(value)}</text>`
    );
}

function rowText(x, y, value, width, options = {}) {

    return text(
        x,
        y,
        truncate(value, width),
        options
    );
}

function buildSvg(match, ourClubId, home, away, badgeStatus = {}) {
    const homeId = String(home.clubId);
    const awayId = String(away.clubId);
    const homePlayers = match.players?.[homeId] || {};
    const awayPlayers = match.players?.[awayId] || {};
    const players = match.players?.[String(ourClubId)] || {};
    const rows = buildRows(players);
    const mvp = rows.find(row => row.motm) || rows[0] || null;
    const minutes = getMinutesPlayed(players);
    const homeName = home.details?.name || "Home";
    const awayName = away.details?.name || "Away";
    const matchType = readMatchType(match, ourClubId);
    const outcomeColor = Number(home.goals) > Number(away.goals) ? "#21df9a" : Number(home.goals) < Number(away.goals) ? "#ff5474" : "#c7d5ee";
    const roleOf = value => {
        const pos = String(value || "").toUpperCase();
        if (/GK|KEEP/.test(pos)) return "GK";
        if (/CB|LB|RB|LWB|RWB|DEF/.test(pos)) return "DEF";
        if (/CDM|CM|CAM|LM|RM|MID|MDF/.test(pos)) return "MDF";
        if (/ST|CF|LW|RW|ATT|FOR/.test(pos)) return "ATT";
        return "MDF";
    };
    const totals = roster => {
        const result = { shots: 0, passes: 0, passAttempts: 0, dribbles: 0, possession: 0, tackles: 0, interceptions: 0, blocks: 0, saves: 0 };
        for (const raw of Object.values(roster)) {
            const p = enrichPlayerStats(raw);
            result.shots += toNumber(p.shots);
            result.passes += toNumber(p.passesmade);
            result.passAttempts += toNumber(p.passattempts);
            result.dribbles += toNumber(p.dribbles);
            result.possession += toNumber(p.possessionwon || p.possessionswon || p.posswon);
            result.tackles += toNumber(p.tacklesmade);
            result.interceptions += toNumber(p.interceptions);
            result.blocks += toNumber(p.blocks);
            result.saves += toNumber(saveCount(p));
        }
        result.accuracy = result.passAttempts ? Math.round(result.passes / result.passAttempts * 1000) / 10 : 0;
        return result;
    };
    const homeStats = totals(homePlayers);
    const awayStats = totals(awayPlayers);
    const stats = [["SHOTS", homeStats.shots, awayStats.shots], ["PASSES", homeStats.passes, awayStats.passes], ["PASS ACCURACY", `${homeStats.accuracy}%`, `${awayStats.accuracy}%`], ["DRIBBLES", homeStats.dribbles, awayStats.dribbles], ["POSSESSION WON", homeStats.possession, awayStats.possession], ["TACKLES", homeStats.tackles, awayStats.tackles], ["INTERCEPTIONS", homeStats.interceptions, awayStats.interceptions], ["BLOCKS", homeStats.blocks, awayStats.blocks], ["SAVES", homeStats.saves, awayStats.saves]]
        .filter(([, left, right]) => (Number.parseFloat(String(left).replace(/[^\d.-]/g, "")) || 0) + (Number.parseFloat(String(right).replace(/[^\d.-]/g, "")) || 0) > 0);
    const positions = ["ATT", "MDF", "DEF", "GK"];
    const colors = { ATT: "#ff5474", MDF: "#21df9a", DEF: "#5591ff", GK: "#a58bff" };
    const grouped = positions.map(group => ({ group, rows: rows.filter(row => roleOf(row.position) === group) })).filter(group => group.rows.length);
    const header = [
        `<rect width="${WIDTH}" height="${HEIGHT}" fill="rgba(2,8,18,.35)"/>`,
        `<rect x="0" y="0" width="${WIDTH}" height="9" fill="#29c9ff"/>`,
        `<rect x="55" y="330" width="590" height="670" rx="12" fill="rgba(4,12,25,.9)" stroke="#29c9ff" stroke-opacity=".6" stroke-width="2"/>`,
        `<rect x="665" y="330" width="1200" height="670" rx="12" fill="rgba(4,12,25,.9)" stroke="#29c9ff" stroke-opacity=".6" stroke-width="2"/>`,
        `<rect x="55" y="330" width="590" height="7" fill="#29c9ff"/>`, `<rect x="665" y="330" width="1200" height="7" fill="#29c9ff"/>`,
        text(960, 53, `${formatMatchType(matchType).toUpperCase()}  ·  MATCH REPORT`, { size: 29, weight: 900, anchor: "middle", fill: "#d8e8fa" }),
        text(960, 88, `${formatDate(match.timestamp)}  ·  ${minutes ? `${minutes} MIN` : "FULL TIME"}  ·  ${home.details?.stadName || away.details?.stadName || "CLUB STADIUM"}`, { size: 21, weight: 750, anchor: "middle", fill: "#afc1d6" }),
        text(630, 193, homeName, { size: 46, weight: 900, anchor: "end" }),
        rowText(1290, 193, awayName, 13, { size: 46, weight: 900 }),
        `<circle cx="220" cy="175" r="70" fill="rgba(3,12,25,.55)" stroke="#21df9a" stroke-opacity=".8" stroke-width="3"/>`,
        `<circle cx="1700" cy="175" r="70" fill="rgba(3,12,25,.55)" stroke="#5591ff" stroke-opacity=".8" stroke-width="3"/>`,
        !badgeStatus.home ? text(220, 187, getInitials(homeName), { size: 34, weight: 950, anchor: "middle", fill: "#21df9a" }) : "",
        !badgeStatus.away ? text(1700, 187, getInitials(awayName), { size: 34, weight: 950, anchor: "middle", fill: "#8fb2ff" }) : "",
        text(790, 209, String(home.goals || 0), { size: 112, weight: 950, anchor: "middle" }),
        text(960, 203, "–", { size: 80, weight: 850, anchor: "middle", fill: "#29c9ff" }),
        text(1130, 209, String(away.goals || 0), { size: 112, weight: 950, anchor: "middle" }),
        `<rect x="810" y="232" width="300" height="45" rx="8" fill="${outcomeColor}"/>`,
        text(960, 263, Number(home.goals) > Number(away.goals) ? "VICTORY" : Number(home.goals) < Number(away.goals) ? "DEFEAT" : "DRAW", { size: 25, weight: 950, anchor: "middle", fill: "#06111f" }),
        text(350, 291, `${Object.keys(homePlayers).length} PLAYERS  ·  SR ${home.details?.skillRating || "—"}`, { size: 18, weight: 800, anchor: "middle", fill: "#21df9a" }),
        text(1570, 291, `${Object.keys(awayPlayers).length} PLAYERS  ·  SR ${away.details?.skillRating || "—"}`, { size: 18, weight: 800, anchor: "middle", fill: "#a9bbd4" }),
        text(85, 386, "TEAM STATS", { size: 34, weight: 950 }),
        `<circle cx="360" cy="375" r="7" fill="#21df9a"/>`, text(377, 383, truncate(homeName, 14), { size: 14, weight: 800, fill: "#dce7f5" }),
        `<circle cx="520" cy="375" r="7" fill="#c9d2df"/>`, text(537, 383, truncate(awayName, 12), { size: 14, weight: 800, fill: "#dce7f5" }),
        text(700, 386, "PLAYER PERFORMANCE", { size: 34, weight: 950 })
    ];
    const statLines = stats.flatMap(([label, leftValue, rightValue], index) => {
        const y = 444 + index * 59;
        const leftTotal = Math.max(0, Number.parseFloat(String(leftValue).replace(/[^\d.-]/g, "")) || 0);
        const rightTotal = Math.max(0, Number.parseFloat(String(rightValue).replace(/[^\d.-]/g, "")) || 0);
        const total = leftTotal + rightTotal;
        const fullWidth = 388;
        const leftWidth = total ? fullWidth * leftTotal / total : 0;
        const rightWidth = total ? fullWidth - leftWidth : 0;
        return [
            `<line x1="78" y1="${y + 31}" x2="622" y2="${y + 31}" stroke="rgba(54,190,239,.35)" stroke-width="2"/>`,
            text(82, y + 18, String(leftValue), { size: 24, weight: 900, fill: "#21df9a" }),
            text(350, y - 12, label, { size: 15, weight: 850, anchor: "middle", fill: "#becbe0" }),
            text(617, y + 18, String(rightValue), { size: 24, weight: 900, anchor: "end" }),
            `<rect x="166" y="${y + 8}" width="${fullWidth}" height="9" rx="4.5" fill="#111b2b"/>`,
            total ? `<rect x="166" y="${y + 8}" width="${leftWidth}" height="9" rx="4.5" fill="#21df9a"/>` : "",
            total ? `<rect x="${166 + leftWidth}" y="${y + 8}" width="${rightWidth}" height="9" rx="4.5" fill="#c9d2df"/>` : "",
            total && leftWidth > 0 && rightWidth > 0 ? `<line x1="${166 + leftWidth}" y1="${y + 6}" x2="${166 + leftWidth}" y2="${y + 19}" stroke="#07101c" stroke-width="2"/>` : ""
        ];
    });
    const hasValue = key => rows.some(row => (Number.parseFloat(String(row[key] ?? "").replace(/[^\d.-]/g, "")) || 0) > 0);
    const statColumns = [
        { label: "G", key: "goals" },
        { label: "A", key: "assists" },
        { label: "SHT", key: "shots" },
        ...(hasValue("passAttempts") ? [{ label: "PASS", key: "passes" }, { label: "PASS%", key: "passAccuracy" }] : []),
        ...(hasValue("minutes") ? [{ label: "MIN", key: "minutes" }] : []),
        ...(hasValue("keypasses") ? [{ label: "KP", key: "keypasses" }] : []),
        ...(hasValue("tackleAttempts") || hasValue("tackles") ? [{ label: "TKL", key: "tackles" }, { label: "TKL%", key: "tackleAccuracy" }] : []),
        ...(hasValue("interceptions") ? [{ label: "INT", key: "interceptions" }] : []),
        { label: "SAV", key: "saves" },
        { label: "RTG", key: "rating" }
    ];
    const statsStart = 1084;
    const statsEnd = 1790;
    const statX = index => statColumns.length === 1 ? statsStart : statsStart + index * (statsEnd - statsStart) / (statColumns.length - 1);
    const tableHeaders = [["PLAYER", 724, "start"], ["ARCHETYPE", 910, "middle"], ["POS", 1007, "middle"], ...statColumns.map((column, index) => [column.label, statX(index), "middle"])];
    const table = [
        ...tableHeaders.map(([label, x, anchor]) => text(x, 421, label, { size: 17, weight: 900, anchor, fill: "#c7d5e7" })),
        `<line x1="690" y1="434" x2="1840" y2="434" stroke="#3a5167" stroke-width="2"/>`
    ];
    // Keep every player returned by EA in the graphic. A fixed top-11 cut
    // dropped the goalkeeper whenever their rating ranked below the outfield.
    const sectionCount = grouped.length;
    const availableRowsHeight = 960 - 460 - sectionCount * 25;
    const rowStep = rows.length
        ? Math.max(21, Math.min(34, availableRowsHeight / rows.length))
        : 34;
    const headingStep = Math.max(21, Math.min(29, rowStep));
    const compact = rowStep < 30;
    let rowY = 460;
    for (const section of grouped) {
        const c = colors[section.group];
        table.push(`<rect x="680" y="${rowY - headingStep + 4}" width="1170" height="${headingStep - 2}" rx="5" fill="${c}" fill-opacity=".2" stroke="${c}" stroke-width="2"/>`, text(698, rowY - 3, ({ ATT: "ATTACKERS", MDF: "MIDFIELDERS", DEF: "DEFENDERS", GK: "GOALKEEPERS" })[section.group], { size: compact ? 14 : 17, weight: 950, fill: c }));
        rowY += headingStep;
        for (const [index, row] of section.rows.entries()) {
            const active = row.motm || row === mvp;
            const rowHeight = Math.max(18, rowStep - 3);
            const fontSize = compact ? 13 : 16;
            table.push(`<rect x="680" y="${rowY - rowHeight + 4}" width="1170" height="${rowHeight}" fill="${active ? "rgba(255,207,82,.16)" : index % 2 ? "rgba(13,27,44,.76)" : "rgba(3,10,20,.65)"}" ${active ? 'stroke="#ffcf52" stroke-width="2"' : ""}/>`);
            table.push(`<rect x="696" y="${rowY - (compact ? 15 : 17)}" width="48" height="${compact ? 16 : 20}" rx="5" fill="${c}"/>`, text(720, rowY - 2, section.group, { size: compact ? 10 : 12, weight: 950, anchor: "middle", fill: "#07101c" }));
            table.push(
                rowText(758, rowY, `${active ? "★ " : ""}${row.name}`, 14, { size: compact ? 12 : 15, weight: active ? 900 : 750, fill: active ? "#ffcf52" : "#f5f8ff" }),
                rowText(870, rowY, row.archetype || "—", 15, { size: compact ? 9 : 11, weight: 750, fill: "#65d9ff" }),
                text(1007, rowY, truncate(row.position || "—", 7), { size: compact ? 10 : 12, weight: 800, anchor: "middle", fill: "#c7d5e7" })
            );
            statColumns.forEach((column, i) => {
                const value = column.key === "saves" && roleOf(row.position) !== "GK" ? "—"
                    : column.key === "passes" ? row.passes
                    : column.key === "passAccuracy" ? (row.hasPassData ? `${row.passAccuracy}%` : "—")
                        : column.key === "tackles" ? (row.hasTackleData ? row.tackles : "—")
                                : column.key === "tackleAccuracy" ? (row.hasTackleData ? `${row.tackleAccuracy}%` : "—")
                            : row[column.key];
                table.push(text(statX(i), rowY, String(value ?? "—"), { size: compact ? 12 : 15, weight: column.key === "rating" ? 900 : 750, anchor: "middle", fill: column.key === "rating" ? (active ? "#ffcf52" : "#8bdcff") : "#f3f6fb" }));
            });
            rowY += rowStep;
        }
    }
    if (mvp) {
        table.push(text(700, 974, `★ MATCH MVP  ${mvp.name}  ·  ${mvp.rating} RTG  ·  ${mvp.goals} G  ·  ${mvp.assists} A`, { size: 19, weight: 900, fill: "#ffcf52" }));
    }
    const brand = String(process.env.BOT_BRAND || "FC VALENZA").toUpperCase();
    const footer = [
        `<rect x="0" y="1030" width="${WIDTH}" height="50" fill="rgba(5,12,25,.88)"/>`,
        text(960, 1064, `${brand}  ·  MATCHDAY`, { size: 24, weight: 900, anchor: "middle", fill: "#d5e0f1" })
    ];

    return Buffer.from(
        `<svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">` +
        `<style>${getFontCss()}</style>` +
        header.join("") +
        statLines.join("") +
        table.join("") +
        footer.join("") +
        "</svg>"
    );
}

async function fetchBadgeInput(crestAssetId, left, top, size = BADGE_SIZE) {

    const url = /^https?:\/\//i.test(String(crestAssetId || ""))
        ? String(crestAssetId)
        : buildCrestUrl(crestAssetId);

    if (!url) {
        return null;
    }

    const controller = new AbortController();
    const timeout =
        setTimeout(
            () => controller.abort(),
            7000
        );

    try {

        const res =
            await fetch(
                url,
                {
                    signal: controller.signal
                }
            );

        if (!res.ok) {
            return null;
        }

        const arrayBuffer =
            await res.arrayBuffer();

        const raw =
            Buffer.from(arrayBuffer);

        const badge = await sharp(raw)
            .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
            .png()
            .toBuffer();

        return {
            input: badge,
            left,
            top
        };

    } catch {
        return null;
    } finally {
        clearTimeout(timeout);
    }
}

async function generateMatchInfographic(match, ourClubId) {

    match = normalizeFriendlyScore(match, ourClubId);

    const clubsObj = match.clubs || {};
    const clubIds = Object.keys(clubsObj);

    if (clubIds.length < 2) {
        return null;
    }

    const ourId = String(ourClubId || clubIds[0]);

    // Render with our club on the LEFT (home).
    const oppId = clubIds.find(id => id !== ourId) || clubIds[1];

    const home = {
        clubId: ourId,
        ...clubsObj[ourId]
    };

    const away = {
        clubId: oppId,
        ...clubsObj[oppId]
    };

    const [homeCrest, awayCrest] = await Promise.all([
        home.details?.customKit?.crestAssetId || getCrestUrl(home.clubId).catch(() => null),
        away.details?.customKit?.crestAssetId || getCrestUrl(away.clubId).catch(() => null)
    ]);

    const badgeInputs =
        (await Promise.all([
            fetchBadgeInput(homeCrest, 220 - Math.floor(BADGE_SIZE / 2), 175 - Math.floor(BADGE_SIZE / 2)),
            fetchBadgeInput(
                awayCrest,
                1700 - Math.floor(BADGE_SIZE / 2),
                175 - Math.floor(BADGE_SIZE / 2)
            )
        ]))
            .filter(Boolean);

    const overlay = buildSvg(match, ourId, home, away, {
        home: badgeInputs.some(item => item.left === 220 - Math.floor(BADGE_SIZE / 2)),
        away: badgeInputs.some(item => item.left === 1700 - Math.floor(BADGE_SIZE / 2))
    });

    return sharp(TEMPLATE_PATH)
        .resize(WIDTH, HEIGHT, { fit: "cover" })
        .blur(2)
        .modulate({ brightness: 0.68, saturation: 0.92 })
        .composite([
            {
                input: overlay,
                top: 0,
                left: 0
            },
            ...badgeInputs
        ])
        .png()
        .toBuffer();
}

function readMatchType(match, ourClubId) {
    const raw = [
        match?.matchType,
        match?.matchtype,
        match?.clubs?.[String(ourClubId)]?.matchType,
        match?.clubs?.[String(ourClubId)]?.matchtype
    ].find(value => /[a-z]/i.test(String(value || "")));
    const value = String(raw || "").toLowerCase();
    if (value.includes("friendly")) return "Friendly";
    if (value.includes("playoff")) return "Playoff";
    if (value.includes("league")) return "League";
    if (value.includes("cup")) return "Cup";
    return "Club match";
}

function summarizeContributors(players, stat) {
    const list = Object.entries(players || {})
        .map(([id, raw]) => {
            const player = enrichPlayerStats(raw);
            return { name: player.playername || id, value: toNumber(player[stat]) };
        })
        .filter(player => player.value > 0)
        .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
    if (!list.length) return "—";
    return list.map(player => `${player.name}${player.value > 1 ? ` ×${player.value}` : ""}`).join(" · ");
}

async function generateRecentMatchesInfographic(matches, ourClubId, clubName = "Our Club", sourceLabel = "MATCHES") {
    const clubId = String(ourClubId);
    const validMatches = (matches || [])
        .map(match => normalizeFriendlyScore(match, clubId))
        .filter(match => Object.keys(match?.clubs || {}).length >= 2 && match.clubs?.[clubId])
        .slice(0, 5);
    if (!validMatches.length) return null;

    let wins = 0, draws = 0, losses = 0, goalsFor = 0, goalsAgainst = 0;
    for (const match of validMatches) {
        const our = match.clubs[clubId];
        const opponent = Object.entries(match.clubs).find(([id]) => id !== clubId)?.[1];
        const gf = toNumber(our.goals), ga = toNumber(opponent?.goals);
        goalsFor += gf; goalsAgainst += ga;
        if (gf > ga) wins++;
        else if (gf < ga) losses++;
        else draws++;
    }

    const lines = [
        `<rect width="${RECENT_WIDTH}" height="${RECENT_HEIGHT}" fill="rgba(2,8,18,.34)"/>`,
        `<rect x="0" y="0" width="${RECENT_WIDTH}" height="8" fill="#29c9ff"/>`,
        `<rect x="55" y="160" width="1810" height="2085" rx="14" fill="rgba(3,11,23,.82)" stroke="rgba(41,201,255,.72)" stroke-width="2"/>`,
        `<rect x="55" y="160" width="1810" height="6" fill="#29c9ff"/>`,
        text(960, 57, `${truncate(clubName, 22).toUpperCase()}  ·  LAST ${validMatches.length} MATCHES`, { size: 31, weight: 950, anchor: "middle", fill: "#d8e8fa" }),
        text(960, 112, `${String(sourceLabel).toUpperCase()}   ·   ${wins}W  ${draws}D  ${losses}L   ·   ${goalsFor} FOR / ${goalsAgainst} AGAINST`, { size: 23, weight: 800, anchor: "middle", fill: "#b9c9de" })
    ];

    const savedClubBadge = validMatches
        .map(match => match.clubs?.[clubId]?.details?.customKit?.crestAssetId)
        .find(Boolean);
    const clubBadge = savedClubBadge || await getCrestUrl(clubId).catch(() => null);
    const badgeInputs = [];
    const ownBadge = await fetchBadgeInput(clubBadge, 78, 24, 100);
    if (ownBadge) badgeInputs.push(ownBadge);
    else lines.push(`<circle cx="128" cy="74" r="48" fill="rgba(3,12,25,.72)" stroke="#29c9ff" stroke-width="3"/>`, text(128, 83, getInitials(clubName), { size: 28, weight: 950, anchor: "middle", fill: "#29c9ff" }));

    const rowHeight = 410;
    for (const [index, match] of validMatches.entries()) {
        const y = 176 + index * rowHeight;
        const our = match.clubs[clubId];
        const [opponentId, opponent] = Object.entries(match.clubs).find(([id]) => id !== clubId) || [null, null];
        if (!opponent) continue;
        const players = match.players?.[clubId] || {};
        const roster = Object.entries(players).map(([id, raw]) => ({
            id,
            player: enrichPlayerStats(raw)
        }));
        const mvp = roster.find(item => String(item.player.mom ?? "") === "1") || roster
            .filter(item => toNumber(item.player.rating) > 0)
            .sort((a, b) => toNumber(b.player.rating) - toNumber(a.player.rating))[0] || null;
        const ourGoals = toNumber(our.goals), opponentGoals = toNumber(opponent.goals);
        const resultColor = ourGoals > opponentGoals ? "#21df9a" : ourGoals < opponentGoals ? "#ff5474" : "#c8d3e2";
        const opponentName = opponent.details?.name || "Opposition";
        const ourName = our.details?.name || clubName;
        const opponentPlayers = match.players?.[String(opponentId)] || {};
        const yTop = y + 8;
        lines.push(
            `<rect x="75" y="${yTop}" width="1770" height="390" rx="9" fill="${index % 2 ? "rgba(14,27,45,.72)" : "rgba(4,13,26,.78)"}" stroke="rgba(78,110,145,.46)" stroke-width="1.5"/>`,
            `<rect x="75" y="${yTop}" width="8" height="390" rx="3" fill="${resultColor}"/>`,
            text(110, yTop + 48, `${String(index + 1).padStart(2, "0")}  ·  ${readMatchType(match, clubId).toUpperCase()}  ·  ${formatDate(match.timestamp).toUpperCase()}`, { size: 24, weight: 850, fill: "#aebfd4" }),
            rowText(200, yTop + 148, ourName, 24, { size: 42, weight: 900, anchor: "start" }),
            text(850, yTop + 160, String(ourGoals), { size: 84, weight: 950, anchor: "middle", fill: resultColor }),
            text(960, yTop + 154, "–", { size: 72, weight: 800, anchor: "middle", fill: "#29c9ff" }),
            text(1070, yTop + 160, String(opponentGoals), { size: 84, weight: 950, anchor: "middle", fill: "#f4f7fc" }),
            rowText(1170, yTop + 148, opponentName, 24, { size: 42, weight: 900, anchor: "start" }),
            `<line x1="102" y1="${yTop + 205}" x2="1815" y2="${yTop + 205}" stroke="rgba(57,91,127,.48)" stroke-width="1"/>`,
            `<line x1="960" y1="${yTop + 220}" x2="960" y2="${yTop + 372}" stroke="rgba(57,91,127,.56)" stroke-width="1"/>`,
            rowText(110, yTop + 265, `MATCH MVP  ·  ${mvp?.player.playername || "Not recorded"}${mvp ? `  ·  ${toNumber(mvp.player.rating).toFixed(1)} RTG` : ""}`, 68, { size: 25, weight: 900, fill: "#ffcf52" }),
            text(110, yTop + 310, "GOALS", { size: 21, weight: 950, fill: "#ff7188" }),
            rowText(240, yTop + 310, summarizeContributors(players, "goals"), 54, { size: 22, weight: 750, fill: "#f2f5fa" }),
            text(110, yTop + 360, "ASSISTS", { size: 21, weight: 950, fill: "#29c9ff" }),
            rowText(240, yTop + 360, summarizeContributors(players, "assists"), 54, { size: 22, weight: 750, fill: "#d8e8fa" }),
            text(1000, yTop + 265, "OPPOSITION", { size: 25, weight: 900, fill: "#b9c9de" }),
            text(1000, yTop + 310, "GOALS", { size: 21, weight: 950, fill: "#ff7188" }),
            rowText(1130, yTop + 310, summarizeContributors(opponentPlayers, "goals"), 48, { size: 22, weight: 750, fill: "#f2f5fa" }),
            text(1000, yTop + 360, "ASSISTS", { size: 21, weight: 950, fill: "#29c9ff" }),
            rowText(1130, yTop + 360, summarizeContributors(opponentPlayers, "assists"), 48, { size: 22, weight: 750, fill: "#d8e8fa" })
        );

        const badgeId = opponent.details?.customKit?.crestAssetId;
        const badgeUrl = badgeId || (opponentId ? await getCrestUrl(opponentId).catch(() => null) : null);
        const badge = await fetchBadgeInput(badgeUrl, 1760, yTop + 112, 84);
        if (badge) badgeInputs.push(badge);
        else lines.push(`<circle cx="1802" cy="${yTop + 154}" r="40" fill="rgba(3,12,25,.72)" stroke="#7e93af" stroke-width="2"/>`, text(1802, yTop + 162, getInitials(opponentName), { size: 23, weight: 900, anchor: "middle", fill: "#b9c9de" }));
    }

    const brand = String(process.env.BOT_BRAND || "FC VALENZA").toUpperCase();
    lines.push(text(960, 2280, `${brand}  ·  RECENT FORM`, { size: 23, weight: 900, anchor: "middle", fill: "#d5e0f1" }));
    const svg = Buffer.from(`<svg width="${RECENT_WIDTH}" height="${RECENT_HEIGHT}" viewBox="0 0 ${RECENT_WIDTH} ${RECENT_HEIGHT}" xmlns="http://www.w3.org/2000/svg"><style>${getFontCss()}</style>${lines.join("")}</svg>`);
    return sharp(TEMPLATE_PATH)
        .resize(RECENT_WIDTH, RECENT_HEIGHT, { fit: "cover" })
        .blur(2)
        .modulate({ brightness: 0.62, saturation: 0.9 })
        .composite([{ input: svg }, ...badgeInputs])
        .png()
        .toBuffer();
}

module.exports = {
    generateMatchInfographic,
    generateRecentMatchesInfographic
};
