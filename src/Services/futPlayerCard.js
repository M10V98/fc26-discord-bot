const crypto = require("crypto");
const sharp = require("sharp");

const WIDTH = 800;
const HEIGHT = 1100;
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&apos;"
}[char]));

function displayCardName(value) {
    const name = String(value || "PLAYER").trim();
    return /^ll\s+m10\s+ll$/i.test(name) ? "II M10 II" : name;
}

function attributesFor(overall, position, archetype, seed = "potn") {
    const hash = crypto.createHash("sha256").update(String(seed)).digest();
    let cursor = 0;
    const random = () => ((hash[cursor++ % hash.length] || 0) + 0.5) / 256;
    const exactPosition = String(position || "MDF").toUpperCase();
    const normalizedPosition = /GK|KEEP|GOAL/.test(exactPosition) ? "GK"
        : /DEF|BACK|CB|LB|RB/.test(exactPosition) ? "DEF"
            : /ATT|FORW|ST|CF|LW|RW/.test(exactPosition) ? "ATT" : "MDF";
    const profiles = {
        GK: [5, 2, -9, 4, -14, 6],
        ATT: [6, 4, -6, 2, -20, -6],
        MDF: [-5, -11, 6, -2, -7, -5],
        DEF: [-21, -23, -10, -15, 7, 1]
    };
    const goalkeeperBoost = /shot.?stop|sweeper.?keeper/i.test(archetype)
        ? (/sweeper/i.test(archetype) ? [1, 0, 8, 1, 6, 2] : [6, 7, -4, 7, -6, 8])
        : null;
    const archetypeBoost = normalizedPosition === "GK" && goalkeeperBoost ? goalkeeperBoost
        : /finisher|box predator|goal machine/i.test(archetype) ? [3, 7, -2, 2, -5, 1]
            : /target/i.test(archetype) ? [-3, 5, -2, -3, -2, 8]
                : /magician|spark/i.test(archetype) ? [5, 1, 1, 7, -5, -2]
                    : /maestro|creator/i.test(archetype) ? [-1, -1, 7, 4, -2, 0]
                        : /recycler/i.test(archetype) ? [-3, -4, 7, 0, 3, 1]
                            : /marauder/i.test(archetype) ? [5, 2, -2, 2, 3, 5]
                                : /progressor/i.test(archetype) ? [1, -1, 5, 3, 2, 2]
                                    : /boss|disruptor/i.test(archetype) ? [-2, -3, 0, -3, 7, 6]
                                        : [0, 0, 0, 0, 0, 0];
    const positionBoosts = {
        CB: [-7, -6, -3, -6, 6, 6], LB: [4, -6, 0, 2, 3, 2], RB: [4, -6, 0, 2, 3, 2],
        CDM: [-3, -4, 3, 0, 5, 3], CM: [-1, -3, 3, 1, 0, 0], CAM: [1, 2, 4, 3, -3, -1], LM: [3, -2, 1, 3, -2, 0],
        RM: [3, -2, 1, 3, -2, 0], LW: [5, 2, -1, 5, -5, -1], RW: [5, 2, -1, 5, -5, -1], ST: [2, 5, -2, 1, -5, 2],
        CF: [1, 4, 1, 2, -4, 2]
    };
    const positionBoost = positionBoosts[exactPosition] || [0, 0, 0, 0, 0, 0];
    const base = Math.max(62, Math.min(97, Math.round(Number(overall) || 75))) - 2;
    const labels = normalizedPosition === "GK"
        ? ["DIV", "HAN", "KIC", "REF", "SPD", "POS"]
        : ["PAC", "SHO", "PAS", "DRI", "DEF", "PHY"];
    return labels.map((label, index) => ({
        label,
        value: Math.max(48, Math.min(99, base + profiles[normalizedPosition][index] + archetypeBoost[index] + positionBoost[index] + Math.round(random() * 10 - 5)))
    }));
}

function baseSvg() {
    return Buffer.from(`<svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="card" x1="0" y1="0" x2=".82" y2="1"><stop stop-color="#ff9d13"/><stop offset=".38" stop-color="#f04418"/><stop offset=".68" stop-color="#aa0639"/><stop offset="1" stop-color="#300b36"/></linearGradient>
        <linearGradient id="shine" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffe558" stop-opacity=".95"/><stop offset=".42" stop-color="#ff631e" stop-opacity=".05"/><stop offset="1" stop-color="#ffce46" stop-opacity=".62"/></linearGradient>
        <linearGradient id="shade" x2="0" y2="1"><stop stop-color="#060c17" stop-opacity="0"/><stop offset=".55" stop-color="#12091d" stop-opacity=".02"/><stop offset="1" stop-color="#170719" stop-opacity=".9"/></linearGradient>
        <clipPath id="shield"><path d="M400 24 C433 72 454 79 494 49 C562 54 622 94 706 130 L738 171 L730 900 C723 1011 644 1050 400 1080 C156 1050 77 1011 70 900 L62 171 L94 130 C178 94 238 54 306 49 C346 79 367 72 400 24Z"/></clipPath>
      </defs>
      <path d="M400 24 C433 72 454 79 494 49 C562 54 622 94 706 130 L738 171 L730 900 C723 1011 644 1050 400 1080 C156 1050 77 1011 70 900 L62 171 L94 130 C178 94 238 54 306 49 C346 79 367 72 400 24Z" fill="url(#card)" stroke="#ffdf48" stroke-width="8"/>
      <g clip-path="url(#shield)">
        <path d="M-30 290 L520 -50 L865 85 L210 510Z" fill="url(#shine)" opacity=".82"/>
        <path d="M-40 460 L570 88 L845 180 L176 616Z" fill="#8a092e" opacity=".72"/>
        <path d="M28 648 C200 485 474 475 800 132 L850 230 C559 567 341 617 95 815Z" fill="#ffbd28" opacity=".48"/>
        <path d="M45 820 C278 674 521 696 800 454 L830 570 C550 813 331 819 83 980Z" fill="#ef481b" opacity=".7"/>
        <path d="M64 850 L738 850 L760 1100 L40 1100Z" fill="url(#shade)"/>
        <circle cx="400" cy="178" r="94" fill="none" stroke="#ffd743" stroke-opacity=".42" stroke-width="3"/>
        <rect x="200" y="219" width="400" height="522" rx="36" fill="#080d17"/>
      </g>
      <path d="M400 24 C433 72 454 79 494 49 C562 54 622 94 706 130 L738 171 L730 900 C723 1011 644 1050 400 1080 C156 1050 77 1011 70 900 L62 171 L94 130 C178 94 238 54 306 49 C346 79 367 72 400 24Z" fill="none" stroke="#ffdc43" stroke-width="4"/>
    </svg>`);
}

function portraitFallback() {
    return Buffer.from(`<svg width="400" height="520" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="p" x2="0" y2="1"><stop stop-color="#222e47"/><stop offset="1" stop-color="#080d19"/></linearGradient></defs><rect width="400" height="520" fill="url(#p)"/><circle cx="200" cy="156" r="92" fill="#8493aa"/><path d="M42 520c8-129 59-206 158-206s150 77 158 206" fill="#8493aa"/></svg>`);
}

async function clippedPortrait(photoBuffer) {
    const source = photoBuffer || portraitFallback();
    const photo = await sharp(source).resize(400, 520, { fit: "cover", position: "attention" }).png().toBuffer();
    const mask = Buffer.from(`<svg width="400" height="520" xmlns="http://www.w3.org/2000/svg"><rect width="400" height="520" rx="36" fill="white"/></svg>`);
    return sharp(photo).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
}

function overlaySvg({ name, position, archetype, overall, attributes, clubName, subtitle }) {
    const cardStats = attributes.map((stat, index) => {
        const col = index;
        const x = 111 + col * 116;
        return `<text x="${x}" y="898" text-anchor="middle" font-family="Arial" font-size="23" font-weight="800" fill="#fff4d6">${esc(stat.label)}</text><text x="${x}" y="942" text-anchor="middle" font-family="Arial" font-size="40" font-weight="900" fill="#ffffff">${stat.value}</text>`;
    }).join("");
    const playerName = displayCardName(name).toUpperCase().slice(0, 17);
    const teamName = String(clubName || "FC VALENZA").toUpperCase().slice(0, 17);
    const shortSub = String(subtitle || "PLAYER OF THE NIGHT").toUpperCase().slice(0, 28);
    return Buffer.from(`<svg width="${WIDTH}" height="${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="photoFade" x2="0" y2="1"><stop stop-color="#070c14" stop-opacity="0"/><stop offset=".7" stop-color="#16071b" stop-opacity=".03"/><stop offset="1" stop-color="#16071b" stop-opacity=".5"/></linearGradient></defs>
      <rect x="195" y="214" width="410" height="532" rx="44" fill="none" stroke="#ffcb36" stroke-width="10"/>
      <rect x="200" y="219" width="400" height="522" rx="36" fill="url(#photoFade)"/>
      <path d="M400 24 C433 72 454 79 494 49 C562 54 622 94 706 130 L738 171 L730 900 C723 1011 644 1050 400 1080 C156 1050 77 1011 70 900 L62 171 L94 130 C178 94 238 54 306 49 C346 79 367 72 400 24Z" fill="none" stroke="#ffe35b" stroke-width="8"/>
      <text x="400" y="142" text-anchor="middle" font-family="Arial" font-size="25" font-weight="900" letter-spacing="2" fill="#fff6dc">${esc(shortSub)}</text>
      <text x="112" y="380" font-family="Arial" font-size="118" font-weight="900" fill="#ffffff" stroke="#b2182c" stroke-width="2" paint-order="stroke">${Math.round(overall)}</text>
      <text x="125" y="430" font-family="Arial" font-size="39" font-weight="900" fill="#fff2c8">${esc(position)}</text>
      <path d="M55 502l48-34 48 34-48 34z" fill="#c8102e" stroke="#fff4dc" stroke-width="4"/><text x="103" y="513" text-anchor="middle" font-family="Arial" font-size="25" font-weight="900" fill="#fff">★</text>
      <path d="M55 602l48-34 48 34-48 34z" fill="#c8102e" stroke="#fff4dc" stroke-width="4"/><text x="103" y="611" text-anchor="middle" font-family="Arial" font-size="23" font-weight="900" fill="#fff">✦</text>
      <text x="400" y="798" text-anchor="middle" font-family="Arial" font-size="53" font-weight="900" fill="#fff">${esc(playerName)}</text>
      <text x="400" y="841" text-anchor="middle" font-family="Arial" font-size="22" font-weight="900" letter-spacing="2" fill="#ffdc51">${esc(String(archetype || "CLUB STAR").toUpperCase().slice(0, 24))}</text>
      <line x1="102" y1="865" x2="698" y2="865" stroke="#ffd84a" stroke-opacity=".72" stroke-width="2"/>
      ${cardStats}
      <circle cx="400" cy="1010" r="38" fill="#07101c" stroke="#e7f4ff" stroke-width="3"/>
      <text x="400" y="1016" text-anchor="middle" font-family="Arial" font-size="12" font-weight="900" fill="#39c9f5">${esc(teamName.slice(0, 12))}</text>
      <text x="400" y="1053" text-anchor="middle" font-family="Arial" font-size="13" font-weight="800" fill="#fff3d2">${esc(shortSub)}</text>
    </svg>`);
}

async function buildFutPlayerCard(options = {}) {
    const attributes = options.attributes || attributesFor(
        options.overall,
        options.position || options.positionGroup || "MDF",
        options.archetype,
        options.seed || options.name
    );
    const portrait = await clippedPortrait(options.photoBuffer);
    const layers = [
        { input: baseSvg(), left: 0, top: 0 },
        { input: portrait, left: 200, top: 219 },
        { input: overlaySvg({ ...options, attributes }), left: 0, top: 0 }
    ];
    if (options.clubBadgeBuffer) {
        const badge = await sharp(options.clubBadgeBuffer).resize(54, 54, { fit: "contain" }).png().toBuffer();
        layers.push({ input: badge, left: 373, top: 982 });
    }
    return sharp({ create: { width: WIDTH, height: HEIGHT, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
        .composite(layers).png().toBuffer();
}

module.exports = { buildFutPlayerCard, attributesFor, displayCardName };
