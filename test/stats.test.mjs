// Run with: node --test
import test from "node:test";
import assert from "node:assert/strict";
import { DoubleShutter, winChanceBefore, rarestWin } from "../docs/game.js?v=7";
import { analyze, distanceOf, replay, streak, summarize, turnsOf } from "../docs/stats.js";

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
