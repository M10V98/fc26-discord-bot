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

// EA does not provide a match-level duration consistently. Use the longest
// recorded player appearance across both sides as the match duration proxy.
function matchDurationSeconds(match) {
    const seconds = Object.values(match?.players || {}).flatMap(roster =>
        Object.values(roster || {}).map(player => Number(player?.secondsPlayed))
    ).filter(value => Number.isFinite(value) && value > 0);
    return seconds.length ? Math.max(...seconds) : null;
}

function isEligibleAwardMatch(match, minimumMinutes = 15) {
    const duration = matchDurationSeconds(match);
    // Older EA records can omit secondsPlayed. Preserve those records; only
    // exclude games that are positively known to be shorter than the cutoff.
    return duration === null || duration >= minimumMinutes * 60;
}

function clubWasAwardedByDnf(club) {
    const value = club?.winnerByDnf ?? club?.winnerbydnf ?? club?.dnf;
    return value === true || value === 1 || String(value || "").trim() === "1";
}

// EA can award a 3–0 DNF result when a friendly is abandoned after a draw in
// extra time. Correct only an explicitly DNF-marked 3–0, using recorded goal
// events as the best available estimate. A normal 3–0 result stays untouched.
function normalizeFriendlyScore(match, clubId) {
    if (!match || !isFriendly(match, clubId)) return match;
    const clubIds = Object.keys(match.clubs || {});
    const ownId = String(clubId);
    const opponentId = clubIds.find(id => id !== ownId);
    if (!match.clubs?.[ownId] || !opponentId) return match;

    const ownGoals = Number(match.clubs[ownId].goals || 0);
    const opponentGoals = Number(match.clubs[opponentId].goals || 0);
    if (!((ownGoals === 3 && opponentGoals === 0) || (ownGoals === 0 && opponentGoals === 3))) return match;
    if (!clubWasAwardedByDnf(match.clubs[ownId]) && !clubWasAwardedByDnf(match.clubs[opponentId])) return match;

    const recordedOwnGoals = playerGoals(match.players?.[ownId]);
    const recordedOpponentGoals = playerGoals(match.players?.[opponentId]);

    const clubs = {
        ...match.clubs,
        [ownId]: {
            ...match.clubs[ownId],
            goals: recordedOwnGoals,
            goalsAgainst: recordedOpponentGoals,
            score: recordedOwnGoals
        },
        [opponentId]: {
            ...match.clubs[opponentId],
            goals: recordedOpponentGoals,
            goalsAgainst: recordedOwnGoals,
            score: recordedOpponentGoals
        }
    };
    return {
        ...match,
        clubs,
        scoreCorrection: {
            reason: "friendly_dnf_score_reconstruction",
            original: { [ownId]: ownGoals, [opponentId]: opponentGoals },
            reconstructed: { [ownId]: recordedOwnGoals, [opponentId]: recordedOpponentGoals },
            confidence: recordedOwnGoals || recordedOpponentGoals
                ? "recorded_player_goal_events"
                : "zero_goal_events_restored_as_draw"
        }
    };
}

module.exports = { normalizeFriendlyScore, isFriendly, playerGoals, matchDurationSeconds, isEligibleAwardMatch };
