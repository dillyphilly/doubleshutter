// What friends can compare, and who comes where - pure logic, no DOM or storage.

export const MIN_GAMES = 10; // averages and rates say little before this

/** A distance as points of win chance. A real but tiny loss never reads as zero. */
export function fmtPoints(distance, digits = 1) {
  const text = (distance * 100).toFixed(digits);
  return distance > 0 && Number(text) === 0 ? `<${(10 ** -digits).toFixed(digits)}` : text;
}
export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
// "1 in 24". Under 1 in 10 a whole number is too coarse, so it gets a decimal.
export const fmtRate = (wins, games) => (wins ? `1 in ${+(games / wins).toFixed(games / wins < 10 ? 1 : 0)}` : "–");
export const fmtChance = (p) => `${(p * 100).toFixed(1)}%`;

// `score` is null when there is nothing to rank yet. Scores that are only noise apart are equal.
const count = (key, label, note) => ({ key, label, note, score: (s) => s[key], show: (s) => String(s[key]) });
export const BOARDS = [
  {
    key: "distance", label: "From optimal", note: "Win chance points lost per move. Lower is better.", lowest: true,
    average: true, score: (s) => (s.moves ? s.distance / s.moves : null), show: (s) => fmtPoints(s.distance / s.moves, 2),
  },
  {
    key: "rate", label: "Shut rate", note: "How often a game ends with the box shut.",
    average: true, score: (s) => s.wins / s.games, show: (s) => (s.wins ? fmtRate(s.wins, s.games) : `0 in ${s.games}`),
  },
  count("wins", "Boxes shut", "Every box shut so far."),
  {
    key: "perfectRate", label: "Perfect rate", note: "How often a game is perfect: finished with every move optimal.",
    average: true, score: (s) => s.perfectGames / s.games,
    show: (s) => (s.perfectGames ? fmtRate(s.perfectGames, s.games) : `0 in ${s.games}`),
  },
  count("perfectWins", "Perfect wins", "Perfect games that also shut the box."),
  {
    key: "comeback", label: "Best comeback", note: "The lowest win chance in a game that was won.", lowest: true,
    score: (s) => s.comeback?.low ?? null, show: (s) => fmtChance(s.comeback.low),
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
