const STOP_WORDS = new Set("a an the and or but to of in on for from with about our we us team club do does did can could should would is are was were be been being it this that have has had how what why when where my me you your play playing played game match games football fc like just get make improve better help".split(" "));

const LESSONS = [
    { id: "build_up", label: "Build-up and progression", cues: ["build up", "build-up", "play out", "playing out", "from the back", "beat the press", "get out", "keep possession", "keep the ball", "pass through", "progress the ball", "progression", "move the ball", "passing triangles", "support angles", "third man", "third player", "midfield link"], keywords: ["build", "progression", "possession", "passing", "press", "angles", "third-man", "triangle"], principle: "Build-up is about moving the opponent and finding the next free player, not keeping the ball for its own sake. Give the player in possession at least two different passing angles, with one option able to receive beyond the first line.", actions: ["Create staggered heights: one player shows short, one stays between lines, and one pins or threatens the back line.", "Use a third-player combination when the direct receiver is marked: set the ball back, then play forward into the next runner.", "If the opponent presses man to man, use the goalkeeper or switch quickly to the far side; do not force a central pass through a closed lane."] },
    { id: "pressing", label: "Pressing", cues: ["press", "pressing", "high press", "counter press", "counterpress", "press trigger", "pressing trigger", "when to jump", "close them down", "force them wide", "win it high", "front foot", "press as a team", "trap the opponent", "press the keeper"], keywords: ["press", "pressing", "counterpress", "trigger", "trap", "close", "pressure"], principle: "A press is a coordinated attempt to take away the opponent's best next pass. The first player sets the direction; nearby teammates close the likely exits and the back line squeezes up behind them.", actions: ["Agree two or three triggers: a poor touch, a pass back, a receiver facing their own goal, or a slow square pass.", "Approach on a curve to show play toward the touchline, while a teammate blocks the inside pass.", "If the first line is beaten, recover together into a compact shape instead of chasing individually."] },
    { id: "defending", label: "Defensive organisation", cues: ["defend", "defending", "defensive shape", "back line", "back four", "stay compact", "low block", "mid block", "protect the middle", "stop conceding", "concede goals", "defensive line", "track runners", "marking", "cover shadow", "defensive stability", "defend crosses"], keywords: ["defend", "defensive", "concede", "compact", "block", "marking", "backline", "cover"], principle: "Defend the space closest to goal first. The unit should stay connected enough to protect central passes, while the nearest player can still engage the ball carrier.", actions: ["Use a clear press-cover-balance relationship: one engages, one protects the next pass, and the rest guard central space and runners.", "When the ball travels wide, shift together and keep the far-side defender tucked in until the switch is actually played.", "Review goals conceded for the first action that broke the shape: a missed duel, an untracked runner, a late recovery, or a pass through the middle."] },
    { id: "defensive_transition", label: "Transition to defend", cues: ["after we lose", "when we lose", "lose the ball", "lost possession", "caught on the counter", "get countered", "getting countered", "counter attack against", "counterattack against", "concede on counters", "scored on the counter", "score against us on the break", "stop counters", "transition to defend", "defensive transition", "rest defence", "rest defense", "protect the counter", "get back quickly"], keywords: ["counter", "transition", "turnover", "lose", "rest-defence", "rest-defense", "recover"], principle: "The moment possession is lost, decide together whether the ball can be won back immediately. If the first pressure is not on, protect the centre and recover goal side before chasing the ball.", actions: ["Nearest player slows the counter and presses from the inside toward the touchline; the next player covers the forward pass.", "Keep at least one defender and one screening player behind the attack, positioned to deal with a clearance or interception.", "If the counter-press is bypassed, sprint into a compact central block and force the opponent around you."] },
    { id: "attacking_transition", label: "Transition to attack", cues: ["win the ball", "when we win it", "after winning", "counter attack", "counterattack", "break quickly", "on the break", "attack the space", "fast transition", "quick transition", "transition to attack", "go forward quickly", "counter them"], keywords: ["counter", "transition", "turnover", "break", "space", "quickly"], principle: "After regaining possession, look forward early while the opponent is disorganised. The first action can be a forward pass, a carry into space, or a secure pass that lets teammates join.", actions: ["Give the ball carrier one runner beyond the defence and one nearby support option.", "Attack different lanes rather than sending every player toward the ball; keep width available for the switch.", "If the forward route is closed, secure possession and build the attack instead of forcing a low-percentage pass."] },
    { id: "chance_creation", label: "Chance creation and attacking movement", cues: ["create chances", "create more", "chance creation", "break down", "low block", "get in behind", "attacking movement", "make runs", "movement off the ball", "width", "overload", "switch the play", "switch of play", "cutback", "byline", "late runner", "get more goals", "score more", "final third", "attack better"], keywords: ["chance", "create", "movement", "width", "overload", "cutback", "byline", "final-third", "runs", "goals"], principle: "Good attacks stretch the defence in more than one direction. Width creates room inside, depth pins the back line, and a supporting player gives the ball carrier a safe next action.", actions: ["Keep one player wide and one threatening behind the defence; avoid bringing everyone toward the ball.", "Use a third-player run or an overlap to create a temporary overload, then attack the space the defender leaves.", "When reaching the byline, look for a cutback toward the penalty spot and a far-post option rather than crossing blindly."] },
    { id: "finishing", label: "Finishing", cues: ["finish", "finishing", "miss chances", "missed chances", "score goals", "shooting", "take more shots", "shot selection", "composure in front", "one on one", "one-on-one", "striker finishing", "clinical", "conversion"], keywords: ["finish", "finishing", "shoot", "shots", "clinical", "striker", "conversion", "composure"], principle: "Finishing improves when the shot follows a good decision and a balanced body shape. A shot count alone does not tell us whether the attempt was a good chance.", actions: ["Before shooting, take the first touch away from pressure and set the body toward the target when time allows.", "In the box, prioritise a clean contact and placement; from distance, shoot when the lane is clear or a rebound is likely.", "Review the chance before judging the finish: was there a better pass, a cutback, or time for one more touch?"] },
    { id: "midfield", label: "Midfield control", cues: ["midfield", "midfielders", "control the middle", "control midfield", "win the midfield", "central areas", "between the lines", "play through midfield", "midfield balance", "number 6", "no 6", "holding midfielder", "box to box", "number 8", "playmaker", "midfield overload"], keywords: ["midfield", "central", "between-lines", "holding", "playmaker", "overload"], principle: "A balanced midfield gives the team a player to screen transitions, a player to connect possession, and a forward option between the lines. Those roles can rotate, but the cover behind the ball must remain clear.", actions: ["Stagger the midfield rather than standing on one horizontal line; this creates forward and backward passing options.", "When one midfielder joins the attack, another holds or slides across to protect the centre.", "Receive on the half-turn when possible and scan before the ball arrives so the next pass is chosen early."] },
    { id: "wide_play", label: "Wide play", cues: ["winger", "wingers", "wide", "wing play", "fullback", "full back", "left back", "right back", "wing back", "fullback overlap", "full back overlap", "overlapping run", "underlap", "beat the fullback", "crossing", "crosses", "switch it wide", "far side winger"], keywords: ["wing", "wide", "overlap", "underlap", "cross", "flank"], principle: "Wide players can stretch the pitch, isolate a defender, or open an inside lane. The right choice depends on support and the defender's body position.", actions: ["If the defender protects the inside, use the outside lane and combine with an overlap; if they show outside, attack the inside space.", "Keep a far-side player ready for a switch or back-post run instead of crowding the ball side.", "Deliver when runners are arriving; otherwise recycle the ball and attack the next gap."] },
    { id: "roles", label: "Position and role coaching", cues: ["my role", "your role", "what should a striker", "what does a striker", "centre back", "center back", "fullback", "full back", "goalkeeper", "keeper", "defensive midfielder", "holding midfielder", "attacking midfielder", "what should a winger", "what should a defender", "positioning as", "play as a"], keywords: ["striker", "forward", "winger", "defender", "centre-back", "center-back", "fullback", "goalkeeper", "keeper", "midfielder", "positioning", "role"], principle: "Coach the job of the position in each phase, not just the label. Players need to know what they offer in possession, what they protect when the team loses the ball, and how they help the next teammate.", actions: ["Strikers: threaten depth, connect when a teammate can run beyond, and press to guide play toward support.", "Midfielders: scan early, offer different passing angles, and balance forward runs with cover behind the ball.", "Defenders and goalkeepers: communicate threats early, protect central space, and choose when to engage versus delay."] },
    { id: "game_management", label: "Game management", cues: ["protect a lead", "hold a lead", "see out the game", "manage the game", "game management", "when we are winning", "when we're winning", "when behind", "chasing the game", "late in the game", "last minutes", "close out a match", "keep calm", "after we concede", "mentality", "panic", "tilt"], keywords: ["lead", "winning", "behind", "late", "minutes", "manage", "calm", "panic", "mentality"], principle: "Game management is about choosing risk deliberately. A lead does not mean stopping play; it means protecting the centre, keeping a useful outlet, and recognising when to retain versus attack.", actions: ["When ahead, keep a forward outlet so the team can escape pressure, but avoid forcing low-percentage passes through the middle.", "When chasing, add risk in a controlled way: keep enough cover to stop one turnover becoming another goal.", "After a setback, reset the next two or three actions: secure the ball, restore spacing, and communicate the next pressing cue."] },
    { id: "training", label: "Training design", cues: ["training session", "training drill", "practice drill", "how should we train", "what should we practise", "what should we practice", "warm up", "small sided", "small-sided", "session plan", "coach a session", "improve in training", "training exercise", "pre match training"], keywords: ["training", "practice", "drill", "session", "warm-up", "warmup", "exercise"], principle: "A useful practice resembles the decisions players face in a match. Keep the activity focused on one game problem, give players realistic opposition and direction, and progress the challenge once they recognise the solution.", actions: ["Start with a short game that reveals the problem, such as keeping the ball under pressure or defending a transition.", "Use a constraint that encourages the behaviour without scripting every pass: bonus points for a line break, regain, or finding the far side.", "Finish with a match-like game, then ask players what cue helped them choose the right action."] },
    { id: "formations", label: "Formation and team structure", cues: ["formation", "formations", "shape", "system", "tactics", "tactical setup", "team setup", "which formation", "best formation", "4-3-3", "433", "4-2-3-1", "4231", "3-5-2", "352", "lineup", "line-up"], keywords: ["formation", "shape", "system", "tactics", "setup", "lineup"], principle: "A formation is a starting reference, not a complete tactic. The important questions are who gives width and depth, how the team progresses, and what structure remains when possession is lost.", actions: ["Choose a shape that gives the ball carrier nearby support and at least one option beyond the opposition midfield.", "Define who stays behind the ball when fullbacks or wide players advance.", "Agree the out-of-possession shape and pressing trigger; the same formation can behave very differently without those rules."] },
    { id: "communication", label: "Communication and man management", cues: ["man manage", "man management", "team talk", "talk to a player", "player confidence", "player is struggling", "player feels", "not performing", "underperforming", "give feedback", "poor attitude", "player morale", "squad rotation", "bench a player", "not playing", "tell someone", "keep everyone happy", "discipline", "captain", "leadership", "motivate", "motivation", "confidence", "arguing", "blame", "toxic", "dressing room", "player won't listen", "player wont listen"], keywords: ["confidence", "captain", "leadership", "motivation", "arguing", "blame", "morale", "dressing-room", "man-management", "feedback", "attitude", "rotation", "discipline"], principle: "Good man management is specific, consistent, and respectful. Separate the player's effort from the decision or behaviour you want to improve, and give them a clear next step they can control.", actions: ["Speak privately about sensitive issues; describe the observed behaviour and its effect without labelling the player's character.", "Ask for the player's view, agree one practical adjustment, and follow up after the next session.", "Praise useful actions as specifically as you correct mistakes, and apply standards consistently across the squad."] },
    { id: "player_development", label: "Player development", cues: ["improve as a player", "get better at", "player development", "develop a player", "individual development", "improve my game", "work on my", "be a better", "become a better", "weakness", "strengths", "personal development"], keywords: ["improve", "develop", "better", "weakness", "strength", "work-on", "progress"], principle: "Development is fastest when the player has one clear target, repeated chances to practise it, and feedback tied to a decision they can recognise in the game.", actions: ["Choose one behaviour for the next few sessions, such as scanning before receiving or delaying an opponent until cover arrives.", "Use a game-like practice where that behaviour appears often, then increase pressure or reduce time gradually.", "Review progress using both match evidence and the player's own reflection; don't judge growth from one result."] }
];

const GLOSSARY = [
    { terms: ["rest defence", "rest defense"], text: "Rest defence is the shape your team keeps behind the ball while attacking, so it can deal with clearances and counter-attacks." },
    { terms: ["half space", "half-space", "halfspaces"], text: "The half-space is the channel between the centre and the wing. It gives receivers a useful angle to threaten goal or connect with wide players." },
    { terms: ["pressing trigger", "press trigger"], text: "A pressing trigger is a cue for the team to press together, such as a poor touch, a pass backwards, or a receiver facing their own goal." },
    { terms: ["third man", "third-player combination", "third man run"], text: "A third-player combination uses a set pass to free a teammate beyond the player who receives first. It helps you play through a marker rather than directly into them." },
    { terms: ["cover shadow", "cover-shadow"], text: "A cover shadow is the space a pressing player blocks with their body while closing the ball, limiting the opponent's passing options." },
    { terms: ["gegenpress", "gegenpressing", "counter press", "counterpress"], text: "Counter-pressing is an immediate attempt to win the ball back after losing it. It works best when nearby teammates can support the pressure and someone protects the space behind." },
    { terms: ["overload", "overloading"], text: "An overload means creating more players than the opponent in one area, to combine through or draw defenders away from space elsewhere." },
    { terms: ["line breaking", "line-breaking pass", "break the lines"], text: "A line-breaking pass travels beyond an opposition line and reaches a teammate in a more advanced space." },
    { terms: ["compactness", "compact"], text: "Compactness describes how close teammates stay to one another and to the important space they are defending, making it harder for opponents to play through." },
    { terms: ["final third", "attacking third"], text: "The final third is the attacking area nearest the opponent's goal. Possession there should create a shot, a dangerous delivery, or a better opening rather than circulate without purpose." }
];

function normalize(value) {
    return String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9+\s-]/g, " ").replace(/\s+/g, " ").trim();
}

function tokenize(value) {
    return normalize(value).split(" ").filter(word => word.length > 2 && !STOP_WORDS.has(word));
}

function findLesson(question) {
    const normalized = normalize(question);
    const tokens = new Set(tokenize(question));
    const ranked = LESSONS.map(lesson => {
        let score = 0;
        for (const cue of lesson.cues) {
            const phrase = normalize(cue);
            if (phrase && normalized.includes(phrase)) score += phrase.includes(" ") || phrase.includes("-") ? 4 : 2;
        }
        for (const keyword of lesson.keywords) {
            const key = normalize(keyword);
            if (tokens.has(key) || (key.includes("-") && key.split("-").some(part => tokens.has(part)))) score += 1;
        }
        return { lesson, score };
    }).sort((a, b) => b.score - a.score);
    return ranked[0]?.score >= 2 ? ranked[0].lesson : null;
}

function glossaryAnswer(question) {
    const normalized = normalize(question);
    if (!/\b(what is|what does|explain|define|meaning of|mean by)\b/.test(normalized)) return null;
    const found = GLOSSARY.find(item => item.terms.some(term => normalized.includes(normalize(term))));
    return found?.text || null;
}

function isMatchReview(question) {
    return /\b(recent form|recent matches|last \d+ matches|break down|breakdown|review|analyse|analyze|how did we do|how are we doing|what did we do well|what went well|what should we improve|how can we improve|where can we improve|our performance|team performance|our stats|team stats|looking at (?:the )?stats|what is going wrong|what s going wrong|what is happening|why are we losing|why did we lose|where are we weak|our weaknesses|what needs to change|give us feedback|coach us)\b/.test(normalize(question));
}

function pct(value) {
    return `${Math.round(value)}%`;
}

function matchReview(summary) {
    const players = summary.players || [];
    const leaders = players.filter(player => player.apps > 0);
    const contributions = leaders.slice().sort((a, b) => b.goalContributions / b.apps - a.goalContributions / a.apps || b.avgRating - a.avgRating);
    const creator = contributions.find(player => player.goalContributions > 0);
    const topRated = leaders.slice().sort((a, b) => b.avgRating - a.avgRating)[0];
    const passLeader = leaders.filter(player => player.passAttempts > 0).slice().sort((a, b) => b.passesMade / b.apps - a.passesMade / a.apps)[0];
    const goalsPerGame = summary.avgGoalsFor;
    const concededPerGame = summary.avgGoalsAgainst;
    const rawShotRate = summary.shots ? summary.goalsFor / summary.shots * 100 : null;

    let attack;
    if (summary.shots > 0) {
        attack = [
            `• **Output:** ${summary.goalsFor} goals from ${summary.shots} recorded shots (${pct(rawShotRate)} raw conversion; ${goalsPerGame.toFixed(1)} goals per match).`,
            creator ? `• **Main threat:** ${creator.name} led direct output with ${creator.goals} goals and ${creator.assists} assists in ${creator.apps} appearances.` : "• No player had a recorded goal contribution in this sample.",
            summary.dribbles > 0 ? `• The squad recorded ${summary.dribbles} dribbles (${(summary.dribbles / summary.matches).toFixed(1)} per match); the count shows ball-carrying activity, not whether a defender was beaten.` : "• Shot totals do not show chance quality; review shot locations before changing the finishing pattern."
        ].join("\n");
    } else {
        attack = [
            `• **Output:** ${summary.goalsFor} goals (${goalsPerGame.toFixed(1)} per match). Shot totals are missing, so I can't assess volume or finishing from this sample.`,
            creator ? `• **Main threat:** ${creator.name} led direct output with ${creator.goals} goals and ${creator.assists} assists.` : "• The available data does not identify a leading scorer or assister."
        ].join("\n");
    }

    let midfield;
    if (summary.passAccuracy !== null && summary.passAttempts > 0) {
        const lead = passLeader ? ` **${passLeader.name}** completed ${passLeader.passesMade}/${passLeader.passAttempts} passes across ${passLeader.apps} appearances.` : "";
        const interpretation = summary.passAccuracy >= 85
            ? "That is strong ball retention; it does not by itself prove that possession broke lines or created chances."
            : summary.passAccuracy < 75
                ? "There is room to improve retention: support the receiver with a short option and a forward angle, and scan before the ball arrives."
                : "Use completion as a baseline, then review whether the passes progressed play or simply recycled possession.";
        midfield = [
            `• **Ball retention:** ${summary.passesMade}/${summary.passAttempts} passes completed (${pct(summary.passAccuracy)}).${lead}`,
            `• ${interpretation}`,
            summary.possessionWon > 0 ? `• The squad recorded ${summary.possessionWon} possessions won; compare these regains with the video to see whether they came from a coordinated press or deeper defending.` : "• Line breaks and turnovers are not recorded here; review midfield possessions that stalled and check the cover behind the ball."
        ].join("\n");
    } else {
        midfield = "• Pass attempts were not available, so I can't judge ball retention or midfield control.\n• In the next review, track completed passes alongside line breaks and chances created.";
    }

    const defensiveBits = [`• **Outcomes:** ${summary.goalsAgainst} conceded (${concededPerGame.toFixed(1)} per match) and ${summary.cleanSheets} ${summary.cleanSheets === 1 ? "clean sheet" : "clean sheets"}.`];
    if (summary.tackleAttempts >= 15) {
        defensiveBits.push(`• **Challenges:** ${pct(summary.tackleSuccess)} tackle success (${summary.tackles}/${summary.tackleAttempts} recorded attempts).`);
    }
    if (summary.oneGoalLosses) {
        defensiveBits.push(`• ${summary.oneGoalLosses} ${summary.oneGoalLosses === 1 ? "loss was" : "losses were"} by one goal. In those matches, protect the centre and keep a safe outlet after conceding while the team resets.`);
    }
    if (summary.goalDifference > 0 && summary.losses > summary.wins) {
        defensiveBits.push(`• The sample still has a **+${summary.goalDifference} goal difference** despite more losses than wins. Results are uneven; inspect each defeat before changing the whole defensive shape.`);
    } else if (concededPerGame > goalsPerGame) {
        defensiveBits.push("• The results point toward improving protection without the ball, but score totals cannot identify whether the cause was transition, a duel, or a missed runner.");
    } else {
        defensiveBits.push("• The score data does not point to a broad defensive failure. Keep what is limiting goals and review the moments that led to concessions.");
    }
    const defence = defensiveBits.join("\n");

    const actions = [];
    if (summary.oneGoalLosses > 0 || (summary.losses > summary.wins && summary.goalDifference > 0)) {
        actions.push("Rehearse a short game-state scenario when one goal ahead or level late: keep one outlet high, protect the central lane, and decide together when to press versus retain.");
    } else if (concededPerGame > goalsPerGame) {
        actions.push("In the next session, coach the first five seconds after losing the ball: nearest player delays, next player screens the forward pass, and the rest recover goal-side.");
    } else {
        actions.push("Repeat the attacking pattern that produced your goals in a small-sided game, then add a transition phase so the team keeps its balance after an attack breaks down.");
    }
    if (summary.passAccuracy !== null && summary.passAccuracy < 82) {
        actions.push("Build midfield support angles: one player shows short, one receives between lines, and a third offers depth. Reward a clean line break, not pass count alone.");
    } else {
        actions.push("Review the possessions before your best chances: identify the pass or movement that opened the defence, then build that action into the next practice.");
    }
    if (topRated && topRated.apps >= 2) {
        actions.push(`Use **${topRated.name}**'s ${topRated.avgRating.toFixed(1)} average rating over ${topRated.apps} appearances as a video-review reference: identify the repeatable actions behind that level, rather than treating rating as the cause.`);
    } else {
        actions.push("After the next match, review one successful attack and one concession with the players involved; agree a single cue each player can recognise and repeat.");
    }

    const headline = summary.losses === 0 && summary.wins > 0
        ? `**Recent form: ${summary.wins}W ${summary.draws}D ${summary.losses}L.** You are unbeaten in this sample; keep the repeatable strengths and look for small gains.`
        : summary.goalDifference > 0
            ? `**Recent form: ${summary.wins}W ${summary.draws}D ${summary.losses}L.** The goal difference is positive, while results still vary; the review below separates what is working from what to tighten.`
            : `**Recent form: ${summary.wins}W ${summary.draws}D ${summary.losses}L.** Use the evidence below to keep productive actions and target the phases costing goals or points.`;
    return {
        answer: headline,
        sections: [
            { name: "ANALYSIS · ATTACK DYNAMICS", value: attack },
            { name: "ANALYSIS · MIDFIELD BALANCE", value: midfield },
            { name: "ANALYSIS · DEFENSIVE SOLIDITY", value: defence },
            { name: "ACTION · MANAGER'S CLIPBOARD", value: actions.map(action => `• ${action}`).join("\n") }
        ],
        evidence: `${summary.matches} matches · ${summary.wins}W ${summary.draws}D ${summary.losses}L · ${summary.goalsFor} for / ${summary.goalsAgainst} against`,
        topic: "Recent form review",
        source: "In house coach + synced match stats"
    };
}

function statContext(summary, lesson) {
    if (!summary?.matches) return "";
    const lines = [];
    if (lesson.id === "build_up" || lesson.id === "midfield") {
        if (summary.passAttempts) lines.push(`The squad completed ${summary.passesMade}/${summary.passAttempts} passes (${pct(summary.passAccuracy)}); completion alone does not show whether play progressed.`);
    }
    if (lesson.id === "finishing" || lesson.id === "chance_creation") {
        if (summary.shots) lines.push(`The team scored ${summary.goalsFor} goals from ${summary.shots} recorded shots (${pct(summary.goalsFor / summary.shots * 100)} goals per shot). This does not measure chance quality or shot location.`);
        else lines.push(`The team scored ${summary.goalsFor} goals, but the sample does not contain reliable shot totals.`);
    }
    if (lesson.id.includes("transition") || lesson.id === "defending") {
        lines.push(`The team conceded ${summary.avgGoalsAgainst.toFixed(1)} goals per match and kept ${summary.cleanSheets} clean sheets. The scores show outcomes, not the exact positioning error.`);
    }
    if (lesson.id === "pressing" && summary.tackleAttempts >= 10) lines.push(`Recorded tackle success was ${pct(summary.tackleSuccess)} (${summary.tackles}/${summary.tackleAttempts}); it does not show how high or coordinated the press was.`);
    if (!lines.length) lines.push(`Across ${summary.matches} matches the team scored ${summary.goalsFor} and conceded ${summary.goalsAgainst}. Those totals give context, while video is needed to confirm spacing, movement, and decisions.`);
    return lines.join(" ");
}

function coachAnswer(summary, question, context = {}) {
    const glossary = glossaryAnswer(question);
    if (glossary) return { answer: `**In football terms:** ${glossary}\n\n**How to coach it:** Show the cue in a game-like practice, let players try a solution, then ask what they noticed.`, topic: "terminology", source: "In house football knowledge" };

    if (context.comparison) {
        const { playerA, playerB } = context.comparison;
        if (playerA?.avgRating !== undefined && playerB?.avgRating !== undefined) {
            const better = playerA.avgRating === playerB.avgRating ? "Their average ratings are level" : `${playerA.avgRating > playerB.avgRating ? playerA.name : playerB.name} has the higher average rating`;
            return { answer: `**Comparison:** ${better} (${playerA.avgRating.toFixed(1)} vs ${playerB.avgRating.toFixed(1)} across ${playerA.apps} and ${playerB.apps} appearances). ${playerA.name} has ${playerA.goalContributions} goal contributions and ${playerA.passAccuracy === null ? "no reliable pass sample" : `${Math.round(playerA.passAccuracy)}% pass completion`}; ${playerB.name} has ${playerB.goalContributions} goal contributions and ${playerB.passAccuracy === null ? "no reliable pass sample" : `${Math.round(playerB.passAccuracy)}% pass completion`}.\n\n**Coach's view:** Compare like roles and responsibilities. The rating and output show what happened, but the best choice also depends on the job you need done and the player's decisions on video.`, topic: "player comparison", source: "In house coach + synced stats" };
        }
    }

    const roleRequest = normalize(question);
    const requestedRole = /\b(goalkeeper|keeper|goalie|\bgk\b)\b/.test(roleRequest) ? "GK"
        : /\b(striker|number 9|no 9|centre forward|center forward|winger|forward|attacker)\b/.test(roleRequest) ? "ATT"
        : /\b(defender|centre back|center back|fullback|full back|left back|right back)\b/.test(roleRequest) ? "DEF"
        : /\b(midfielder|midfield|number 6|number 8|holding midfielder|playmaker)\b/.test(roleRequest) ? "MDF" : null;
    if (requestedRole && /\b(who|which player|best|pick|choose|start|play)\b/.test(roleRequest) && summary?.players?.length) {
        const rolePattern = requestedRole === "GK" ? /GK|KEEP/i : requestedRole === "ATT" ? /ST|CF|LW|RW|ATT|FOR/i : requestedRole === "DEF" ? /CB|LB|RB|LWB|RWB|DEF/i : /CDM|CM|CAM|LM|RM|MID|MDF/i;
        const candidates = summary.players.filter(player => [...(player.positions?.keys?.() || [])].some(position => rolePattern.test(position)));
        const ranked = candidates.sort((a, b) => {
            const priority = player => requestedRole === "ATT" ? player.goalContributions / player.apps : requestedRole === "GK" ? player.saves / player.apps : requestedRole === "DEF" ? (player.tackles + player.interceptions) / player.apps : (player.goalContributions + player.interceptions * 0.2) / player.apps;
            return priority(b) - priority(a) || b.avgRating - a.avgRating;
        });
        const pick = ranked[0];
        if (pick) return { answer: `**${pick.name} is the strongest statistical option for ${requestedRole === "ATT" ? "an attacking role" : requestedRole === "MDF" ? "midfield" : requestedRole === "DEF" ? "a defensive role" : "goalkeeper"}** in the synced sample: ${pick.apps} appearances, ${pick.avgRating.toFixed(1)} average rating, ${pick.goals} goals and ${pick.assists} assists.\n\n**Selection advice:** Use that as a starting point, then match the role to the job for this game. For a striker, check movement in behind and link play; for a midfielder, scanning and cover; for a defender, communication and decisions when stepping out. The rating is one part of that decision.`, topic: "role selection", source: "In house coach + synced stats" };
    }

    if (summary?.matches && isMatchReview(question)) return matchReview(summary);

    const lesson = findLesson(question);
    const selected = lesson || { id: "general", label: "A practical coaching approach", principle: "Start with the next action you want the team to perform. Give players a clear picture of the problem, a simple shared cue, and enough freedom to choose the solution in the game.", actions: ["Name one behaviour to improve rather than changing several things at once.", "Agree what each nearby player does so the ball carrier has support and the team keeps cover behind the attack.", "Review the next session or match, then keep, adjust, or drop the idea based on what players experienced."] };
    const paragraphs = [`**Coach's answer — ${selected.label}:** ${selected.principle}`];

    if (/\b(why|because|cause|reason|keep|always|never|struggle|struggling|problem|issue)\b/.test(normalize(question))) {
        paragraphs.push(`**What may be happening:** ${selected.id.includes("transition") || selected.id === "defending" ? "A common cause is that the first player engages without cover, leaving the next pass or runner free. Check the moment before the opponent enters the dangerous area." : selected.id === "build_up" ? "A common cause is that the receiver has only one visible option, so the opponent can press the next pass. Check body shape and support angles before changing the formation." : "Look for the cue that starts the problem, then check what the nearest supporting players do. That usually reveals whether the issue is decision, timing, spacing, or communication."} Treat this as a coaching hypothesis to check, not a fact the stats can confirm.`);
    }

    paragraphs.push(`**Work on it:**\n${selected.actions.map((action, index) => `${index + 1}. ${action}`).join("\n")}`);
    const evidence = statContext(summary, selected);

    const namedPlayer = (summary?.players || []).find(player => player.name && normalize(question).includes(normalize(player.name)));
    if (namedPlayer) paragraphs.push(`**${namedPlayer.name}'s sample:** ${namedPlayer.apps} appearances · ${namedPlayer.avgRating.toFixed(1)} average rating · ${namedPlayer.goals} goals · ${namedPlayer.assists} assists${namedPlayer.passAccuracy === null ? "" : ` · ${Math.round(namedPlayer.passAccuracy)}% pass completion`}. Use the role and video to judge whether those actions fit the team's plan.`);

    if (summary?.matches && lesson) {
        const tacticalRead = [selected.principle, evidence].filter(Boolean).join(" ");
        return {
            answer: `**${selected.label}:** Use the match data as a guide to where to focus, not proof of what happened on video.`,
            sections: [
                { name: `ANALYSIS · ${selected.label.toUpperCase()}`, value: tacticalRead },
                { name: "ACTION · MANAGER'S CLIPBOARD", value: selected.actions.map(action => `• ${action}`).join("\n") }
            ],
            evidence: `${summary.matches} matches · ${summary.wins}W ${summary.draws}D ${summary.losses}L · ${summary.goalsFor} for / ${summary.goalsAgainst} against`,
            topic: selected.label,
            source: "In house coach + synced match stats"
        };
    }

    return { answer: paragraphs.join("\n\n"), topic: selected.label, source: summary?.matches ? "In house coach + synced stats" : "In house football coaching knowledge" };
}

module.exports = { coachAnswer, findLesson, glossaryAnswer, LESSONS, GLOSSARY };
