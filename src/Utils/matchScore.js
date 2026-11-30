function isFriendly(match, clubId) {
    return /friendly/i.test(String(
        match?.matchType || match?.matchtype ||
        match?.clubs?.[String(clubId)]?.matchType ||
        match?.clubs?.[String(clubId)]?.matchtype || ""
    ));
}

function playerGoals(players) {
    return Object.values(players || {}).reduce((sum, player) => {
        const goals = Number(player?.goals || 0);
        return sum + (Number.isFinite(goals) && goals > 0 ? goals : 0);
    }, 0);
}

// Friendlies can report the EA 3–0 leave score after extra time even when
// both teams have goal events recorded. Only replace that score when both
// player ledgers provide evidence; otherwise keep EA's result untouched.
function normalizeFriendlyScore(match, clubId) {
    if (!match || !isFriendly(match, clubId)) return match;
    const clubIds = Object.keys(match.clubs || {});
    const ownId = String(clubId);
    const opponentId = clubIds.find(id => id !== ownId);
    if (!match.clubs?.[ownId] || !opponentId) return match;

    const ownGoals = Number(match.clubs[ownId].goals || 0);
    const opponentGoals = Number(match.clubs[opponentId].goals || 0);
    if (!((ownGoals === 3 && opponentGoals === 0) || (ownGoals === 0 && opponentGoals === 3))) return match;

    const recordedOwnGoals = playerGoals(match.players?.[ownId]);
    const recordedOpponentGoals = playerGoals(match.players?.[opponentId]);
    if (!recordedOwnGoals || !recordedOpponentGoals) return match;

    const clubs = {
        ...match.clubs,
        [ownId]: { ...match.clubs[ownId], goals: recordedOwnGoals },
        [opponentId]: { ...match.clubs[opponentId], goals: recordedOpponentGoals }
    };
    return {
        ...match,
        clubs,
        scoreCorrection: {
            reason: "friendly_extra_time_abandonment",
            original: { [ownId]: ownGoals, [opponentId]: opponentGoals },
            reconstructed: { [ownId]: recordedOwnGoals, [opponentId]: recordedOpponentGoals },
            confidence: "recorded_player_goal_events"
        }
    };
}

module.exports = { normalizeFriendlyScore, isFriendly, playerGoals };
