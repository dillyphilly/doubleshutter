// Double Shutter game engine - pure logic, no DOM. Port of game.py.

const BOARD_SIZE = 9;
const SINGLE_DIE_THRESHOLD = 6;
const BOTTOM = 0;
const TOP = 1;

export class DoubleShutter {
  constructor() {
    // Row 0 (Bottom): 1..9 | Row 1 (Top): 9..1
    this.board = [
      Array.from({ length: BOARD_SIZE }, (_, i) => i + 1),
      Array.from({ length: BOARD_SIZE }, (_, i) => BOARD_SIZE - i),
    ];
    this.turnCount = 0;
    this.dice = [];
    this.finalScore = null;
    this.rolls = []; // both dice for each turn, kept so a reverted turn rolls the same again
  }

  get currentRoll() { return this.dice.reduce((a, b) => a + b, 0); }
  get isOver() { return this.finalScore !== null; }
  get won() { return this.finalScore === 0; }
  get awaitingMove() { return this.dice.length > 0 && !this.isOver; }
  get diceToRoll() { return this.visibleSum() > SINGLE_DIE_THRESHOLD ? 2 : 1; }

  roll() {
    if (this.isOver || this.dice.length) throw new Error("Cannot roll right now.");
    this.turnCount += 1;
    // Both dice are drawn even when only one is used: a different line of play may need the second.
    const die = () => 1 + Math.floor(Math.random() * 6);
    const pair = (this.rolls[this.turnCount - 1] ??= [die(), die()]);
    this.dice = pair.slice(0, this.diceToRoll);
    if (this.moveOptions().length === 0) this.finalScore = this.score();
    return this.dice;
  }

  // Go back to a saved position ({board, dice, turn}) from earlier in this game.
  restore({ board, dice, turn }) {
    this.board = board.map((r) => [...r]);
    this.dice = [...dice];
    this.turnCount = turn;
    this.finalScore = null;
  }

  // tiles: [{row, index}]
  shut(tiles) {
    if (!this.awaitingMove) throw new Error("No move is pending.");
    const key = (ts) => ts.map((t) => `${t.row}:${t.index}`).sort().join(",");
    const chosen = key(tiles);
    if (!this.moveOptions().some((c) => key(c) === chosen)) {
      throw new Error("Tiles are not a valid combination for this roll.");
    }
    for (const t of tiles) this.board[t.row][t.index] = 0;
    this.dice = [];
    if (this.score() === 0) this.finalScore = 0;
  }

  // A top tile is only visible once the bottom tile in its column is shut.
  visibleBoard() {
    return DoubleShutter.visibleFrom(this.board);
  }

  // What is showing for any raw board (the live one or a saved snapshot).
  static visibleFrom(board) {
    const bottom = board[BOTTOM].map((v) => Math.max(0, v));
    const top = board[TOP].map((v, i) => (v > 0 && board[BOTTOM][i] === 0 ? v : 0));
    return [bottom, top];
  }

  visibleSum() {
    return this.visibleBoard().flat().reduce((a, b) => a + b, 0);
  }

  // Remaining visible tile values joined left-to-right into one number.
  score() {
    const [bottom, top] = this.visibleBoard();
    let digits = "";
    for (let i = 0; i < BOARD_SIZE; i++) {
      if (bottom[i] || top[i]) digits += String(bottom[i] + top[i]);
    }
    return digits ? Number(digits) : 0;
  }

  moveOptions() {
    return DoubleShutter.findCombinations(this.visibleBoard(), this.currentRoll);
  }

  static findCombinations(board, target) {
    const tiles = [];
    board.forEach((row, r) => row.forEach((value, index) => {
      if (value > 0) tiles.push({ row: r, index, value });
    }));
    tiles.sort((a, b) => a.value - b.value);

    const results = [];
    const combo = [];
    const backtrack = (start, remaining) => {
      if (remaining === 0) { results.push([...combo]); return; }
      for (let i = start; i < tiles.length; i++) {
        if (tiles[i].value > remaining) break;
        combo.push(tiles[i]);
        backtrack(i + 1, remaining - tiles[i].value);
        combo.pop();
      }
    };
    backtrack(0, target);
    return results;
  }
}

// ---- Win probability (optimal play) ----------------------------------------
// A position is nine columns, each in one of three states:
//   0 = bottom tile still open, 1 = bottom shut (top tile showing), 2 = both shut.
// That is 3^9 = 19,683 positions, so we memoize the whole game lazily.

// How many ways each two-dice total can occur, out of 36 (index = total).
const TWO_DICE_WAYS = [0, 0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1];

function columnStates(game) {
  return Array.from({ length: BOARD_SIZE }, (_, i) =>
    game.board[BOTTOM][i] > 0 ? 0 : game.board[TOP][i] > 0 ? 1 : 2);
}

function openTiles(states) {
  const tiles = [];
  states.forEach((s, col) => {
    if (s === 0) tiles.push({ col, value: col + 1 });
    else if (s === 1) tiles.push({ col, value: BOARD_SIZE - col });
  });
  return tiles.sort((a, b) => a.value - b.value);
}

const stateKey = (states) => states.reduce((k, s) => k * 3 + s, 0);
const beforeRollMemo = new Map();

// Best chance of shutting the box after rolling `roll` in this position (0 if stuck).
function afterRoll(states, tiles, roll) {
  let best = 0;
  const next = [...states];
  const walk = (start, remaining) => {
    if (remaining === 0) { best = Math.max(best, beforeRoll(next)); return; }
    for (let i = start; i < tiles.length; i++) {
      if (tiles[i].value > remaining) break;
      next[tiles[i].col] += 1;
      walk(i + 1, remaining - tiles[i].value);
      next[tiles[i].col] -= 1;
    }
  };
  walk(0, roll);
  return best;
}

// Chance of shutting the box from this position, before the next roll.
function beforeRoll(states) {
  const key = stateKey(states);
  if (beforeRollMemo.has(key)) return beforeRollMemo.get(key);
  const tiles = openTiles(states);
  let p = 1; // nothing left to shut
  if (tiles.length) {
    const sum = tiles.reduce((a, t) => a + t.value, 0);
    p = 0;
    if (sum > SINGLE_DIE_THRESHOLD) {
      for (let r = 2; r <= 12; r++) p += (TWO_DICE_WAYS[r] / 36) * afterRoll(states, tiles, r);
    } else {
      for (let r = 1; r <= 6; r++) p += afterRoll(states, tiles, r) / 6;
    }
  }
  beforeRollMemo.set(key, p);
  return p;
}

/** Chance of shutting the box with best play, before the next roll. */
export function winChanceBefore(game) {
  return beforeRoll(columnStates(game));
}

/** Chance of shutting the box with best play, now that the current roll is known. */
export function winChanceAfterRoll(game) {
  const states = columnStates(game);
  return afterRoll(states, openTiles(states), game.currentRoll);
}

// ---- Rarest win ------------------------------------------------------------
// The winning game whose dice are least likely to come up. Choices don't count against it: any
// legal move may be taken, so it prefers many small moves on long-shot rolls.
const rarestMemo = new Map();

function rarest(states) {
  const key = stateKey(states);
  if (rarestMemo.has(key)) return rarestMemo.get(key);
  const tiles = openTiles(states);
  let best = { p: tiles.length ? Infinity : 1 }; // Infinity: no way to win from here
  const two = tiles.reduce((a, t) => a + t.value, 0) > SINGLE_DIE_THRESHOLD;
  const next = [...states];
  const cols = [];
  const walk = (roll, start, remaining) => {
    if (remaining === 0) {
      const p = (two ? TWO_DICE_WAYS[roll] / 36 : 1 / 6) * rarest(next).p;
      if (p < best.p) best = { p, roll, cols: [...cols] };
      return;
    }
    for (let i = start; i < tiles.length && tiles[i].value <= remaining; i++) {
      const { col, value } = tiles[i];
      next[col] += 1;
      cols.push(col);
      walk(roll, i + 1, remaining - value);
      cols.pop();
      next[col] -= 1;
    }
  };
  if (tiles.length) {
    for (let roll = two ? 2 : 1; roll <= (two ? 12 : 6); roll++) walk(roll, 0, roll);
  }
  rarestMemo.set(key, best);
  return best;
}

/** The turns of the rarest winning game from the start: [{ roll, tiles: [{row, index, value}] }]. */
export function rarestWin() {
  const states = Array(BOARD_SIZE).fill(0);
  const turns = [];
  while (openTiles(states).length) {
    const { roll, cols } = rarest(states);
    const tiles = cols.map((col) => ({
      row: states[col], index: col, value: states[col] === 0 ? col + 1 : BOARD_SIZE - col,
    }));
    for (const col of cols) states[col] += 1;
    turns.push({ roll, tiles });
  }
  return turns;
}
