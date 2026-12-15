import { DoubleShutter } from "./game.js";

const DIE_FACES = "⚀⚁⚂⚃⚄⚅";
const $ = (id) => document.getElementById(id);
const tileKey = (t) => `${t.row}:${t.index}`;

let game = new DoubleShutter();
let selection = [];

// Build the 2x9 grid once: top row first.
const buttons = [[], []];
for (const row of [1, 0]) {
  const rowEl = document.createElement("div");
  rowEl.className = "row";
  for (let col = 0; col < 9; col++) {
    const btn = document.createElement("button");
    btn.className = "tile";
    btn.addEventListener("click", () => onTile(row, col));
    buttons[row][col] = btn;
    rowEl.appendChild(btn);
  }
  $("board").appendChild(rowEl);
}

// True if some valid combination for this roll contains all the given tiles.
function canExtend(tiles) {
  const want = tiles.map(tileKey);
  return game.moveOptions().some((combo) => {
    const keys = new Set(combo.map(tileKey));
    return want.every((k) => keys.has(k));
  });
}

function onTile(row, index) {
  if (!game.awaitingMove) return;
  const value = game.visibleBoard()[row][index];
  const tile = { row, index, value };
  const existing = selection.findIndex((t) => tileKey(t) === tileKey(tile));

  if (existing >= 0) selection.splice(existing, 1);
  else if (canExtend([...selection, tile])) selection.push(tile);
  else if (canExtend([tile])) selection = [tile]; // start a fresh combination
  else return;

  if (selection.reduce((s, t) => s + t.value, 0) === game.currentRoll) {
    game.shut(selection);
    selection = [];
  }
  render();
}

function roll() {
  if (game.isOver) return newGame();
  if (game.dice.length) return;
  selection = [];
  game.roll();
  render();
}

function newGame() {
  game = new DoubleShutter();
  selection = [];
  render();
}

function render() {
  const visible = game.visibleBoard();
  const selected = new Set(selection.map(tileKey));

  for (const row of [0, 1]) {
    for (let col = 0; col < 9; col++) {
      const btn = buttons[row][col];
      const value = visible[row][col];
      let state;
      if (value) {
        btn.textContent = value;
        const tile = { row, index: col, value };
        if (selected.has(tileKey(tile))) state = "selected";
        else if (game.awaitingMove && !canExtend([...selection, tile]) && !canExtend([tile])) state = "blocked";
        else state = "open";
        btn.disabled = !game.awaitingMove || state === "blocked";
      } else {
        btn.textContent = "";
        btn.disabled = true;
        // A top tile still under its bottom tile is simply absent.
        state = game.board[row][col] === 0 || row === 0 ? "shut" : "hidden";
      }
      btn.className = `tile ${state}`;
    }
  }

  $("dice").textContent = game.dice.map((d) => DIE_FACES[d - 1]).join(" ");

  if (game.dice.length && !game.isOver) {
    const picked = selection.reduce((s, t) => s + t.value, 0);
    $("hint").textContent =
      `Rolled ${game.currentRoll} — pick tiles that add up to ${game.currentRoll}` +
      (picked ? ` (selected ${picked})` : "");
  } else if (game.isOver) {
    $("hint").textContent = game.dice.length
      ? `You rolled ${game.currentRoll} and no tiles add up to it.`
      : "";
  } else {
    const n = game.diceToRoll;
    $("hint").textContent = `Roll ${n} ${n > 1 ? "dice" : "die"}.`;
  }

  $("status").textContent = game.isOver
    ? game.won ? "🥇 You shut the box!!" : `Game over — you scored ${game.finalScore.toLocaleString()}`
    : `Turn ${game.turnCount + (game.dice.length ? 0 : 1)}  ·  Score if stuck: ${game.score().toLocaleString()}`;

  $("roll").textContent = game.isOver ? "Play again" : "Roll";
  $("roll").disabled = !game.isOver && game.dice.length > 0;
}

$("roll").addEventListener("click", roll);
$("new").addEventListener("click", newGame);
$("rules-btn").addEventListener("click", () => $("rules").showModal());
render();
