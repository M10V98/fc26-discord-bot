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

    return Number(value || 0);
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

    return new Date(Number(timestamp) * 1000)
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
        .slice(0, 11)
        .map(([, rawPlayer]) => {

            const player =
                enrichPlayerStats(rawPlayer);

            const passes =
                `${player.passesmade || 0} / ${player.passattempts || 0} ` +
                `(${percent(player.passesmade, player.passattempts)}%)`;

            const tackles =
                `${player.tacklesmade || 0} / ${player.tackleattempts || 0} ` +
                `(${percent(player.tacklesmade, player.tackleattempts)}%)`;

            const badges = [
                player.mom === "1" ? "MOTM" : ""
            ].filter(Boolean);

            return {
                name: player.playername || "Player",
                motm: player.mom === "1",
                badges: badges.join(" "),
                position:
                    `${titleCase(player.pos || "Player")} ` +
                    `${archetypes[player.archetypeid] || ""}`.trim(),
                rating: player.rating || "0.0",
                goals: player.goals || "0",
                shots: player.shots || "0",
                assists: player.assists || "0",
                keypasses: player.keypasses || player.keyPasses || "0",
                passAccuracy: percent(player.passesmade, player.passattempts),
                secondAssists: String(player.secondassists || player.secondAssists || 0),
                passes,
                tackles,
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
    const matchType = match.clubs?.[String(ourClubId)]?.matchType || home.matchType || "Match";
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
    const stats = [["SHOTS", homeStats.shots, awayStats.shots], ["PASSES", homeStats.passes, awayStats.passes], ["PASS ACCURACY", `${homeStats.accuracy}%`, `${awayStats.accuracy}%`], ["DRIBBLES", homeStats.dribbles, awayStats.dribbles], ["POSSESSION WON", homeStats.possession, awayStats.possession], ["TACKLES", homeStats.tackles, awayStats.tackles], ["INTERCEPTIONS", homeStats.interceptions, awayStats.interceptions], ["BLOCKS", homeStats.blocks, awayStats.blocks], ["SAVES", homeStats.saves, awayStats.saves]];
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
        text(1290, 193, awayName, { size: 46, weight: 900 }),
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
        const max = Math.max(Number(String(leftValue).replace(/[^\d.]/g, "")) || 0, Number(String(rightValue).replace(/[^\d.]/g, "")) || 0, 1);
        const leftRatio = (Number(String(leftValue).replace(/[^\d.]/g, "")) || 0) / max;
        const rightRatio = (Number(String(rightValue).replace(/[^\d.]/g, "")) || 0) / max;
        return [
            `<line x1="78" y1="${y + 31}" x2="622" y2="${y + 31}" stroke="rgba(54,190,239,.35)" stroke-width="2"/>`,
            text(82, y + 18, String(leftValue), { size: 24, weight: 900, fill: "#21df9a" }),
            text(350, y - 12, label, { size: 15, weight: 850, anchor: "middle", fill: "#becbe0" }),
            text(617, y + 18, String(rightValue), { size: 24, weight: 900, anchor: "end" }),
            `<rect x="166" y="${y + 8}" width="160" height="8" rx="4" fill="#111b2b"/>`,
            `<rect x="166" y="${y + 8}" width="${Math.max(2, 160 * leftRatio)}" height="8" rx="4" fill="#21df9a"/>`,
            `<rect x="394" y="${y + 8}" width="160" height="8" rx="4" fill="#111b2b"/>`,
            `<rect x="394" y="${y + 8}" width="${Math.max(2, 160 * rightRatio)}" height="8" rx="4" fill="#c9d2df"/>`
        ];
    });
    const tableHeaders = [["PLAYER", 724, "start"], ["POS", 1007, "middle"], ["G", 1084, "middle"], ["A", 1142, "middle"], ["SHT", 1210, "middle"], ["KP", 1278, "middle"], ["PASS", 1370, "middle"], ["PASS%", 1464, "middle"], ["TKL", 1545, "middle"], ["INT", 1622, "middle"], ["SAV", 1694, "middle"], ["RTG", 1790, "middle"]];
    const table = [
        ...tableHeaders.map(([label, x, anchor]) => text(x, 421, label, { size: 17, weight: 900, anchor, fill: "#c7d5e7" })),
        `<line x1="690" y1="434" x2="1840" y2="434" stroke="#3a5167" stroke-width="2"/>`
    ];
    let rowY = 460;
    for (const section of grouped) {
        const c = colors[section.group];
        table.push(`<rect x="680" y="${rowY - 23}" width="1170" height="27" rx="5" fill="${c}" fill-opacity=".2" stroke="${c}" stroke-width="2"/>`, text(698, rowY - 3, ({ ATT: "ATTACKERS", MDF: "MIDFIELDERS", DEF: "DEFENDERS", GK: "GOALKEEPERS" })[section.group], { size: 17, weight: 950, fill: c }));
        rowY += 29;
        for (const [index, row] of section.rows.entries()) {
            if (rowY > 915) break;
            const active = row.motm || row === mvp;
            table.push(`<rect x="680" y="${rowY - 22}" width="1170" height="27" fill="${active ? "rgba(255,207,82,.16)" : index % 2 ? "rgba(13,27,44,.76)" : "rgba(3,10,20,.65)"}" ${active ? 'stroke="#ffcf52" stroke-width="2"' : ""}/>`);
            table.push(`<rect x="696" y="${rowY - 17}" width="48" height="20" rx="5" fill="${c}"/>`, text(720, rowY - 2, section.group, { size: 12, weight: 950, anchor: "middle", fill: "#07101c" }));
            table.push(rowText(758, rowY, `${active ? "★ " : ""}${row.name}`, 22, { size: 16, weight: active ? 900 : 750, fill: active ? "#ffcf52" : "#f5f8ff" }));
            const values = [row.goals, row.assists, row.shots, row.keypasses, row.passes, `${row.passAccuracy}%`, row.tackles, row.interceptions, row.saves, row.rating];
            const xs = [1084, 1142, 1210, 1278, 1370, 1464, 1545, 1622, 1694, 1790];
            values.forEach((value, i) => table.push(text(xs[i], rowY, String(value), { size: 15, weight: i === 9 ? 900 : 750, anchor: "middle", fill: i === 9 ? (active ? "#ffcf52" : "#8bdcff") : "#f3f6fb" })));
            rowY += 34;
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

async function fetchBadgeInput(crestAssetId, left, top) {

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
            .resize(BADGE_SIZE, BADGE_SIZE, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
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

module.exports = {
    generateMatchInfographic
};
