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
  }

  get currentRoll() { return this.dice.reduce((a, b) => a + b, 0); }
  get isOver() { return this.finalScore !== null; }
  get won() { return this.finalScore === 0; }
  get awaitingMove() { return this.dice.length > 0 && !this.isOver; }
  get diceToRoll() { return this.visibleSum() > SINGLE_DIE_THRESHOLD ? 2 : 1; }

  roll() {
    if (this.isOver || this.dice.length) throw new Error("Cannot roll right now.");
    this.turnCount += 1;
    this.dice = Array.from({ length: this.diceToRoll }, () => 1 + Math.floor(Math.random() * 6));
    if (this.moveOptions().length === 0) this.finalScore = this.score();
    return this.dice;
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
    const bottom = this.board[BOTTOM].map((v) => Math.max(0, v));
    const top = this.board[TOP].map((v, i) => (v > 0 && this.board[BOTTOM][i] === 0 ? v : 0));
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
