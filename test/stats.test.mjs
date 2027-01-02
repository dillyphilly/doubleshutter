// Run with: node --test
import test from "node:test";
import assert from "node:assert/strict";
import { DoubleShutter, winChanceBefore, rarestWin } from "../docs/game.js?v=8";
import { analyze, difficultyOf, distanceOf, moveScore, pack, replay, streak, summarize, timeline, turnsOf, unpack } from "../docs/stats.js";
import { BOARDS, fmtScore, rank } from "../docs/leaderboard.js";
import { cleanStats } from "../src/friends.js";

const code = (tiles) => tiles.map((t) => t.row * 9 + t.index);

// Plays a whole game, choosing the best or worst move for each roll.
function play(best, random) {
  const game = new DoubleShutter();
  const turns = [];
  while (!game.isOver) {
    const pair = [1 + Math.floor(random() * 6), 1 + Math.floor(random() * 6)];
    game.rolls.push(pair);
    game.roll();
    if (game.isOver) { turns.push([...pair, []]); break; }
    const scored = game.moveOptions().map((tiles) => {
      const board = game.board.map((r) => [...r]);
      for (const t of tiles) game.board[t.row][t.index] = 0;
      const p = winChanceBefore(game);
      game.board = board;
      return { tiles, p };
    }).sort((a, b) => b.p - a.p);
    const { tiles } = best ? scored[0] : scored.at(-1);
    turns.push([...pair, code(tiles)]);
    game.shut(tiles);
  }
  return { turns, won: game.won };
}

// Repeatable random numbers.
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = seeded(1);
const bestGames = Array.from({ length: 300 }, () => play(true, random));
const win = bestGames.find((g) => g.won).turns;
const loss = bestGames.find((g) => !g.won).turns;
// Choosing 1 + 2 + 4 for an opening 7 is a mistake.
const sloppy = [[3, 4, [0, 1, 3]]];
const rare = rarestWin().map(({ roll, tiles }) => {
  const a = Math.max(1, roll - 6);
  return [a, Math.max(1, roll - a), code(tiles)];
});

let id = 0;
const saved = (turns, day, extra = {}) => ({ id: `t${id++}`, day, training: false, turns, ...extra });

test("best play is perfect, whether it wins or loses", () => {
  for (const { turns, won } of bestGames) {
    const a = analyze(turns);
    assert.equal(a.won, won);
    assert.equal(a.perfect, true);
    assert.equal(a.distance, 0);
  }
});

test("worst play isn't perfect", () => {
  const games = Array.from({ length: 100 }, () => analyze(play(false, random).turns));
  assert.ok(games.filter((a) => a.perfect).length < 10);
});

test("a mistake costs distance, and an unfinished game is never perfect", () => {
  const a = analyze(sloppy);
  assert.ok(a.distance > 0);
  assert.equal(a.finished, false);
  const start = analyze([[3, 4, []]]);
  assert.equal(start.distance, 0);
  assert.equal(start.perfect, false);
});

test("turns survive being replayed and saved again", () => {
  const { game, events } = replay(win);
  assert.deepEqual(turnsOf(events, game.rolls), win);
  assert.equal(distanceOf(events), 0);
});

test("illegal games are refused", () => {
  assert.throws(() => replay([[3, 4, [0]]])); // a 1 for a roll of 7
  assert.throws(() => replay([[3, 4, [9 + 2]]])); // a top tile that isn't showing
  assert.throws(() => replay([[3, 4, [99]]]));
  assert.throws(() => replay([[0, 7, [6]]]));
  assert.throws(() => replay([[3, 4, []], [3, 4, [6]]])); // rolled again without moving
  assert.throws(() => replay([...win, [1, 1, []]])); // played on after winning
});

test("streaks", () => {
  const days = ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-05", "2027-01-04", "2027-01-05"];
  assert.deepEqual(streak(days, "2027-01-05"), { current: 2, best: 3 });
  assert.deepEqual(streak(days, "2027-01-06"), { current: 2, best: 3 }); // today can still be played
  assert.deepEqual(streak(days, "2027-01-07"), { current: 0, best: 3 });
  assert.deepEqual(streak([], "2027-01-07"), { current: 0, best: 0 });
  assert.equal(streak(["2028-02-28", "2028-02-29", "2028-03-01"], "2028-03-01").current, 3);
});

test("totals", () => {
  const rareWin = saved(rare, "2027-01-02");
  const s = summarize([
    saved(win, "2027-01-01"), saved(loss, "2027-01-02"), rareWin, saved(win, "2027-01-02"),
    saved(loss, "2027-01-03"),
    saved(sloppy, "2027-01-04"), // abandoned: a game, but not a day played
    saved(win, "2027-01-04", { training: true }), // not counted
    saved([[3, 4, [0]]], "2027-01-04"), // damaged: skipped
  ], "2027-01-04");
  assert.equal(s.games, 6);
  assert.equal(s.wins, 3);
  assert.equal(s.perfectGames, 4);
  assert.equal(s.perfectWins, 2);
  assert.deepEqual(s.bestDay, { day: "2027-01-02", wins: 2 });
  assert.equal(s.comeback.game, rareWin);
  assert.deepEqual(s.playedStreak, { current: 3, best: 3 });
  assert.deepEqual(s.shutStreak, { current: 0, best: 2 });
  assert.ok(s.distance > 0);
});

test("friends see the same stats the player does", () => {
  const today = "2027-01-03";
  const games = [saved(win, "2027-01-01"), saved(loss, "2027-01-02"), saved(rare, "2027-01-02"), saved(sloppy, "2027-01-02")];
  for (const list of [games, []]) {
    const own = summarize(list, today);
    const sent = JSON.parse(JSON.stringify(pack(own)));
    assert.deepEqual(cleanStats(sent), sent); // the server takes them as they are
    const seen = unpack(sent, today);
    for (const key of ["games", "wins", "moves", "distance", "earned", "possible", "perfectGames", "perfectWins", "days", "bestDay", "playedStreak", "shutStreak"]) {
      assert.deepEqual(seen[key], own[key], key);
    }
    assert.equal(seen.comeback?.low, own.comeback?.low);
    assert.equal(seen.comeback?.id, own.comeback?.game.id);
  }
});

test("the leaderboard", () => {
  const stats = (extra) => ({
    games: 20, wins: 2, moves: 100, distance: 1, earned: 60, possible: 100, perfectGames: 1, perfectWins: 0, comeback: { low: 0.1 },
    playedStreak: { current: 1 }, shutStreak: { best: 1 }, bestDay: null, ...extra,
  });
  const people = [
    { name: "Ana", stats: stats({}) }, { name: "Dee", stats: null },
    { name: "Ben", stats: stats({ earned: 80.4, wins: 1, comeback: { low: 0.01 } }) },
    { name: "Cal", stats: stats({ games: 9, wins: 9, earned: 100, comeback: null }) }, { name: "Abe", stats: stats({}) },
  ];
  const order = (key) => rank(people, BOARDS.find((b) => b.key === key)).map((r) => [r.person.name, r.place, r.text]);
  assert.deepEqual(order("score"), [ // the highest wins, and too few games has no place
    ["Ben", 1, "80"], ["Abe", 2, "60"], ["Ana", 2, "60"], ["Cal", null, "9 of 10 games"], ["Dee", null, "No games yet"],
  ]);
  assert.deepEqual(order("rate").slice(0, 3), [["Abe", 1, "10.0%"], ["Ana", 1, "10.0%"], ["Ben", 3, "5.0%"]]);
  assert.deepEqual(order("wins")[0], ["Cal", 1, "9"]);
  assert.deepEqual(order("comeback").map((r) => r[2]), ["1.0%", "10.0%", "10.0%", "–", "No games yet"]);
  const old = [{ name: "Eve", stats: stats({ earned: undefined, possible: undefined }) }];
  assert.deepEqual(rank(old, BOARDS[0]).map((r) => [r.place, r.text]), [[null, "–"]]);
  for (const board of BOARDS) assert.equal(rank(people, board).length, 5, board.key);
});

test("the timeline runs day by day and ends where the totals do", () => {
  const games = [saved(win, "2026-03-01"), saved(sloppy, "2026-03-01"), saved(loss, "2026-03-02"), saved(win, "2026-03-04"),
    saved(win, "2026-03-04", { training: true })];
  const days = timeline(games, "2026-03-05");
  assert.deepEqual(days.map((d) => d.day), ["2026-03-01", "2026-03-02", "2026-03-03", "2026-03-04", "2026-03-05"]);
  assert.deepEqual(days.map((d) => d.dayWins), [1, 0, 0, 1, 0]);
  assert.deepEqual(days.map((d) => d.playedStreak), [1, 2, 0, 1, 1]); // today doesn't break it yet
  const totals = summarize(games, "2026-03-05");
  const last = days.at(-1);
  for (const key of ["games", "wins", "moves", "distance", "earned", "possible", "perfectGames", "perfectWins"]) assert.equal(last[key], totals[key], key);
  assert.equal(last.playedStreak, totals.playedStreak.current);
  assert.equal(last.shutStreak, totals.shutStreak.current);
  assert.deepEqual(timeline([], "2026-03-05"), []);
});

test("the move score weighs each move by its difficulty", () => {
  const random = seeded(11);
  let worst = 100;
  for (let i = 0; i < 20; i++) {
    const best = analyze(play(true, random).turns);
    if (best.possible) assert.equal(fmtScore(moveScore(best)), "100");
    const bad = analyze(play(false, random).turns);
    assert.ok(bad.earned >= 0 && bad.earned <= bad.possible);
    assert.ok(bad.possible <= 10 * bad.moves);
    if (bad.possible) worst = Math.min(worst, moveScore(bad));
  }
  assert.ok(worst < 50);
});

test("a move with nothing to choose between has no difficulty", () => {
  const game = new DoubleShutter();
  game.dice = [2]; // only the 2 makes 2
  assert.equal(difficultyOf(game), 0);
  game.dice = [6, 6];
  assert.ok(difficultyOf(game) > 5);
  assert.equal(moveScore({ earned: 0, possible: 0 }), null);
});

test("only a flawless move score reads as 100", () => {
  assert.equal(fmtScore(100), "100");
  assert.equal(fmtScore(99.9), "99");
  assert.equal(fmtScore(0), "0");
});
