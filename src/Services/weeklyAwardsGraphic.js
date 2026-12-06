const path = require("path");
const sharp = require("sharp");

const W = 1920, H = 1080;
const COLORS = { ATT: "#ff5474", MDF: "#21df9a", DEF: "#5591ff", GK: "#a58bff" };
const esc = value => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
function label(value) { return `<text x="${value.x}" y="${value.y}" fill="${value.fill || "#f5f8ff"}" font-size="${value.size || 24}" font-weight="${value.weight || 700}" text-anchor="${value.anchor || "start"}">${esc(value.text)}</text>`; }
function panel(x, y, w, h, color = "#29c9ff") { return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="rgba(4,12,25,.91)" stroke="${color}" stroke-opacity=".68" stroke-width="2"/><rect x="${x}" y="${y}" width="${w}" height="6" rx="3" fill="${color}"/>`; }
function score(player) { return player ? Number(player.score || 0).toFixed(1) : "—"; }
function compactName(value, max = 34) {
    const chars = Array.from(String(value || "—"));
    return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : chars.join("");
}
function keyStats(player) {
    if (player.group === "GK") return `SAV ${Number(player.saves || 0)}  ·  CS ${Number(player.cleanSheets || 0)}`;
    if (player.group === "DEF") return `TKL ${Number(player.tackles || 0)}  ·  INT ${Number(player.interceptions || 0)}`;
    if (player.group === "MDF") {
        const passPct = Number(player.passAttempts) > 0 ? Math.max(0, Math.min(100, Math.round(Number(player.passes || 0) / Number(player.passAttempts) * 100))) : null;
        const tacklePct = Number(player.tackleAttempts) > 0 ? Math.max(0, Math.min(100, Math.round(Number(player.tackles || 0) / Number(player.tackleAttempts) * 100))) : null;
        return `PASS ${passPct === null ? "—" : `${passPct}%`}  ·  TKL ${tacklePct === null ? "—" : `${tacklePct}%`}`;
    }
    return `G ${Number(player.goals || 0)}  ·  A ${Number(player.assists || 0)}`;
}

async function buildWeeklyAwardsGraphic(awards, clubName, options = {}) {
    const start = new Date(awards.start).toLocaleDateString("en-GB", { day: "numeric", month: "short" }).toUpperCase();
    const end = new Date(awards.end - 1).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }).toUpperCase();
    const topLeaders = [
        ["TOP GOALSCORER", awards.leaders?.goalscorer, "GOALS", player => player.goals, COLORS.ATT],
        ["TOP ASSISTER", awards.leaders?.assister, "ASSISTS", player => player.assists, "#ffcf52"],
        ["TOP PASSER", awards.leaders?.passer, "PASSES", player => player.passes, COLORS.MDF],
        ["TOP TACKLER", awards.leaders?.tackler, "TACKLES", player => player.tackles, COLORS.DEF]
    ];
    const lines = [
        `<rect width="${W}" height="${H}" fill="rgba(2,8,18,.38)"/>`, `<rect x="0" y="0" width="${W}" height="9" fill="#29c9ff"/>`,
        ...(options.preview ? [`<rect x="1640" y="54" width="185" height="38" rx="19" fill="#10233a" stroke="#29c9ff" stroke-width="2"/>`, label({ x: 1732, y: 80, text: "SAMPLE DATA", size: 18, fill: "#dff7ff", anchor: "middle", weight: 800 })] : []),
        label({ x: 70, y: 96, text: "WEEKLY AWARDS", size: 31, fill: "#29c9ff", weight: 950 }),
        label({ x: 70, y: 174, text: String(clubName || "YOUR CLUB").toUpperCase().slice(0, 22), size: 66, weight: 950 }),
        label({ x: 72, y: 218, text: `${start} – ${end}   ·   ${awards.totalMatches} FRIENDLIES   ·   ${awards.eligibleCount} ELIGIBLE PLAYERS`, size: 22, fill: "#c7d5e7", weight: 800 }),
        ...topLeaders.map(([title, player, valueLabel, getValue, color], index) => {
            const x = 60 + index * 450;
            const value = player ? `${Number(getValue(player) || 0)} ${valueLabel}` : "—";
            return `<rect x="${x}" y="239" width="430" height="76" rx="9" fill="rgba(6,16,30,.46)" stroke="${color}" stroke-opacity=".38" stroke-width="1.5"/><rect x="${x}" y="239" width="4" height="76" rx="2" fill="${color}" fill-opacity=".62"/>${label({ x: x + 17, y: 262, text: title, size: 13, fill: color, weight: 900 })}${label({ x: x + 17, y: 294, text: compactName(player?.name || "No tracked leader", 23), size: 20, fill: "#e7edf6", weight: 800 })}${label({ x: x + 412, y: 294, text: value, size: 16, fill: "#bdc9d9", weight: 800, anchor: "end" })}`;
        }),
        panel(60, 342, 555, 680, "#29c9ff"), panel(640, 342, 1220, 650, "#29c9ff"),
        label({ x: 90, y: 400, text: "PLAYER OF THE WEEK", size: 28, fill: "#ffcf52", weight: 950 }),
        `<rect x="88" y="424" width="500" height="265" rx="9" fill="rgba(255,207,82,.1)" stroke="#ffcf52" stroke-width="2"/>`,
        label({ x: 338, y: 512, text: score(awards.mvp), size: 82, fill: "#ffcf52", weight: 950, anchor: "middle" }),
        label({ x: 338, y: 560, text: compactName(awards.mvp?.name || "No eligible player", 28), size: 29, weight: 900, anchor: "middle" }),
        label({ x: 338, y: 593, text: awards.mvp ? `${awards.mvp.position || awards.mvp.group}  ·  ${awards.mvp.apps} APPS` : "3 appearances required", size: 16, fill: "#d9e2ef", weight: 750, anchor: "middle" }),
        label({ x: 338, y: 625, text: awards.mvp ? `RTG ${Number(awards.mvp.avgRating || 0).toFixed(1)}  ·  ${awards.mvp.goals} G  ·  ${awards.mvp.assists} A` : "", size: 15, fill: "#d9e2ef", weight: 750, anchor: "middle" }),
        label({ x: 338, y: 657, text: Number.isFinite(awards.mvp?.ratingStdDev) ? `RTG SPREAD ${Number(awards.mvp.ratingStdDev).toFixed(2)}` : "", size: 14, fill: "#ffcf52", weight: 800, anchor: "middle" }),
        label({ x: 90, y: 728, text: "POSITION AWARDS", size: 22, fill: "#c7d5e7", weight: 900 })
    ];
    const roleAwards = [["ATT", "ATTACKER OF THE WEEK"], ["MDF", "MIDFIELDER OF THE WEEK"], ["DEF", "DEFENDER OF THE WEEK"], ["GK", "GOALKEEPER OF THE WEEK"]];
    roleAwards.forEach(([group, title], index) => {
        const y = 747 + index * 60;
        const winner = awards.categories[group]?.winner;
        const color = COLORS[group];
        lines.push(`<rect x="88" y="${y}" width="500" height="53" rx="8" fill="rgba(3,10,20,.72)" stroke="${color}" stroke-opacity=".72" stroke-width="2"/>`);
        lines.push(label({ x: 108, y: y + 19, text: title, size: 11, fill: color, weight: 950 }));
        lines.push(label({ x: 108, y: y + 43, text: compactName(winner?.name || "—", 31), size: 18, weight: 850 }));
        lines.push(label({ x: 560, y: y + 39, text: score(winner), size: 21, anchor: "end", fill: "#f4f7fb", weight: 900 }));
    });
    lines.push(label({ x: 680, y: 400, text: "TEAM OF THE WEEK", size: 34, weight: 950 }));
    lines.push(label({ x: 1820, y: 400, text: awards.formation || "4–2–3–1", size: 22, anchor: "end", fill: "#21df9a", weight: 950 }));
    lines.push(label({ x: 690, y: 452, text: "POS", size: 16, fill: "#aebbd0", weight: 900 }));
    lines.push(label({ x: 770, y: 452, text: "PLAYER", size: 16, fill: "#aebbd0", weight: 900 }));
    lines.push(label({ x: 1375, y: 452, text: "APPS", size: 16, fill: "#aebbd0", weight: 900, anchor: "middle" }));
    lines.push(label({ x: 1465, y: 452, text: "PI", size: 16, fill: "#aebbd0", weight: 900, anchor: "middle" }));
    lines.push(label({ x: 1555, y: 452, text: "RTG", size: 16, fill: "#aebbd0", weight: 900, anchor: "middle" }));
    lines.push(label({ x: 1680, y: 452, text: "KEY STATS", size: 16, fill: "#aebbd0", weight: 900, anchor: "middle" }));
    lines.push(label({ x: 1780, y: 452, text: "G+A", size: 16, fill: "#aebbd0", weight: 900, anchor: "middle" }));
    let rowY = 488;
    const slotLabels = { GK: "GK", LB: "LB", CB: "CB", RB: "RB", CDM: "CDM", LW: "LW", CAM: "CAM", RW: "RW", ST: "ST" };
    for (const [index, player] of awards.team.entries()) {
        const y = rowY + index * 39;
        const color = COLORS[player.group] || "#8b9bb2";
        lines.push(`<rect x="680" y="${y - 22}" width="1140" height="32" rx="5" fill="${index % 2 ? "rgba(13,27,44,.78)" : "rgba(3,10,20,.68)"}"/>`);
        lines.push(`<rect x="696" y="${y - 18}" width="64" height="24" rx="5" fill="${color}"/>`);
        lines.push(label({ x: 728, y: y - 1, text: slotLabels[player.slot] || player.slot || player.group, size: 13, fill: "#07101c", weight: 950, anchor: "middle" }));
        lines.push(label({ x: 780, y, text: compactName(player.name), size: 18, weight: 800 }));
        lines.push(label({ x: 1375, y, text: player.apps, size: 17, weight: 750, anchor: "middle" }));
        lines.push(label({ x: 1465, y, text: score(player), size: 18, fill: "#ffcf52", weight: 900, anchor: "middle" }));
        lines.push(label({ x: 1555, y, text: Number(player.avgRating || 0).toFixed(1), size: 17, fill: "#8bdcff", weight: 800, anchor: "middle" }));
        lines.push(label({ x: 1680, y, text: keyStats(player), size: 14, fill: "#d9e5f3", weight: 800, anchor: "middle" }));
        lines.push(label({ x: 1780, y, text: `${player.goals}+${player.assists}`, size: 17, weight: 800, anchor: "middle" }));
    }
    const bench = awards.substitutes || [];
    lines.push(`<rect x="680" y="904" width="1140" height="64" rx="8" fill="rgba(3,10,20,.76)" stroke="#3b526d" stroke-width="2"/>`);
    lines.push(label({ x: 700, y: 929, text: "SUBSTITUTES", size: 14, fill: "#29c9ff", weight: 950 }));
    lines.push(label({ x: 700, y: 953, text: bench.length ? bench.map(player => `${player.name} (${player.position || player.group})`).join("   ·   ").slice(0, 114) : "No eligible substitutes this week", size: 15, fill: "#e3eaf4", weight: 700 }));
    lines.push(label({ x: 960, y: 1060, text: `${String(process.env.BOT_BRAND || "FC VALENZA").toUpperCase()}  ·  WEEKLY HONOURS`, size: 24, fill: "#d5e0f1", weight: 900, anchor: "middle" }));
    const svg = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><style>text{font-family:Arial,'DejaVu Sans',sans-serif;letter-spacing:.3px}</style>${lines.join("")}</svg>`);
    const template = path.join(__dirname, "../assets/automode-infographic.png");
    return sharp(template).resize(W, H, { fit: "cover" }).blur(2).modulate({ brightness: 0.68, saturation: 0.92 }).composite([{ input: svg }]).png().toBuffer();
}

module.exports = { buildWeeklyAwardsGraphic };
