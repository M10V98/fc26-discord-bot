const path = require("path");
const sharp = require("sharp");

const W = 1920, H = 1080;
const COLORS = { ATT: "#ff5474", MDF: "#21df9a", DEF: "#5591ff", GK: "#a58bff" };
const esc = value => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
function label(value) { return `<text x="${value.x}" y="${value.y}" fill="${value.fill || "#f5f8ff"}" font-size="${value.size || 24}" font-weight="${value.weight || 700}" text-anchor="${value.anchor || "start"}">${esc(value.text)}</text>`; }
function panel(x, y, w, h, color = "#29c9ff") { return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="rgba(4,12,25,.91)" stroke="${color}" stroke-opacity=".68" stroke-width="2"/><rect x="${x}" y="${y}" width="${w}" height="6" rx="3" fill="${color}"/>`; }
function score(player) { return player ? Number(player.score || 0).toFixed(1) : "—"; }

async function buildWeeklyAwardsGraphic(awards, clubName) {
    const start = new Date(awards.start).toLocaleDateString("en-GB", { day: "numeric", month: "short" }).toUpperCase();
    const end = new Date(awards.end - 1).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }).toUpperCase();
    const lines = [
        `<rect width="${W}" height="${H}" fill="rgba(2,8,18,.38)"/>`, `<rect x="0" y="0" width="${W}" height="9" fill="#29c9ff"/>`,
        label({ x: 70, y: 96, text: "WEEKLY AWARDS", size: 31, fill: "#29c9ff", weight: 950 }),
        label({ x: 70, y: 174, text: String(clubName || "YOUR CLUB").toUpperCase().slice(0, 22), size: 66, weight: 950 }),
        label({ x: 72, y: 218, text: `${start} – ${end}   ·   ${awards.totalMatches} MATCHES   ·   ${awards.eligibleCount} ELIGIBLE PLAYERS`, size: 22, fill: "#c7d5e7", weight: 800 }),
        panel(60, 260, 555, 725, "#29c9ff"), panel(640, 260, 1220, 725, "#29c9ff"),
        label({ x: 90, y: 318, text: "PLAYER OF THE WEEK", size: 28, fill: "#ffcf52", weight: 950 }),
        `<rect x="88" y="345" width="500" height="210" rx="9" fill="rgba(255,207,82,.1)" stroke="#ffcf52" stroke-width="2"/>`,
        label({ x: 338, y: 429, text: score(awards.mvp), size: 74, fill: "#ffcf52", weight: 950, anchor: "middle" }),
        label({ x: 338, y: 477, text: awards.mvp?.name || "No eligible player", size: 31, weight: 900, anchor: "middle" }),
        label({ x: 338, y: 516, text: awards.mvp ? `${awards.mvp.group}  ·  ${awards.mvp.apps} APPS  ·  ${awards.mvp.goals} G  ·  ${awards.mvp.assists} A` : "3 appearances required", size: 17, fill: "#d9e2ef", weight: 750, anchor: "middle" }),
        label({ x: 90, y: 611, text: "POSITION AWARDS", size: 22, fill: "#c7d5e7", weight: 900 })
    ];
    const roleAwards = [["ATT", "ATTACKER OF THE WEEK"], ["MDF", "MIDFIELDER OF THE WEEK"], ["DEF", "DEFENDER OF THE WEEK"], ["GK", "GOALKEEPER OF THE WEEK"]];
    roleAwards.forEach(([group, title], index) => {
        const y = 630 + index * 82;
        const winner = awards.categories[group]?.winner;
        const color = COLORS[group];
        lines.push(`<rect x="88" y="${y}" width="500" height="68" rx="8" fill="rgba(3,10,20,.72)" stroke="${color}" stroke-opacity=".72" stroke-width="2"/>`);
        lines.push(label({ x: 108, y: y + 27, text: title, size: 14, fill: color, weight: 950 }));
        lines.push(label({ x: 108, y: y + 53, text: winner?.name || "—", size: 21, weight: 850 }));
        lines.push(label({ x: 560, y: y + 47, text: score(winner), size: 24, anchor: "end", fill: "#f4f7fb", weight: 900 }));
    });
    lines.push(label({ x: 680, y: 318, text: "TEAM OF THE WEEK", size: 34, weight: 950 }));
    lines.push(label({ x: 1820, y: 318, text: "4–3–3", size: 22, anchor: "end", fill: "#21df9a", weight: 950 }));
    lines.push(label({ x: 690, y: 374, text: "POS", size: 16, fill: "#aebbd0", weight: 900 }));
    lines.push(label({ x: 770, y: 374, text: "PLAYER", size: 16, fill: "#aebbd0", weight: 900 }));
    lines.push(label({ x: 1410, y: 374, text: "APPS", size: 16, fill: "#aebbd0", weight: 900, anchor: "middle" }));
    lines.push(label({ x: 1515, y: 374, text: "PI", size: 16, fill: "#aebbd0", weight: 900, anchor: "middle" }));
    lines.push(label({ x: 1615, y: 374, text: "RTG", size: 16, fill: "#aebbd0", weight: 900, anchor: "middle" }));
    lines.push(label({ x: 1715, y: 374, text: "G+A", size: 16, fill: "#aebbd0", weight: 900, anchor: "middle" }));
    const grouped = ["GK", "DEF", "MDF", "ATT"].map(group => ({ group, players: awards.team.filter(player => player.group === group) })).filter(section => section.players.length);
    let rowY = 416;
    for (const section of grouped) {
        const color = COLORS[section.group];
        lines.push(`<rect x="680" y="${rowY - 22}" width="1140" height="29" rx="5" fill="${color}" fill-opacity=".19" stroke="${color}" stroke-width="2"/>`);
        lines.push(label({ x: 698, y: rowY, text: ({ GK: "GOALKEEPER", DEF: "DEFENDERS", MDF: "MIDFIELDERS", ATT: "ATTACKERS" })[section.group], size: 17, fill: color, weight: 950 }));
        rowY += 30;
        for (const [index, player] of section.players.entries()) {
            const y = rowY;
            lines.push(`<rect x="680" y="${y - 21}" width="1140" height="28" fill="${index % 2 ? "rgba(13,27,44,.78)" : "rgba(3,10,20,.68)"}"/>`);
            lines.push(`<rect x="696" y="${y - 17}" width="52" height="20" rx="5" fill="${color}"/>`);
            lines.push(label({ x: 722, y: y - 2, text: section.group, size: 12, fill: "#07101c", weight: 950, anchor: "middle" }));
            lines.push(label({ x: 770, y, text: player.name, size: 18, weight: 800 }));
            lines.push(label({ x: 1410, y, text: player.apps, size: 17, weight: 750, anchor: "middle" }));
            lines.push(label({ x: 1515, y, text: score(player), size: 18, fill: "#ffcf52", weight: 900, anchor: "middle" }));
            lines.push(label({ x: 1615, y, text: Number(player.avgRating || 0).toFixed(1), size: 17, fill: "#8bdcff", weight: 800, anchor: "middle" }));
            lines.push(label({ x: 1715, y, text: `${player.goals}+${player.assists}`, size: 17, weight: 800, anchor: "middle" }));
            rowY += 29;
        }
    }
    const bench = awards.substitutes || [];
    lines.push(`<rect x="680" y="875" width="1140" height="70" rx="8" fill="rgba(3,10,20,.76)" stroke="#3b526d" stroke-width="2"/>`);
    lines.push(label({ x: 700, y: 902, text: "SUBSTITUTES", size: 14, fill: "#29c9ff", weight: 950 }));
    lines.push(label({ x: 700, y: 930, text: bench.length ? bench.map(player => `${player.name} (${player.group})`).join("   ·   ").slice(0, 114) : "No eligible substitutes this week", size: 15, fill: "#e3eaf4", weight: 700 }));
    lines.push(label({ x: 960, y: 1060, text: `${String(process.env.BOT_BRAND || "FC VALENZA").toUpperCase()}  ·  WEEKLY HONOURS`, size: 24, fill: "#d5e0f1", weight: 900, anchor: "middle" }));
    const svg = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><style>text{font-family:Arial,'DejaVu Sans',sans-serif;letter-spacing:.3px}</style>${lines.join("")}</svg>`);
    const template = path.join(__dirname, "../assets/automode-infographic.png");
    return sharp(template).resize(W, H, { fit: "cover" }).blur(2).modulate({ brightness: 0.68, saturation: 0.92 }).composite([{ input: svg }]).png().toBuffer();
}

module.exports = { buildWeeklyAwardsGraphic };
