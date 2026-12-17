import { DoubleShutter } from "./game.js?v=2";

const DIE_FACES = "⚀⚁⚂⚃⚄⚅";
const $ = (id) => document.getElementById(id);
const tileKey = (t) => `${t.row}:${t.index}`;

let game = new DoubleShutter();
let selection = [];

// Build the board once: top row first, then bottom row.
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
  if (!value) return;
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
  shownRoll = null;
  render();
}

function requestNewGame() {
  if (game.turnCount > 0 && !game.isOver) $("confirm-new").showModal();
  else newGame();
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
        state = "open";
        if (selected.has(tileKey(tile))) state = "selected";
        else if (game.awaitingMove && !canExtend([...selection, tile]) && !canExtend([tile])) state = "blocked";
        btn.disabled = !game.awaitingMove || state === "blocked";
        btn.setAttribute("aria-label", `Tile ${value}`);
      } else {
        btn.textContent = "";
        btn.disabled = true;
        // A top tile still waiting under its bottom tile is simply absent.
        const shut = game.board[row][col] === 0 || row === 0;
        state = shut ? "shut" : "hidden";
        btn.setAttribute("aria-label", shut ? "Shut" : "");
        btn.setAttribute("aria-hidden", shut ? "false" : "true");
      }
      btn.className = `tile ${state}`;
    }
  }

  const faces = game.dice.map((d) => DIE_FACES[d - 1]).join(" ");
  const picked = selection.reduce((s, t) => s + t.value, 0);

  if (game.awaitingMove) {
    $("hint").textContent =
      `Tap tiles that add up to ${game.currentRoll}` + (picked ? ` (selected ${picked})` : "");
  } else if (game.isOver && game.dice.length) {
    $("hint").textContent = `You rolled ${faces} (${game.currentRoll}) and no tiles add up to it.`;
  } else {
    $("hint").textContent = "";
  }

  $("status").textContent = game.isOver
    ? game.won ? "🥇 You shut the box!!" : `Game over — you scored ${game.finalScore.toLocaleString()}`
    : `Turn ${game.turnCount + (game.dice.length ? 0 : 1)}  ·  Score if stuck: ${game.score().toLocaleString()}`;

  // One persistent button: it shows the label when idle and the dice, muted and
  // inert, while a move is pending. The shape never leaves the page.
  const rollBtn = $("roll");
  const label = game.isOver
    ? "Play again"
    : `Roll ${game.diceToRoll} ${game.diceToRoll > 1 ? "dice" : "die"}`;
  rollBtn.querySelector(".label").textContent = label;
  rollBtn.dataset.state = game.awaitingMove ? "result" : "idle";
  rollBtn.disabled = game.awaitingMove;
  rollBtn.setAttribute("aria-label", game.awaitingMove ? `Rolled ${game.currentRoll}` : label);

  // Build (and animate) the dice only when a new roll appears, not on every tap.
  const rollKey = game.awaitingMove ? `${game.turnCount}:${game.dice.join(",")}` : null;
  if (rollKey && rollKey !== shownRoll) showDice(game.dice);
  if (rollKey) shownRoll = rollKey;
}

let shownRoll = null;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// Show the real faces right away, with a small, quick settle animation.
function showDice(values) {
  const box = rollBtn_faces();
  box.replaceChildren(...values.map((v) => {
    const die = document.createElement("span");
    die.className = "die";
    die.textContent = DIE_FACES[v - 1];
    return die;
  }));
  if (reducedMotion.matches) return;

  box.classList.remove("rolling");
  void box.offsetWidth; // restart the CSS animation
  box.classList.add("rolling");
}

function rollBtn_faces() {
  return $("roll").querySelector(".faces");
}

$("roll").addEventListener("click", roll);
$("new").addEventListener("click", requestNewGame);
$("confirm-new").addEventListener("close", () => {
  if ($("confirm-new").returnValue === "ok") newGame();
});
$("rules-btn").addEventListener("click", () => $("rules").showModal());

// Show the rules automatically on a first visit.
try {
  if (!localStorage.getItem("ds-seen-rules")) {
    localStorage.setItem("ds-seen-rules", "1");
    $("rules").showModal();
  }
} catch { /* storage unavailable: skip the auto-open */ }

render();
