// What friends can compare, and who comes where - pure logic, no DOM or storage.

export const MIN_GAMES = 10; // averages and rates say little before this

/** A distance as points of win chance. A real but tiny loss never reads as zero. */
export function fmtPoints(distance, digits = 1) {
  const text = (distance * 100).toFixed(digits);
  return distance > 0 && Number(text) === 0 ? `<${(10 ** -digits).toFixed(digits)}` : text;
}
export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** A move score out of 100. Only a flawless record reads as 100. */
export const fmtScore = (score) => String(score > 99.999999 ? 100 : Math.min(99, Math.round(score)));
export const fmtChance = (p) => `${(p * 100).toFixed(1)}%`;

// `score` is null when there is nothing to rank yet. Scores that are only noise apart are equal.
const count = (key, label, note) => ({ key, label, note, score: (s) => s[key], show: (s) => String(s[key]) });
export const BOARDS = [
  {
    key: "score", label: "Move score", note: "How good your moves are, out of 100. Harder moves count for more.",
    // A friend whose browser hasn't sent their points yet has none to rank.
    average: true, score: (s) => (s.possible ? (100 * s.earned) / s.possible : null),
    show: (s) => fmtScore((100 * s.earned) / s.possible),
  },
  count("wins", "Boxes shut", "Every box shut so far."),
  {
    key: "rate", label: "Shut rate", note: "How often a game ends with the box shut.",
    average: true, score: (s) => s.wins / s.games, show: (s) => fmtChance(s.wins / s.games),
  },
  {
    key: "comeback", label: "Best comeback", note: "The lowest win chance in a game that was won.", lowest: true,
    score: (s) => s.comeback?.low ?? null, show: (s) => fmtChance(s.comeback.low),
  },
  count("perfectWins", "Perfect wins", "Perfect games that also shut the box."),
  {
    key: "perfectRate", label: "Perfect rate", note: "How often a game is perfect: finished with every move optimal.",
    average: true, score: (s) => s.perfectGames / s.games,
    show: (s) => fmtChance(s.perfectGames / s.games),
  },
  {
    key: "played", label: "Play streak", note: "Days in a row with a finished game, up to now.",
    score: (s) => s.playedStreak.current, show: (s) => plural(s.playedStreak.current, "day"),
  },
  {
    key: "shut", label: "Shut streak", note: "The most days in a row with the box shut.", // a current one is too rare to compare
    score: (s) => s.shutStreak.best, show: (s) => plural(s.shutStreak.best, "day"),
  },
  {
    key: "day", label: "Most in a day", note: "The most boxes shut in one day.",
    score: (s) => s.bestDay?.wins ?? 0, show: (s) => String(s.bestDay?.wins ?? 0),
  },
];

/**
 * Orders `people`, each { name, stats }, for one board. Returns [{ person, place, text }]: people who tie
 * share a place, and those without enough games come last with no place.
 */
export function rank(people, board) {
  const rows = people.map((person) => {
    const { stats } = person;
    if (!stats?.games) return { person, score: null, text: "No games yet" };
    if (board.average && stats.games < MIN_GAMES) return { person, score: null, text: `${stats.games} of ${MIN_GAMES} games` };
    const score = board.score(stats);
    return { person, score, text: score === null ? "–" : board.show(stats) };
  });
  const byName = (a, b) => a.person.name.localeCompare(b.person.name);
  const placed = rows.filter((r) => r.score !== null)
    .sort((a, b) => (board.lowest ? a.score - b.score : b.score - a.score) || byName(a, b));
  let place = 0;
  placed.forEach((row, i) => {
    if (!i || Math.abs(row.score - placed[i - 1].score) > 1e-12) place = i + 1;
    row.place = place;
  });
  return [...placed, ...rows.filter((r) => r.score === null).sort(byName)]
    .map(({ person, place: at = null, text }) => ({ person, place: at, text }));
}
