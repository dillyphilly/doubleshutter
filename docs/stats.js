// Saved games and the stats worked out from them - pure logic, no DOM or storage.
//
// A saved game holds only what happened; everything else is worked out by playing it again:
//   { v: 1, id, started, ended, day, training, turns: [[die, die, [tile, ...]], ...] }
// `day` is the player's local date (YYYY-MM-DD) when the game ended. A tile is row * 9 + column.
// Both dice are kept even when one was used. A turn has no tiles if the game ended on its roll.

import { DoubleShutter, moveChances, winChanceBefore, winChanceAfterRoll } from "./game.js?v=8";

const COLUMNS = 9;
const EPSILON = 1e-12; // rounding noise, far below any real difference between moves

/** The turns to save, from the events of a game (see `replay`) and the dice it rolled. */
export function turnsOf(events, rolls) {
  const turns = [];
  for (const e of events) {
    if (e.kind === "roll") turns.push([...rolls[e.turn - 1], []]);
    else if (e.kind === "shut") turns.at(-1)[2] = e.tiles.map((t) => t.row * COLUMNS + t.index);
  }
  return turns;
}

/**
 * Plays saved turns by the rules and returns the game, throwing if the dice or moves break them.
 * `onEvent(game, kind, tiles)` is called after each roll and move. Working out no win chances, this
 * is quick enough for the server.
 */
export function playTurns(turns, onEvent = () => {}) {
  const game = new DoubleShutter();
  for (const [a, b, codes] of turns) {
    if (![a, b].every((d) => Number.isInteger(d) && d >= 1 && d <= 6)) throw new Error("Invalid dice.");
    game.rolls.push([a, b]);
    game.roll();
    onEvent(game, "roll", null);
    if (!codes.length) continue;
    const visible = game.visibleBoard();
    const tiles = codes.map((code) => {
      if (!Number.isInteger(code)) throw new Error("Invalid tile.");
      const row = Math.floor(code / COLUMNS), index = code % COLUMNS;
      return { row, index, value: visible[row]?.[index] };
    });
    game.shut(tiles);
    onEvent(game, "shut", tiles);
  }
  return game;
}

/**
 * Plays saved turns again. Returns the game and its events: the start, each roll and each move, with
 * the win chance and board after it. Throws if the dice or moves break the rules.
 */
export function replay(turns) {
  const events = [];
  const add = (game, kind, tiles = null) => events.push({
    p: kind === "roll" ? winChanceAfterRoll(game) : winChanceBefore(game),
    kind, turn: game.turnCount, roll: kind === "roll" ? game.currentRoll : null, tiles,
    board: game.board.map((r) => [...r]), dice: [...game.dice],
  });
  add(new DoubleShutter(), "start");
  const game = playTurns(turns, add);
  return { game, events };
}

/** Win chance given up by the moves in `events`, compared with the best move each time (0 to 1). */
export function distanceOf(events) {
  let distance = 0;
  for (let i = 1; i < events.length; i++) {
    if (events[i].kind !== "shut") continue;
    const lost = events[i - 1].p - events[i].p;
    if (lost > EPSILON) distance += lost;
  }
  return distance;
}

// ---- Move score -------------------------------------------------------------
// A move is worth its difficulty, from 0 to 10: how likely someone going on instinct, who leans towards
// the biggest tiles, is to miss the best move. The player keeps all of it for a best move and less the
// more win chance they give up, down to nothing.
const INSTINCT = 4; // how strongly instinct leans towards big tiles
const NOTHING_AT = 0.03; // win chance given up at which a move earns nothing

/** The difficulty of the move `game` is waiting for: 0 when every legal move is as good as the best. */
export function difficultyOf(game) {
  const moves = moveChances(game);
  const best = Math.max(...moves.map((m) => m.p));
  let all = 0, found = 0, worse = false;
  for (const { tiles, p } of moves) {
    const pull = Math.exp((INSTINCT * tiles.reduce((a, t) => a + t.value ** 2, 0)) / game.currentRoll ** 2);
    all += pull;
    if (best - p > EPSILON) worse = true;
    else found += pull;
  }
  return worse ? 10 * (1 - found / all) : 0;
}

/**
 * Rates the move at `events[i]`, which must be a "shut" event: { difficulty, earned, options }, where
 * `earned` is the share of the difficulty the move kept.
 */
export function rateMove(events, i) {
  const before = events[i - 1];
  const game = new DoubleShutter();
  game.board = before.board.map((r) => [...r]);
  game.dice = [...before.dice];
  const difficulty = difficultyOf(game);
  const lost = before.p - events[i].p;
  const credit = lost > EPSILON ? Math.max(0, 1 - lost / NOTHING_AT) : 1;
  return { difficulty, earned: difficulty * credit, options: game.moveOptions().length };
}

/** The difficulty on offer and how much of it was earned, over the moves in `events`. */
export function pointsOf(events) {
  let earned = 0, possible = 0;
  for (let i = 1; i < events.length; i++) {
    if (events[i].kind !== "shut") continue;
    const move = rateMove(events, i);
    earned += move.earned;
    possible += move.difficulty;
  }
  return { earned, possible };
}

/** The move score, from 0 to 100, or null if no move had anything to choose between. */
export const moveScore = ({ earned, possible }) => (possible ? Math.min(100, (100 * earned) / possible) : null);

/** What one saved game amounts to. A game left unfinished is neither won nor finished. */
export function analyze(turns) {
  const { game, events } = replay(turns);
  let lowAt = 0;
  events.forEach((e, i) => { if (e.p < events[lowAt].p) lowAt = i; });
  const distance = distanceOf(events);
  return {
    ...pointsOf(events), won: game.won, finished: game.isOver, distance,
    moves: events.filter((e) => e.kind === "shut").length,
    perfect: game.isOver && distance === 0,
    low: events[lowAt].p, lowAt, // the least likely moment, and which event it was
  };
}

// ---- Days ------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, "0");
const DAY_MS = 86400000;
const dayNumber = (day) => Date.parse(`${day}T00:00:00Z`) / DAY_MS; // UTC, so clock changes don't matter

/** The local calendar date, as YYYY-MM-DD. */
export const localDay = (date = new Date()) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Runs of consecutive days. The current one stays alive until a whole day has been missed. */
export function streak(days, today) {
  const sorted = [...new Set(days)].map(dayNumber).sort((a, b) => a - b);
  let best = 0, run = 0;
  sorted.forEach((n, i) => {
    run = i && n === sorted[i - 1] + 1 ? run + 1 : 1;
    best = Math.max(best, run);
  });
  const alive = sorted.length > 0 && sorted.at(-1) >= dayNumber(today) - 1;
  return { current: alive ? run : 0, best };
}

// ---- Totals ----------------------------------------------------------------
const analyses = new Map(); // by game id: a counted game never changes once saved

// The analysis of a game that counts towards the stats, or null for one that doesn't.
function counted(game) {
  if (game.training) return null;
  let a = analyses.get(game.id);
  if (a === undefined) {
    try { a = analyze(game.turns); } catch { a = null; } // damaged: skip this game, keep the rest
    analyses.set(game.id, a);
  }
  return a;
}

/**
 * The stats as they stood at the end of each calendar day, from the first game to `today`: running
 * totals and streaks, and `dayWins`, the boxes shut on that day alone. The last entry matches
 * `summarize`.
 */
export function timeline(games, today = localDay()) {
  const byDay = new Map();
  for (const game of games) {
    const a = counted(game);
    if (!a) continue;
    if (!byDay.has(game.day)) byDay.set(game.day, []);
    byDay.get(game.day).push(a);
  }
  if (!byDay.size) return [];
  const days = [...byDay.keys()].sort();
  const end = Math.max(dayNumber(today), dayNumber(days.at(-1)));
  const total = { games: 0, wins: 0, moves: 0, distance: 0, earned: 0, possible: 0, perfectGames: 0, perfectWins: 0 };
  let played = 0, shut = 0; // the streaks as of the day before
  const out = [];
  for (let n = dayNumber(days[0]); n <= end; n++) {
    const day = new Date(n * DAY_MS).toISOString().slice(0, 10);
    let finished = 0, dayWins = 0;
    for (const a of byDay.get(day) ?? []) {
      total.games += 1;
      total.moves += a.moves;
      total.distance += a.distance;
      total.earned += a.earned;
      total.possible += a.possible;
      if (!a.finished) continue;
      finished += 1;
      if (a.perfect) total.perfectGames += 1;
      if (!a.won) continue;
      dayWins += 1;
      if (a.perfect) total.perfectWins += 1;
    }
    total.wins += dayWins;
    // Today can still be played, so it doesn't break a streak yet.
    const open = day === today;
    played = finished ? played + 1 : open ? played : 0;
    shut = dayWins ? shut + 1 : open ? shut : 0;
    out.push({ day, ...total, dayWins, playedStreak: played, shutStreak: shut });
  }
  return out;
}

/** All the player's stats. Training games are left out: they show win chances and allow undo. */
export function summarize(games, today = localDay()) {
  const s = {
    games: 0, wins: 0, moves: 0, distance: 0, earned: 0, possible: 0, perfectGames: 0, perfectWins: 0,
    comeback: null, // { game, low, lowAt } for the win that came from the lowest chance
    days: new Map(), // day -> { played, wins }, counting finished games
  };
  for (const game of games) {
    const a = counted(game);
    if (!a) continue;
    s.games += 1;
    s.moves += a.moves;
    s.distance += a.distance;
    s.earned += a.earned;
    s.possible += a.possible;
    if (!a.finished) continue;
    const day = s.days.get(game.day) ?? { played: 0, wins: 0 };
    s.days.set(game.day, day);
    day.played += 1;
    if (a.perfect) s.perfectGames += 1;
    if (!a.won) continue;
    s.wins += 1;
    day.wins += 1;
    if (a.perfect) s.perfectWins += 1;
    if (!s.comeback || a.low < s.comeback.low) s.comeback = { game, low: a.low, lowAt: a.lowAt };
  }
  return addDays(s, today);
}

// What follows from the days alone: the best one and the streaks.
function addDays(s, today) {
  s.bestDay = null; // { day, wins }
  for (const day of [...s.days.keys()].sort()) {
    const { wins } = s.days.get(day);
    if (wins > (s.bestDay?.wins ?? 0)) s.bestDay = { day, wins };
  }
  s.playedStreak = streak(s.days.keys(), today);
  s.shutStreak = streak([...s.days].filter(([, d]) => d.wins).map(([day]) => day), today);
  return s;
}

// ---- Sharing with friends --------------------------------------------------
/** Stats as they are sent to friends: the totals and days, with the id of the best comeback but no games. */
export function pack({ games, wins, moves, distance, earned, possible, perfectGames, perfectWins, days, comeback }) {
  return {
    v: 1, games, wins, moves, distance, earned, possible, perfectGames, perfectWins,
    days: Object.fromEntries([...days].map(([day, { played, wins: shut }]) => [day, [played, shut]])),
    comeback: comeback && { id: comeback.game.id, low: comeback.low, lowAt: comeback.lowAt },
  };
}

/** A friend's stats as `summarize` gives the player's own, except that the comeback has no `game`. */
export const unpack = (packed, today = localDay()) => addDays({
  ...packed, days: new Map(Object.entries(packed.days).map(([day, [played, wins]]) => [day, { played, wins }])),
}, today);
