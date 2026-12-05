// Snapshot copied from the FC Valenza club website on 5 December 2026.
// Keep this in bot-owned data until the club website is actively maintained again.
const staff = [
    { name: "Lucas", role: "Founder" },
    { name: "Pigeon", role: "Founder" },
    { name: "M10", role: "Manager" },
    { name: "Connor", role: "Manager" },
    { name: "Dirk", role: "Ola Pola" },
    { name: "Nicole", role: "Ola Pola" }
];

const teamOfTheWeek = [
    { name: "Nicole", position: "GK", overall: 87, archetype: "Goalkeeper", stats: "DIV 89 · HAN 86 · KIC 82 · REF 87 · SPD 73 · POS 85" },
    { name: "Lucas", position: "CB", overall: 86, archetype: "Centre-back", stats: "PAC 85 · SHO 63 · PAS 81 · DRI 75 · DEF 87 · PHY 86" },
    { name: "DontGoToTheDark", position: "CDM", overall: 89, archetype: "CDM", stats: "PAC 86 · SHO 80 · PAS 90 · DRI 81 · DEF 89 · PHY 87" },
    { name: "Pigeon", position: "ST", overall: 89, archetype: "Striker", stats: "PAC 90 · SHO 91 · PAS 84 · DRI 88 · DEF 61 · PHY 83" }
];

const matchMvpCards = [
    { name: "Nicole", position: "GK", overall: 95, archetype: "Goalkeeper", stats: "DIV 97 · HAN 93 · KIC 88 · REF 95 · SPD 72 · POS 94" },
    { name: "DontGoToTheDark", position: "CDM", overall: 95, archetype: "CDM", stats: "PAC 90 · SHO 84 · PAS 96 · DRI 86 · DEF 97 · PHY 95" },
    { name: "M10", position: "CAM", overall: 95, archetype: "CAM", stats: "PAC 93 · SHO 92 · PAS 97 · DRI 94 · DEF 71 · PHY 88" },
    { name: "Pigeon (Hacker)", position: "GK", overall: 95, archetype: "Goalkeeper", stats: "DIV 97 · HAN 93 · KIC 85 · REF 95 · SPD 68 · POS 96" }
];

module.exports = {
    sourceUrl: "https://fc-valenza-79b6ba.netlify.app/",
    snapshotDate: "5 December 2026",
    staff,
    teamOfTheWeek,
    matchMvpCards
};
