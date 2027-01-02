import { DoubleShutter, winChanceBefore, winChanceAfterRoll, rarestWin } from "./game.js?v=8";
import { celebrate, reopenCelebration } from "./celebrate.js?v=6";
import { createTutorial } from "./tutorial.js?v=16";
import { startTour } from "./tour.js?v=4";
import { distanceOf, localDay, moveScore, pointsOf, rateMove, replay, turnsOf } from "./stats.js?v=5";
import { fmtScore } from "./leaderboard.js?v=5";
import { HISTORY_KEYS, clearCurrent, loadCurrent, newId, saveCurrent, saveGame } from "./store.js?v=3";
import { createStatsView } from "./statsview.js?v=20";
import { createSync } from "./sync.js?v=5";
import { cancelStar, createStarMark, flyStar } from "./star.js?v=6";
import { createTally } from "./tally.js?v=11";

const DIE_FACES = "⚀⚁⚂⚃⚄⚅";
const $ = (id) => document.getElementById(id);
const tileKey = (t) => `${t.row}:${t.index}`;

let game = new DoubleShutter();
let selection = [];
// Every event (the start, each roll, each completed move) keeps its win chance and a snapshot of
// the board, so the graph can show any past position.
const snapshot = () => ({ board: game.board.map((r) => [...r]), dice: [...game.dice] });
const startEntry = () => ({ p: winChanceBefore(game), kind: "start", turn: 0, ...snapshot() });
let history = [startEntry()];

// Training mode shows the win chance graph, the feedback on weak moves and undo/revert. It is chosen
// before the first roll and locked for the rest of that game.
let training = false;
try { training = localStorage.getItem("ds-training") === "1"; } catch { /* storage unavailable */ }
const trainingLocked = () => game.rolls.length > 0; // the rolls survive a restart, so the lock does too

// ---- Saving ----------------------------------------------------------------
// The player's game is saved after every event, so closing the page doesn't lose it, and joins their
// history when it ends. Lessons, replays and the hidden rarest win are never saved.
const newRecording = () => ({ id: newId(), started: Date.now() });
let recording = newRecording(); // null while the board shows a game that isn't the player's
let replaying = null; // { game, history, training } of the player's game while a saved one plays back
let savedOk = true; // false once this browser refuses to store something

function savedGame() {
  return {
    v: 1, ...recording, ended: Date.now(), day: localDay(), training, turns: turnsOf(history, game.rolls),
  };
}

function saveProgress() {
  if (ownGame || replaying || !recording) return;
  if (game.isOver) {
    savedOk = saveGame(savedGame());
    clearCurrent();
    sync.changed();
  } else {
    // All the dice, including any that a revert has gone back past.
    savedOk = saveCurrent({ ...savedGame(), rolls: game.rolls });
  }
}

// The player is leaving this game for a new one. Unfinished, it still counts as a game played.
function startRecording() {
  if (recording && !game.isOver && history.length > 1) {
    savedOk = saveGame(savedGame());
    sync.changed();
  }
  clearCurrent();
  recording = newRecording();
}

// Pick up the game that was being played when the page closed.
function resumeGame() {
  const saved = loadCurrent();
  if (!saved) return;
  try {
    const { game: resumed, events } = replay(saved.turns);
    resumed.rolls = saved.rolls;
    recording = { id: saved.id, started: saved.started };
    swapGame({ game: resumed, history: events, training: saved.training });
  } catch { clearCurrent(); }
}

// Time travel: while the graph is scrolled back, the board shows that event's position, read-only.
let historyMode = false;
let viewIndex = null;   // event shown on the board while in history mode
let viewKey = -1;       // what the board last rendered (-1 = live), to skip redundant renders
let viewOverride = null; // a tapped node the board jumps to at once, while the graph glides to it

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

// Large dice over the middle of the board while viewing a past roll. Taps pass through them.
// Pips are drawn (the text die glyphs are thin outlines that get lost over the tiles).
const PIPS = [[4], [2, 6], [2, 4, 6], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]]; // cells of a 3x3
const boardDice = document.createElement("div");
boardDice.className = "board-dice";
boardDice.setAttribute("aria-hidden", "true"); // the hint line says the roll
$("board").appendChild(boardDice);

// Once the win card is closed, this sits over the empty board and brings it back.
const shareWin = document.createElement("button");
shareWin.type = "button";
shareWin.className = "share-win";
shareWin.hidden = true;
shareWin.setAttribute("aria-label", "Share your win");
shareWin.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3"/><path d="m7.5 7.5 4.5-4.5 4.5 4.5"/>'
  + '<path d="M8 11H6v10h12V11h-2"/></svg>';
shareWin.addEventListener("click", reopenCelebration);
$("board").appendChild(shareWin);
let celebratedGame = null; // the game whose win has a card to go back to (never a lesson's)

function showBoardDice(dice, lost) {
  boardDice.classList.toggle("on", !!dice);
  if (!dice) return; // keep the old faces in place while they fade out
  boardDice.classList.toggle("lose", lost);
  boardDice.replaceChildren(...dice.map((value) => {
    const die = document.createElement("div");
    die.className = "big-die";
    die.dataset.value = value;
    for (let cell = 0; cell < 9; cell++) {
      const dot = document.createElement("span");
      if (PIPS[value - 1].includes(cell)) dot.className = "pip";
      die.append(dot);
    }
    return die;
  }));
}

// A move that lowered the win chance drops the loss down the middle of the board (taps pass through)
// and flashes a red border on every tile still showing.
let drop = null;
let flashes = [];
const DROP_MS = 550;

function clearDrop() {
  drop?.remove();
  drop = null;
  flashes.forEach((f) => f.cancel());
  flashes = [];
}

function dropDelta(before, after) {
  clearDrop();
  const lost = tenths(before) - tenths(after);
  const el = drop = document.createElement("div");
  el.className = "delta-drop";
  el.setAttribute("aria-hidden", "true"); // the win chance line announces the change
  el.textContent = `▼ ${lost ? (lost / 10).toFixed(1) : "<0.1"}`;
  $("board").appendChild(el);
  const ring = (alpha) => ({ boxShadow: `inset 0 0 0 2px rgb(224 100 92 / ${alpha})` });
  flashes = game.visibleBoard().flatMap((row, r) => row.flatMap((value, col) => (value
    ? [buttons[r][col].animate([ring(0), { ...ring(0.9), offset: 0.25 }, ring(0)], TWEEN_MS)]
    : [])));
  const fall = (px) => (reducedMotion.matches ? "translate(-50%, -50%)" : `translate(-50%, calc(-50% + ${px}px))`);
  // Starts with the graph's slide and eases out like it, but lasts longer so the number can be read.
  el.animate([{ transform: fall(-14) }, { transform: fall(14) }],
    { duration: DROP_MS, easing: "cubic-bezier(0.33, 1, 0.68, 1)", fill: "both" });
  el.animate([{ opacity: 0 }, { opacity: 0.55, offset: 0.2 }, { opacity: 0.55, offset: 0.7 }, { opacity: 0 }],
    { duration: DROP_MS, fill: "both" }).finished.then(() => el.remove(), () => {});
}

// History cross-fade: whatever differs after `change` fades in while a copy of how it looked fades
// out on top of it, over the same time as the graph's highlights. A fade already running is left to
// finish (the new content just appears), so fast scrubbing never leaves things stuck half faded.
const FADE_MS = 180;
const fadingEls = new WeakSet();
const lookOf = (el) => `${el.className}|${el.innerHTML}`;

function crossFade(els, change) {
  const before = els.map((el) => {
    if (fadingEls.has(el)) return null;
    const style = getComputedStyle(el);
    return {
      el, look: lookOf(el), copy: el.cloneNode(true),
      box: [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight],
      // Copied because an ancestor's class may change under the copy.
      paint: { color: style.color, borderColor: style.borderColor, boxShadow: style.boxShadow, backgroundColor: style.backgroundColor },
      opacity: style.opacity,
    };
  });
  change();
  for (const old of before) {
    if (!old || lookOf(old.el) === old.look) continue;
    const { el, copy, box: [left, top, width, height] } = old;
    Object.assign(copy.style, old.paint, {
      position: "absolute", left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`,
      margin: "0", boxSizing: "border-box", pointerEvents: "none", transition: "none",
    });
    copy.setAttribute("aria-hidden", "true");
    copy.removeAttribute("aria-live");
    el.after(copy);
    fadingEls.add(el);
    copy.animate([{ opacity: old.opacity }, { opacity: 0 }], { duration: FADE_MS, fill: "forwards" });
    el.animate([{ opacity: 0, offset: 0 }], FADE_MS);
    setTimeout(() => { copy.remove(); fadingEls.delete(el); }, FADE_MS);
  }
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
  if (historyMode || !game.awaitingMove) return;
  const value = game.visibleBoard()[row][index];
  if (!value) return;
  const tile = { row, index, value };
  const existing = selection.findIndex((t) => tileKey(t) === tileKey(tile));

  if (existing >= 0) selection.splice(existing, 1);
  else if (canExtend([...selection, tile])) selection.push(tile);
  else if (canExtend([tile])) selection = [tile]; // start a fresh combination
  else return;

  if (selection.reduce((s, t) => s + t.value, 0) === game.currentRoll) {
    const shut = selection.map((t) => ({ row: t.row, index: t.index, value: t.value }));
    game.shut(selection);
    selection = [];
    record("shut", shut);
    // The roll's win chance assumes the best tiles, so any drop means a better move existed.
    const [before, after] = history.slice(-2);
    if (training && after.p < before.p) dropDelta(before.p, after.p);
  } else {
    drawWinProb(); // show the picks so far above Now
  }
  render();
  if (game.isOver) finishGame();
}

// A game played perfectly to the end sends its star to the stats button, ahead of any win card.
async function finishGame() {
  if (tutorial.active) return; // the lesson cheers for itself
  const ended = game;
  if (starGame === ended && distanceOf(history) === 0) {
    const landed = await flyStar({
      from: mark.element, board: $("board"), home: $("stats-btn"),
      delay: ended.won ? 350 : 900, // a lost game holds long enough to read the last roll
      onLiftoff: () => {
        flownGame = ended;
        starGame = null;
        mark.depart();
      },
    });
    if (!landed || game !== ended) return;
  }
  if (ended.won) celebrateWin();
}

function celebrateWin() {
  celebratedGame = game;
  celebrate({ turns: game.turnCount, training, perfect: !training && distanceOf(history) === 0 });
  render(); // brings in the share button behind the card
}

function roll() {
  if (reverting) return;
  // Back from a comeback: to the player's game, under the stats they were watching it from.
  if (replaying) {
    endReplay();
    return statsView.reopen();
  }
  if (historyMode) return revertIndex() === null ? returnToCurrent() : revert(revertIndex());
  if (game.isOver) return newGame();
  if (game.dice.length) return;
  selection = [];
  game.roll();
  record("roll");
  render();
  if (game.isOver) finishGame();
}

function newGame() {
  cancelStar();
  startRecording();
  const old = captureOldGame();
  clearDrop();
  game = new DoubleShutter();
  selection = [];
  shownRoll = null;
  history = [startEntry()];
  resetWinProbView();
  paintMove(0); // the last game's line fades out with it
  render();
  if (old) startIntro(old);
  else drawWinProb();
}

function record(kind, tiles = null) {
  const p = kind === "roll" ? winChanceAfterRoll(game) : winChanceBefore(game);
  history.push({ p, kind, turn: game.turnCount, roll: kind === "roll" ? game.currentRoll : null, tiles, ...snapshot() });
  saveProgress();
  // A new event deselects any pinned point. The old points keep their place (offset by one step)
  // and one pan animation glides to the new latest value, whether or not the graph was scrolled
  // back. The line and the label lane are redrawn together on every frame, so they can't drift.
  const oldPan = panX;
  const from = shown;
  resetWinProbView();
  if (from) startTween(from);
  panX = oldPan + WP_STEP;
  holdNow = oldPan === 0;
  drawWinProb();
  const hold = holdNow;
  panTo(0);
  holdNow = hold && panAnim !== null; // panTo cancels any earlier glide, which clears the flag
}

// ---- Revert ----------------------------------------------------------------
// Reverting goes back to a turn's roll, before any tiles were picked (or to the very start), and
// drops everything after it. The dice are remembered, so only the choices can turn out differently.

// The history entry that reverting from the viewed event returns to, or null when there is nothing
// to undo: that turn's roll is the latest event (still waiting for a move, or it lost the game).
function revertIndex() {
  const { turn } = history[viewIndex];
  const i = turn === 0 ? 0 : history.findIndex((e) => e.kind === "roll" && e.turn === turn);
  return i < history.length - 1 ? i : null;
}

// The revert plays as two steps: the discarded events fade out, then the graph slides Now into its
// new place while the win % updates and the board comes back to life.
const CUT_MS = 220;
let reverting = null; // { index, t0, applied, timer } while those steps play

function revert(index) {
  cancelPanAnim();
  cancelTween();
  cancelIntro();
  clearTimeout(wheelTimer);
  reverting = { index, t0: performance.now(), applied: false, timer: null };
  if (reducedMotion.matches) return finishRevert(); // the board's cross-fade is enough
  const fade = () => {
    if (!reverting || reverting.applied) return;
    drawWinProb();
    requestAnimationFrame(fade);
  };
  fade();
  reverting.timer = setTimeout(() => {
    applyRevert();
    reverting.timer = setTimeout(finishRevert, TWEEN_MS);
  }, CUT_MS);
}

// Step two: drop the discarded events, glide to the new Now and bring the board back.
function applyRevert() {
  const { index } = reverting;
  const oldPan = panX, oldNow = nowIndex(), from = shown;
  reverting.applied = true;
  reverting.t0 = performance.now();

  game.restore(history[index]);
  history = history.slice(0, index + 1);
  saveProgress();
  selection = [];
  shownRoll = null; // the button may still hold a later turn's dice
  historyMode = false; viewIndex = null; viewKey = -1; viewOverride = null;
  scrubIndex = null; pinned = false;
  for (const i of glow.keys()) if (i > index) glow.delete(i);

  // Keep the target node where it is on screen, then glide Now back to it.
  panX = oldPan + (index - oldNow + 1) * WP_STEP;
  if (from) startTween({ ...from, p: history[index].p });
  render();
  panTo(0);
}

// The end of the revert, also used to skip straight there when the player does something else.
function finishRevert() {
  if (!reverting) return;
  clearTimeout(reverting.timer);
  if (!reverting.applied) applyRevert();
  reverting = null;
  cancelPanAnim();
  cancelTween();
  panX = 0;
  drawWinProb();
}
for (const type of ["pointerdown", "keydown", "wheel"]) window.addEventListener(type, finishRevert, { capture: true });

const backToStats = () => "Back to your stats";
const sumText = (tiles) => tiles.map((t) => t.value).join(" + ");

// Renders that move into, through or out of history cross-fade; live play changes at once.
let renderedHistory = false;
function render() {
  if (historyMode) clearDrop(); // it belongs to the live move only
  const fade = historyMode || renderedHistory;
  renderedHistory = historyMode;
  if (!fade) {
    paintBoard();
    tutorial.check();
    return;
  }
  const rollBtn = $("roll");
  rollBtn.classList.add("instant");
  crossFade([...buttons.flat(), boardDice, $("status"), $("hint")], paintBoard);
  // The big button switches at once: its usual CSS transitions are held off for this change.
  void rollBtn.offsetWidth; // apply the new look before transitions come back
  rollBtn.classList.remove("instant");
  tutorial.check();
}

// The chip's words sit in their own element. For the bigger changes (reaching turn 10, and a game ending
// or the next one starting) the chip eases to the new words' width; the words themselves just change.
// The star beside them rides their edge, so wider words never run into it.
const statusLabel = document.createElement("span");
statusLabel.className = "status-label";
let widthAnimations = [];

function setStatus(text) {
  $("status").replaceChildren(statusLabel);
  const was = statusLabel.textContent;
  if (was === text) return;
  const turn = (words) => words.startsWith("Turn ");
  const ended = (words) => words === "Game over" || words.includes("You shut the box");
  const big = (was === "Turn 9" && text === "Turn 10") || (turn(was) && ended(text)) || (ended(was) && turn(text));
  const from = statusLabel.offsetWidth; // part way there, if it is still easing
  widthAnimations.forEach((a) => a.cancel());
  statusLabel.textContent = text;
  const to = statusLabel.offsetWidth;
  if (!big || !from || !to || from === to || reducedMotion.matches) return; // no width: a hidden board
  const timing = { duration: TWEEN_MS, easing: EASE };
  widthAnimations = [
    statusLabel.animate([{ width: `${from}px` }, { width: `${to}px` }], timing),
    // The words are centred, so they overhang the box by half of what it still has to grow.
    mark.element.animate([{ transform: `translateX(${(to - from) / 2}px)` }, { transform: "none" }], timing),
  ];
}

function paintBoard() {
  $("train").setAttribute("aria-disabled", trainingLocked());
  $("new").disabled = !trainingLocked() || !!replaying; // nothing has been rolled, so this game is already new
  const ev = historyMode ? history[viewIndex] : null;
  const board = ev ? ev.board : game.board;
  const visible = DoubleShutter.visibleFrom(board);
  const selected = new Set(selection.map(tileKey));
  // Tiles that were just shut at a "shut" event are drawn as ghosts so you can see the move.
  const ghosts = new Map((ev?.kind === "shut" ? ev.tiles : []).map((t) => [`${t.row}:${t.index}`, t.value]));

  for (const row of [0, 1]) {
    for (let col = 0; col < 9; col++) {
      const btn = buttons[row][col];
      // On a past move, a back tile that the move itself uncovered stays hidden; it appears on the next roll.
      const uncovered = row === 1 && ghosts.has(`0:${col}`);
      const value = uncovered ? 0 : visible[row][col];
      let state;
      if (value) {
        btn.textContent = value;
        const tile = { row, index: col, value };
        btn.setAttribute("aria-label", `Tile ${value}`);
        btn.removeAttribute("aria-hidden");
        if (ev) {
          state = "past"; // history is read-only: every tile is muted and inert
          btn.disabled = true;
        } else {
          state = "open";
          if (selected.has(tileKey(tile))) state = "selected";
          else if (game.awaitingMove && !canExtend([...selection, tile]) && !canExtend([tile])) state = "blocked";
          btn.disabled = !game.awaitingMove || state === "blocked";
        }
      } else {
        btn.textContent = "";
        btn.disabled = true;
        // A top tile still waiting under its bottom tile is simply absent.
        const shut = board[row][col] === 0 || row === 0;
        state = shut ? "shut" : "hidden";
        btn.setAttribute("aria-label", shut ? "Shut" : "");
        btn.setAttribute("aria-hidden", shut ? "false" : "true");
        const ghost = ghosts.get(`${row}:${col}`);
        if (ghost) {
          state = "shut ghost";
          btn.textContent = ghost;
          btn.setAttribute("aria-label", `Shut tile ${ghost}`);
        }
      }
      btn.className = `tile ${state}`;
    }
  }

  const rollBtn = $("roll");
  const status = $("status");
  // A dice-red outline marks the roll that lost the game.
  const lostRoll = game.isOver && !game.won && viewIndex === history.length - 1;
  showBoardDice(ev?.kind === "roll" ? ev.dice : null, lostRoll);
  shareWin.hidden = !!ev || !game.won || celebratedGame !== game;
  // Viewing the deciding event: the text and button take its red or green.
  const decided = !!ev && game.isOver && viewIndex === history.length - 1;
  for (const el of [$("board"), status, $("hint"), rollBtn]) {
    el.classList.toggle("win", decided && game.won);
    el.classList.toggle("lose", decided && !game.won);
  }

  if (ev) {
    // Viewing a past event: muted board, a hint describing what happened, and a way back.
    $("hint").textContent = ev.kind === "roll" ? `You rolled ${ev.roll}`
      : ev.kind === "shut" ? `You shut ${sumText(ev.tiles)}` : "";
    setStatus(ev.kind === "start" ? "Viewing start" : `Viewing turn ${ev.turn}`);
    status.classList.add("history", "chip");
    paintStar();
    $("hint").classList.add("history");
    const target = replaying ? null : revertIndex();
    const label = replaying ? backToStats() : target === null ? "Back to current"
      : target === 0 ? "Restart game" : `Revert to turn ${history[target].turn}`;
    rollBtn.querySelector(".label").textContent = label;
    rollBtn.dataset.state = "history";
    rollBtn.disabled = false;
    rollBtn.setAttribute("aria-label", target === null && !replaying ? "Back to current position" : label);
    return;
  }
  status.classList.remove("history");
  $("hint").classList.remove("history");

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

  setStatus(replaying ? "Your best comeback" : game.isOver
    ? game.won ? "🥇 You shut the box!!" : "Game over"
    : `Turn ${game.turnCount + (game.dice.length ? 0 : 1)}`);
  status.classList.toggle("chip", !game.won || !!replaying); // the win message stays a plain line
  paintStar();

  // One persistent button: it shows the label when idle and the dice, muted and
  // inert, while a move is pending. The shape never leaves the page.
  const label = replaying ? backToStats() : game.isOver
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

// A quiet star by the turn number while no move has been weaker than the best one, in place of a
// running score. Once one has been, the star goes and a total of what the weaker moves gave up shows outside the chip.
// Both only look back, so they give nothing away about the next move. Training mode, with its own
// feedback, has neither.
const mark = createStarMark();
const tally = createTally();
// The basics lesson shows the star and the red total on its own board. Skipping ahead clears that board's
// history, so what its moves had given up is carried over.
let lessonChip = false;
let carried = 0;
let talliedGame = null; // the game the chip last showed, so only a change within it animates
let starGame = null; // the game whose star is in the chip
let flownGame = null; // the finished game whose star has left for the stats button
function paintStar() {
  const own = lessonChip || !tutorial.active && !ownGame && recording && !replaying; // ownGame: a lesson's board
  const perfect = own && !training && carried + distanceOf(history) === 0;
  const over = perfect && game.isOver;
  $("perfect").textContent = over ? "Perfect game!" : ""; // for screen readers; the flight shows it
  if (perfect && !(over && flownGame === game)) {
    const arriving = starGame !== game;
    const again = arriving && starGame !== null; // the last game's star is still there, as after a restart
    starGame = game;
    mark.show($("status"), arriving, again);
  } else if (own && !perfect) {
    if (starGame === game) mark.lose($("status")); // a weaker move or training mode: it bows out, once
    else mark.keep($("status"));
    starGame = null;
  } else {
    starGame = null;
    if (own && flownGame === game) mark.keep($("status")); // the room it left is still closing
    else mark.hide();
  }
  paintTally(own && !training);
  paintScore(own && !training && !historyMode && game.isOver);
}

// The number stays in place while the line fades out.
function paintScore(over) {
  const score = over ? moveScore(pointsOf(history)) : null;
  const line = $("game-score");
  if (score !== null) {
    const text = fmtScore(score);
    if (line.querySelector("b")?.textContent !== text || !line.classList.contains("on")) {
      const number = document.createElement("b");
      number.textContent = text;
      line.replaceChildren("Move score ", number);
    }
  }
  line.classList.toggle("on", score !== null);
}

// Training mode: how hard the move on show was, from 0 to 10, and how much of that it kept.
function paintMove(i) {
  const line = $("wp-move");
  const shown = !tutorial.active && history[i]?.kind === "shut";
  line.classList.toggle("on", shown);
  if (!shown) return;
  const { difficulty, earned, options } = rateMove(history, i);
  if (!difficulty) return line.replaceChildren(options > 1 ? "Every move was best" : "Only one move");
  const number = (value, className = "") => {
    const b = document.createElement("b");
    b.className = className;
    b.textContent = value > 0 ? value.toFixed(1) : "0";
    return b;
  };
  const kind = difficulty >= 6 ? "Hard move" : difficulty >= 3 ? "Tricky move" : "Easy move";
  line.replaceChildren(`${kind} `, number(difficulty), " · scored ", number(earned, earned < difficulty ? "missed" : ""));
}

function paintTally(counting) {
  if (!counting) {
    talliedGame = null;
    return tally.hide();
  }
  const distance = carried + distanceOf(history);
  // A shut box settles it: what was given up no longer matters.
  if (distance && !game.won) tally.show($("status"), distance, talliedGame === game);
  else tally.clear($("status"));
  talliedGame = game;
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

// The graph has one slot past the last event: "Now", the live position. So events are indices
// 0..length-1 (all viewable in history) and Now is index `length`.
const nowIndex = () => history.length;

// The slot centered on the graph, from its scroll position.
const centeredIndex = () => {
  const now = nowIndex();
  return Math.min(now, Math.max(0, now - Math.round(panX / WP_STEP)));
};

// Called whenever the graph is redrawn: keeps the board in step with the centered event.
function syncView() {
  if (historyMode && viewOverride === null && centeredIndex() === nowIndex()) historyMode = false;
  const key = historyMode ? (viewOverride ?? centeredIndex()) : -1;
  if (key === viewKey) return;
  viewKey = key;
  viewIndex = historyMode ? key : null;
  render();
}

// A user pan (drag, wheel, tap, coast) starts time travel; it ends when the graph is back on Now.
// Passing a node index (a tap) shows that node's board immediately instead of waiting for the glide.
function enterHistory(override = null) {
  historyMode = true;
  viewOverride = override;
}

function returnToCurrent() {
  viewOverride = null;
  unpin();
  panTo(0, Math.min(700, Math.max(300, panX * 2)));
}

// ---- Win chance sparkline -------------------------------------------------
const SVGNS = "http://www.w3.org/2000/svg";
const WP_BASE_STEP = 62; // px between events, before WP_GRAPH_SCALE (about 80px on a portrait phone)
let WP_STEP = WP_BASE_STEP;
let wpScale = 1;        // grows with the chart width (landscape, tablets)
const WP_GRAPH_SCALE = 1.3; // the graph is drawn this much larger than the number under it
const WP_BASE_LANE = 24; // height of the label lane above the plot
const WP_BASE_PAD = 14; // vertical room so the biggest dot, its stroke and glow are never clipped
const WP_MIN_SPAN = 0.06; // never zoom tighter than 6 percentage points
let scrubIndex = null;  // index being inspected, or null for "latest"
let pinned = false;     // a tapped point stays selected until the next event
let panX = 0;           // how far the graph is dragged back toward the start, in px

// After each event the newest node travels to its value while the y-axis rescales with it.
const TWEEN_MS = 260;          // matches the sideways glide
const EASE = "cubic-bezier(0.333, 0, 0.667, 1)"; // the same curve as the training switch
let tween = null;              // { t0, lo, hi, p }: where the current animation started
let tweenFrame = null;
let shown = null;              // { lo, hi, p } as last drawn

// A lesson can bring the last event to the middle, in place of Now, while its card talks about it.
let lead = 0; // how far the graph has moved over, from 0 to 1 slot
let leadTo = 0;
let leadFrame = null;

function focusLast(on) {
  if (leadTo === +on) return;
  leadTo = +on;
  cancelAnimationFrame(leadFrame);
  const from = lead, t0 = performance.now();
  const step = (now) => {
    const t = reducedMotion.matches ? 1 : Math.min(1, Math.max(0, now - t0) / TWEEN_MS);
    lead = from + (leadTo - from) * easeOut(t);
    drawWinProb();
    if (t < 1) leadFrame = requestAnimationFrame(step);
  };
  leadFrame = requestAnimationFrame(step);
}

// New game: the old game fades out, then Now glides to the starting height while the new start
// node slides out of it. All times are in ms from the start.
const INTRO_FADE_MS = 150;
const INTRO_GLIDE = { at: 150, dur: 200 };
const INTRO_EMERGE = { at: 250, dur: 200 };
let intro = null; // { t0, fromY, panned, ghost, labels }: what is left of the old game
let introFrame = null;

const easeOut = (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

function cancelIntro() {
  if (introFrame) cancelAnimationFrame(introFrame);
  intro = introFrame = null;
}

// Copy what is on screen before the old game is thrown away.
function captureOldGame() {
  const svg = $("wp-svg");
  const head = svg.querySelector(".head");
  if (!training || !head || history.length < 2) return null; // nothing to see, nothing to animate
  const panned = panX !== 0;
  const ghost = svgEl("g", {});
  ghost.append(...[...svg.childNodes].map((n) => n.cloneNode(true)));
  // Now persists through the animation. If scrolled back it is off center, so it fades with the rest.
  if (!panned) ghost.querySelectorAll(".head, .pulse").forEach((el) => el.remove());
  const labels = $("wp-labels").firstElementChild?.cloneNode(true);
  const shownDelta = $("wp-delta");
  const oldDelta = shownDelta.querySelector(".delta-text").textContent;
  const delta = oldDelta ? { text: oldDelta, cls: shownDelta.className } : null;
  const shownNum = $("wp-num");
  const num = { text: shownNum.querySelector(".num-text").textContent, color: getComputedStyle(shownNum).color };
  return { fromY: +head.getAttribute("cy"), panned, ghost, labels, delta, num };
}

function startIntro(old) {
  intro = { ...old, t0: performance.now() };
  const end = reducedMotion.matches ? 2 * INTRO_FADE_MS : INTRO_EMERGE.at + INTRO_EMERGE.dur;
  const step = () => {
    const done = performance.now() - intro.t0 >= end;
    if (done) intro = null;
    drawWinProb();
    introFrame = done ? null : requestAnimationFrame(step);
  };
  drawWinProb();
  introFrame = requestAnimationFrame(step);
}

// One frame of the new game animation. `toY` is the starting height and `startX` the start node's slot.
function drawIntro(svg, { w, nowX, startX, toY, hasBaseline, baseY }) {
  const t = performance.now() - intro.t0;
  const still = reducedMotion.matches; // only fades: no glide, no slide
  const fading = t < INTRO_FADE_MS;
  const out = fading ? 1 - t / INTRO_FADE_MS : 0;
  const glide = still ? (fading ? 0 : 1) : easeOut((t - INTRO_GLIDE.at) / INTRO_GLIDE.dur);
  const emerge = still ? 1 : easeOut((t - INTRO_EMERGE.at) / INTRO_EMERGE.dur);
  const y = intro.fromY + (toY - intro.fromY) * glide;
  const scene = svgEl("g", { opacity: still && !fading ? easeOut((t - INTRO_FADE_MS) / INTRO_FADE_MS) : 1 });

  if (fading) {
    intro.ghost.setAttribute("opacity", out);
    svg.append(intro.ghost);
  } else {
    if (hasBaseline) scene.append(svgEl("line", { class: "base", x1: 0, x2: w, y1: baseY, y2: baseY }));
    scene.append(svgEl("line", { class: "future", x1: nowX, x2: w, y1: y, y2: y }));
    if (still || t >= INTRO_EMERGE.at) {
      const sx = nowX + (startX - nowX) * emerge;
      scene.append(svgEl("line", { class: "pending", x1: sx, x2: nowX, y1: y, y2: y }));
      scene.append(svgEl("circle", { class: "pt shut", cx: sx, cy: y, r: 3.5 * wpScale }));
    }
  }
  // Now, drawn last so the start node comes out from underneath it.
  const now = svgEl("g", { opacity: intro.panned && fading ? 1 - out : 1 });
  const pulse = svgEl("circle", { class: "pulse", cx: nowX, cy: y, r: 6 * wpScale });
  pulse.style.animationDelay = `-${Math.round(performance.now() % 2000)}ms`;
  now.append(pulse, svgEl("circle", { class: "head", cx: nowX, cy: y, r: 5.5 * wpScale }));
  scene.append(now);
  svg.append(scene);

  if (fading && intro.labels) intro.labels.style.opacity = out;
  $("wp-labels").replaceChildren(...(fading && intro.labels ? [intro.labels] : []));
  updateWinProbText();
  // The percentage fades out with the old game, then the starting one fades in. Only the text fades,
  // not its chip, so it sits in a span that the next normal update replaces.
  const text = $("wp-num").querySelector(".num-text");
  if (fading) { text.textContent = intro.num.text; text.style.color = intro.num.color; }
  text.style.opacity = fading ? out : easeOut((t - INTRO_FADE_MS) / INTRO_FADE_MS);
  // The old delta fades out with the old game (the new game has none yet).
  if (fading && intro.delta) {
    const delta = $("wp-delta");
    delta.className = intro.delta.cls;
    const deltaText = delta.querySelector(".delta-text");
    deltaText.textContent = intro.delta.text;
    deltaText.style.opacity = out;
  }
}

// Selection highlights (bar, dot, label) fade in on the selected node and out of the one before. The
// graph is redrawn from scratch each frame, so their strength is tracked here rather than in CSS.
const GLOW_MS = 180;
const glow = new Map(); // node index -> strength, 0..1
let glowAt = null;      // time of the last step while a fade is running
let glowFrame = null;

function stepGlow() {
  const now = performance.now();
  const step = glowAt === null ? 0 : Math.min(48, now - glowAt) / GLOW_MS;
  if (scrubIndex !== null && !glow.has(scrubIndex)) glow.set(scrubIndex, 0);
  let fading = false;
  for (const [i, level] of glow) {
    const on = i === scrubIndex;
    const next = on ? Math.min(1, level + step) : Math.max(0, level - step);
    if (!on && next === 0) glow.delete(i);
    else glow.set(i, next);
    if (next !== (on ? 1 : 0)) fading = true;
  }
  glowAt = fading ? now : null;
  if (fading && !glowFrame) glowFrame = requestAnimationFrame(() => { glowFrame = null; drawWinProb(); });
}

function clearGlow() {
  glow.clear();
  glowAt = null;
}

// Eased progress of the animation, 1 when there is none.
function tweenProgress() {
  if (!tween) return 1;
  const t = Math.min(1, Math.max(0, (performance.now() - tween.t0) / TWEEN_MS));
  return 1 - (1 - t) ** 3;
}

function cancelTween() {
  if (tweenFrame) cancelAnimationFrame(tweenFrame);
  tween = tweenFrame = null;
}

function startTween(from) {
  cancelTween();
  if (reducedMotion.matches) return;
  tween = { ...from, t0: performance.now() };
  const step = () => {
    const done = performance.now() - tween.t0 >= TWEEN_MS;
    if (done) tween = null;
    if (!panAnim) drawWinProb(); // a running glide already redraws every frame
    tweenFrame = done ? null : requestAnimationFrame(step);
  };
  tweenFrame = requestAnimationFrame(step);
}

const svgEl = (name, attrs = {}) => {
  const el = document.createElementNS(SVGNS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

// Win chance in tenths of a percent, so deltas never pick up float noise.
const tenths = (p) => Math.round(p * 1000);

function fmtPct(p) {
  if (p >= 1) return "100%";
  if (p <= 0) return "0%";
  const t = tenths(p);
  return t < 1 ? "<0.1%" : t > 999 ? ">99.9%" : `${(t / 10).toFixed(1)}%`;
}

const tileWord = (t) => `${t.row === 1 ? "top" : "bottom"} ${t.value}`;

// Spoken/aria description of one event (the visible labels live on the graph itself).
function describeEvent(e) {
  if (e.kind === "start") return "Start";
  if (e.kind === "roll") return `Turn ${e.turn}, rolled ${e.roll}`;
  return `Turn ${e.turn}, shut ${e.tiles.map(tileWord).join(", ")}`;
}

// A mini tile: bottom-row tiles use the board's tile color, top-row (revealed) tiles are purple.
function miniTile(t) {
  const chip = document.createElement("span");
  chip.className = `mini ${t.row === 1 ? "top" : "bottom"}`;
  chip.textContent = t.value;
  return chip;
}

// The label above one node: the roll total, or the tiles that were shut, in the order they were picked.
// A move is at most six tiles (1+1+2+2+3+3 = 12), which the node spacing has room for.
function eventLabel(e, selected) {
  const el = document.createElement("div");
  el.className = `wp-ev ${e.kind}${selected ? " sel" : ""}`;
  if (e.kind === "roll") el.textContent = e.roll;
  else el.append(...e.tiles.map(miniTile));
  return el;
}

function drawWinProb() {
  const chart = $("wp-chart");
  const svg = $("wp-svg");
  const w = chart.clientWidth;
  if (!w) return;
  // Scale the whole component with its width, like the board tiles do.
  // A wide window that isn't tall gets a smaller graph, so its number stays on screen: 480px is about what
  // the page above it takes, and 170px what each step of scale adds.
  const k = Math.min(2, Math.max(1, Math.min(w / 420, (innerHeight - 480) / 170))); // the number and delta scale by this alone
  wpScale = k * WP_GRAPH_SCALE;
  // The pan is in px, so rescale it with the spacing: a resize or rotation keeps the same node centered.
  const oldStep = WP_STEP;
  WP_STEP = WP_BASE_STEP * wpScale;
  panX *= WP_STEP / oldStep;
  $("winprob").style.setProperty("--k", k.toFixed(3));
  $("winprob").style.setProperty("--g", wpScale.toFixed(3));
  const h = chart.clientHeight;
  if (!h) return;
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.replaceChildren();

  const cx = w / 2;
  const last = history.length - 1;
  const now = nowIndex();
  const x = (i) => cx + (i - now + lead) * WP_STEP + panX;
  // Just after a new event, Now stays put at the center while the line shifts left behind it.
  const nowX = holdNow ? cx + lead * WP_STEP : x(now);
  // Zoom the y-axis to the whole game so small swings are easy to see and panning never rescales it.
  const all = history.map((e) => e.p);
  let lo = Math.min(...all), hi = Math.max(...all);
  const span = Math.max(hi - lo, WP_MIN_SPAN);
  const mid = (hi + lo) / 2;
  lo = mid - span / 2; hi = mid + span / 2;
  // Keep the axis inside 0-100% so a 0% (or 100%) result rests exactly on the baseline.
  if (lo < 0) { hi -= lo; lo = 0; }
  if (hi > 1) { lo -= hi - 1; hi = 1; }
  const hasBaseline = lo === 0;
  // Mid-animation, the axis and the newest node are part-way from where they were.
  const progress = tweenProgress();
  const lerp = (from, to) => from + (to - from) * progress;
  let lastP = history[last].p;
  if (tween) { lo = lerp(tween.lo, lo); hi = lerp(tween.hi, hi); lastP = lerp(tween.p, lastP); }
  shown = { lo, hi, p: lastP };
  const pAt = (i) => (i === last ? lastP : history[i].p);
  const pad = WP_BASE_PAD * wpScale;
  const lane = WP_BASE_LANE * wpScale;          // label lane sits above the plot
  const plotTop = lane + pad;
  const y = (p) => plotTop + (1 - (p - lo) / (hi - lo)) * (h - plotTop - pad);

  if (intro) {
    drawIntro(svg, { w, nowX, startX: x(0), toY: y(lastP), hasBaseline, baseY: y(0) });
    return;
  }

  if (hasBaseline) svg.append(svgEl("line", { class: "base", x1: 0, x2: w, y1: y(0), y2: y(0) }));
  const nowY = y(lastP); // nothing has changed since the last event
  if (nowX < w) svg.append(svgEl("line", { class: "future", x1: nowX, x2: w, y1: nowY, y2: nowY }));

  const slide = svgEl("g", { class: "slide" });
  // While reverting: first everything after the target fades out, then the new Now fades in.
  const elapsed = reverting ? performance.now() - reverting.t0 : 0;
  const cutting = !!reverting && !reverting.applied;
  const keep = cutting ? reverting.index : last; // last node that is staying
  const cutLevel = cutting ? Math.max(0, 1 - elapsed / CUT_MS) : 1;
  const nowLevel = reverting?.applied ? Math.min(1, elapsed / TWEEN_MS) : cutLevel;
  const level = (i) => (i > keep ? cutLevel : 1);
  const tail = svgEl("g", { opacity: cutLevel });
  const ahead = svgEl("g", { opacity: nowLevel }); // the Now marker
  const trace = (from, to) => {
    const pts = [];
    for (let i = from; i <= to; i++) pts.push(`${x(i).toFixed(1)},${y(pAt(i)).toFixed(1)}`);
    return pts;
  };
  for (const [g, from, to] of [[slide, 0, keep], [tail, keep, last]]) {
    const pts = trace(from, to);
    if (pts.length < 2) continue;
    const bottom = h - pad;
    g.append(svgEl("path", {
      class: "area", d: `M${pts[0]} L${pts.slice(1).join(" L")} L${x(to)},${bottom} L${x(from)},${bottom} Z`,
    }));
    g.append(svgEl("path", { class: "line", d: `M${pts[0]} L${pts.slice(1).join(" L")}` }));
  }
  slide.append(tail);
  // Dashed run from the last event to Now. It goes under the nodes, so it never crosses the last one.
  const run = svgEl("g", { opacity: nowLevel });
  slide.insertBefore(run, tail);
  run.append(svgEl("line", { class: "pending", x1: x(last), x2: nowX, y1: nowY, y2: nowY }));
  // Rolls are hollow dots, completed moves are filled. Every event is a tappable node.
  // Once the game is decided, the final event is colored red (loss) or green (win), selected or not.
  const result = (i) => (game.isOver && i === last ? (game.won ? "win" : "lose") : "");
  for (let i = 0; i <= last; i++) {
    const kind = history[i].kind === "roll" ? "" : "shut";
    (i > keep ? tail : slide).append(svgEl("circle", {
      class: `pt ${kind} ${result(i)}`, cx: x(i), cy: y(pAt(i)), r: 3.5 * wpScale,
    }));
  }
  // Now: always a gray ring with a soft pulse, so it never reads as a past or final event.
  const pulse = svgEl("circle", { class: "pulse", cx: nowX, cy: nowY, r: 6 * wpScale });
  pulse.style.animationDelay = `-${Math.round(performance.now() % 2000)}ms`; // survives redraws
  ahead.append(pulse, svgEl("circle", { class: "head", cx: nowX, cy: nowY, r: 5.5 * wpScale }));
  slide.append(ahead);
  svg.append(slide);

  stepGlow();
  for (const [i, strength] of glow) {
    if (i > last) continue;
    const g = svgEl("g", { opacity: strength * level(i) });
    g.append(svgEl("line", { class: `cursor ${result(i)}`, x1: x(i), x2: x(i), y1: lane, y2: h }));
    g.append(svgEl("circle", { class: `cursor-dot ${history[i].kind === "roll" ? "roll" : ""} ${result(i)}`, cx: x(i), cy: y(history[i].p), r: 4 * wpScale }));
    svg.append(g);
  }

  // Labels above each node (the start node has none).
  const labels = document.createElement("div");
  labels.className = "slide wp-labels-inner";
  for (let i = 1; i <= last; i++) {
    if (x(i) < -WP_STEP * 2 || x(i) > w + WP_STEP * 2) continue;
    const place = (selected) => {
      const el = eventLabel(history[i], selected);
      if (result(i)) el.classList.add(result(i));
      el.style.left = `${x(i)}px`;
      el.style.opacity = level(i);
      labels.append(el);
      return el;
    };
    place(false);
    // The highlighted copy cross-fades over the plain one.
    const strength = glow.get(i);
    if (strength !== undefined) place(true).style.opacity = strength * level(i);
  }
  // Above Now: the tiles picked so far for the pending roll, drawn faintly until the move completes.
  if (game.awaitingMove && selection.length) {
    const el = document.createElement("div");
    el.className = "wp-ev pending";
    el.append(...selection.map(miniTile));
    el.style.left = `${nowX}px`;
    labels.append(el);
  }
  $("wp-labels").replaceChildren(labels);

  syncView();
  updateWinProbText();
}

function updateWinProbText() {
  const last = history.length - 1;
  // While viewing a past turn the number follows the node on the board (or the selected one).
  const i = scrubIndex ?? (historyMode ? viewIndex : last);
  $("winprob").classList.toggle("history", historyMode || scrubIndex !== null);
  const e = history[i];
  const prev = i > 0 ? history[i - 1].p : null;
  const numText = $("wp-num").querySelector(".num-text");
  const deltaText = $("wp-delta").querySelector(".delta-text");
  numText.style.cssText = deltaText.style.cssText = ""; // the new game animation styles these
  // Inspecting the deciding event: the number takes its red or green, like the node's highlights.
  const decided = game.isOver && i === last && (historyMode || scrubIndex !== null);
  $("wp-num").classList.toggle("win", decided && game.won);
  $("wp-num").classList.toggle("lose", decided && !game.won);

  const delta = $("wp-delta");
  let change = 0;
  if (prev !== null) change = tenths(e.p) - tenths(prev);
  const mag = (Math.abs(change) / 10).toFixed(1);
  const num = fmtPct(e.p);
  const deltaValue = prev === null ? "" : change > 0 ? `▲ ${mag}` : change < 0 ? `▼ ${mag}` : "– 0.0";
  numText.textContent = num;
  delta.className = change > 0 ? "up" : change < 0 ? "down" : "flat";
  deltaText.textContent = deltaValue;

  updateArrows();
  paintMove(i);

  // The graph labels are visual only; screen readers get the selected event here.
  $("wp-live").textContent = (scrubIndex !== null ? `${describeEvent(e)}. ` : "") +
    `Win chance ${fmtPct(e.p)}` + (change ? `, ${change > 0 ? "up" : "down"} ${mag}` : "");
}

const maxPan = () => (history.length > 1 ? nowIndex() * WP_STEP : 0);
const clampPan = (v) => Math.min(maxPan(), Math.max(0, v));

// The slot nearest to a pointer x position.
function indexAt(clientX) {
  const rect = $("wp-chart").getBoundingClientRect();
  const now = nowIndex();
  if (!hasEvents()) return now; // taps and hovers stay on Now
  const raw = now + Math.round((clientX - rect.left - rect.width / 2 - panX) / WP_STEP - lead);
  return Math.min(now, Math.max(0, raw));
}

function selectIndex(i, pin) {
  const next = i === nowIndex() ? null : i; // Now is never "selected"
  if (next === scrubIndex && pin === pinned) return;
  scrubIndex = next;
  pinned = pin && next !== null;
  drawWinProb();
}

function endScrub() {
  if (pinned || scrubIndex === null) return;
  scrubIndex = null;
  drawWinProb();
}

// The arrows move one node at a time. `stepTarget` is where the graph is heading, so quick taps add up
// even while it is still gliding.
let stepTarget = null;
const stepPosition = () => stepTarget ?? scrubIndex ?? (historyMode ? centeredIndex() : nowIndex());

// Before the first roll there is nothing to look back at, so the start node is not reachable yet.
const hasEvents = () => history.length > 1;

function updateArrows() {
  $("wp-prev").disabled = !hasEvents() || stepPosition() <= 0;
  $("wp-next").disabled = stepPosition() >= nowIndex();
}

// Show a node's board and glide it to the center. `select` also pins it (bar and highlights); arrow
// presses leave that until release, like a scroll. Now returns to live play.
function goToNode(i, select = true) {
  if (i === nowIndex()) returnToCurrent();
  else {
    if (select) selectIndex(i, true);
    else { pinned = false; scrubIndex = null; }
    enterHistory(i);
    syncView(); // show that node's board right away, not a frame later
    panTo((nowIndex() - i) * WP_STEP, 260, () => { viewOverride = null; });
  }
  stepTarget = i;
  updateArrows();
}

function stepNode(dir, select = false) {
  if (tween || intro) { cancelTween(); cancelIntro(); drawWinProb(); }
  if (!hasEvents()) return;
  const from = stepPosition();
  const to = Math.min(nowIndex(), Math.max(0, from + dir));
  if (to !== from) goToNode(to, select);
}

// Glide the graph so the pinned point sits at the center.
let panAnim = null;
let holdNow = false;
function cancelPanAnim() { if (panAnim) cancelAnimationFrame(panAnim); panAnim = null; holdNow = false; stepTarget = null; }
function panTo(target, dur = 260, done = null) {
  cancelPanAnim();
  target = clampPan(target);
  if (reducedMotion.matches || target === panX) { panX = target; drawWinProb(); done?.(); return; }
  const from = panX / WP_STEP, to = target / WP_STEP, t0 = performance.now(); // in nodes, not px
  const step = (now) => {
    const t = Math.min(1, (now - t0) / dur);
    panX = (from + (to - from) * (1 - (1 - t) ** 3)) * WP_STEP;
    drawWinProb();
    if (t < 1) { panAnim = requestAnimationFrame(step); return; }
    panAnim = null;
    holdNow = false;
    done?.();
  };
  panAnim = requestAnimationFrame(step);
}

// Momentum with a sticky landing: project where a flick would coast to, snap that to the nearest
// node, glide there (matching the release speed), then select it.
const MOMENTUM_MS = 300; // how long a release velocity "carries"
function settle(velocity) {
  enterHistory();
  const now = nowIndex();
  const projected = clampPan(panX + velocity * MOMENTUM_MS);
  const idx = Math.min(now, Math.max(0, now - Math.round(projected / WP_STEP)));
  const target = (now - idx) * WP_STEP;
  // A cubic ease-out starts at 3*distance/duration, so this matches the finger's release speed.
  const dur = Math.min(900, Math.max(260, (3 * Math.abs(target - panX)) / Math.max(Math.abs(velocity), 0.5)));
  panTo(target, dur, () => selectIndex(idx, true));
}

// Scrolling away from a pinned point deselects it.
function unpin() {
  if (!pinned) return;
  pinned = false; scrubIndex = null;
}

// A new event always snaps back to the latest value and clears any selection.
function resetWinProbView() {
  cancelPanAnim();
  cancelTween();
  cancelIntro();
  clearGlow();
  historyMode = false; viewIndex = null; viewKey = -1; viewOverride = null;
  const wasPanned = panX !== 0;
  scrubIndex = null; pinned = false; panX = 0;
  return wasPanned;
}

// Drag to pan through history; a tap (no drag) pins the nearest point until the next event.
const chartEl = $("wp-chart");
let drag = null;
let wheelTimer = null;
chartEl.addEventListener("pointerdown", (e) => {
  chartEl.setPointerCapture(e.pointerId);
  cancelPanAnim();
  if (tween || intro) { cancelTween(); cancelIntro(); drawWinProb(); }
  drag = { x: e.clientX, pan: panX, moved: false, samples: [{ t: e.timeStamp, x: e.clientX }] };
});
chartEl.addEventListener("pointermove", (e) => {
  if (drag) {
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 6) { drag.moved = true; unpin(); enterHistory(); }
    drag.samples.push({ t: e.timeStamp, x: e.clientX });
    while (drag.samples.length > 2 && e.timeStamp - drag.samples[0].t > 100) drag.samples.shift();
    if (drag.moved) { panX = clampPan(drag.pan + dx); drawWinProb(); }
  } else if (e.pointerType === "mouse" && !pinned) {
    selectIndex(indexAt(e.clientX), false); // hover preview, mouse only
  }
});
chartEl.addEventListener("pointerup", (e) => {
  if (drag && !drag.moved) {
    const i = indexAt(e.clientX);
    if (i === nowIndex() && (historyMode || panX !== 0)) { drag = null; returnToCurrent(); return; }
    const pin = !(pinned && scrubIndex === i); // tapping the pinned point again unpins it
    if (pin && i !== nowIndex()) goToNode(i);
    else selectIndex(i, pin);
  } else if (drag?.moved) {
    // Release velocity from the last ~100ms of movement (zero if the finger rested before lifting).
    const s = drag.samples, first = s[0], end = s[s.length - 1];
    const fresh = e.timeStamp - end.t < 80 && end.t > first.t;
    settle(fresh ? (end.x - first.x) / (end.t - first.t) : 0);
  }
  drag = null;
});
chartEl.addEventListener("pointercancel", () => { if (drag?.moved) settle(0); drag = null; });
chartEl.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !drag) endScrub(); });
chartEl.addEventListener("wheel", (e) => {
  if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return; // let vertical scrolling through
  e.preventDefault();
  cancelPanAnim();
  cancelTween();
  cancelIntro();
  unpin();
  enterHistory();
  panX = clampPan(panX - e.deltaX);
  drawWinProb();
  // The OS supplies its own momentum for wheel/trackpad scrolling; land on a node once it stops.
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(() => settle(0), 140);
}, { passive: false });
window.addEventListener("resize", () => drawWinProb());

// Arrows: one step per press. Holding repeats after a short pause and speeds up quickly, like a
// carousel. The node is selected when the button (or key) is released.
const HOLD_DELAY_MS = 300;
const HOLD_FIRST_MS = 160; // gap between the first repeats
const HOLD_FASTEST_MS = 45;
const HOLD_SPEEDUP = 0.68; // each gap is this fraction of the one before
let holdTimer = null;
let stepping = false; // an arrow button or key is down

function release() {
  clearTimeout(holdTimer);
  holdTimer = null;
  if (!stepping) return;
  stepping = false;
  if (stepTarget !== null && stepTarget !== nowIndex()) selectIndex(stepTarget, true);
}

for (const [id, dir] of [["wp-prev", -1], ["wp-next", 1]]) {
  const btn = $(id);
  btn.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    release();
    stepping = true;
    stepNode(dir);
    if (tutorial.active) return; // lesson steps want a single step
    let gap = HOLD_FIRST_MS;
    const repeat = () => {
      stepNode(dir);
      if (btn.disabled) return;
      holdTimer = setTimeout(repeat, gap);
      gap = Math.max(HOLD_FASTEST_MS, gap * HOLD_SPEEDUP);
    };
    holdTimer = setTimeout(repeat, HOLD_DELAY_MS);
  });
  btn.addEventListener("pointerleave", release);
  btn.addEventListener("click", (e) => { if (e.detail === 0) stepNode(dir, true); }); // keyboard activation
  btn.addEventListener("contextmenu", (e) => e.preventDefault()); // long press
}
// On the window: a button that becomes disabled mid-hold may never see its own pointerup.
for (const type of ["pointerup", "pointercancel", "blur", "keyup"]) window.addEventListener(type, release);
window.addEventListener("keydown", (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || document.querySelector("dialog[open]")) return;
  if (!training || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
  e.preventDefault();
  stepping = true;
  stepNode(e.key === "ArrowLeft" ? -1 : 1);
});

function showTraining() {
  document.body.classList.toggle("no-training", !training);
  $("train").setAttribute("aria-pressed", training);
}

// Switching splits the big button: it narrows while the arrows, hidden under its ends, peel outward.
// The graph fades with them and the group glides to its new center. It all runs off one
// progress value (0 = off, 1 = on), so tapping again part way turns round from where it is.
let trainShown = training ? 1 : 0;
let trainMoved = 0; // how much lower the board sits with training off
let trainFrame = null;
const TRAIN_GROUP = ["status-row", "board", "slot", "hint"];

// One frame, drawn on the training-on layout.
function paintTraining(progress) {
  const v = progress * progress * (3 - 2 * progress); // eases both ways, so reversing is seamless
  const away = reducedMotion.matches ? 0 : 1 - v; // reduced motion only fades
  const width = $("wp-prev").offsetWidth;
  const gap = parseFloat(getComputedStyle($("slot")).columnGap) || 0;
  $("roll").style.margin = `0 ${-(width + gap) * away}px`;
  for (const [id, side] of [["wp-prev", -1], ["wp-next", 1]]) {
    const btn = $(id);
    // The button covers them until they come out; with reduced motion they fade instead of moving.
    Object.assign(btn.style, {
      transition: "none", opacity: (reducedMotion.matches ? v : 1) * (btn.disabled ? 0.25 : 1),
      transform: `translateX(${(-side * width * away) / 2}px)`, // half a width, so they show early
    });
  }
  $("winprob").style.opacity = v;
  for (const id of TRAIN_GROUP) $(id).style.transform = `translateY(${trainMoved * away}px)`;
}

// Hand the finished state back to the stylesheet.
function endTraining() {
  for (const id of ["roll", "wp-prev", "wp-next", "winprob", ...TRAIN_GROUP]) {
    for (const prop of ["margin", "transition", "opacity", "transform"]) $(id).style.removeProperty(prop);
  }
  showTraining();
}

function animateTraining() {
  cancelAnimationFrame(trainFrame);
  // Measure both layouts, and stay on the training one while moving.
  const boardTop = (on) => {
    document.body.classList.toggle("no-training", !on);
    return $("board").offsetTop;
  };
  const off = boardTop(false);
  trainMoved = off - boardTop(true);
  $("train").setAttribute("aria-pressed", training);
  drawWinProb();
  paintTraining(trainShown);
  let last = performance.now();
  const step = (now) => {
    const by = Math.max(0, now - last) / TWEEN_MS;
    last = Math.max(last, now);
    trainShown = training ? Math.min(1, trainShown + by) : Math.max(0, trainShown - by);
    if (trainShown === (training ? 1 : 0)) return endTraining();
    paintTraining(trainShown);
    trainFrame = requestAnimationFrame(step);
  };
  trainFrame = requestAnimationFrame(step);
}

function saveTraining() {
  try { localStorage.setItem("ds-training", training ? "1" : "0"); } catch { /* storage unavailable */ }
}

function toggleTraining() {
  if (trainingLocked()) return;
  training = !training;
  saveTraining();
  render(); // the star is only there outside training mode
  cancelIntro();
  animateTraining();
  if (training && !seen("ds-training-lesson")) {
    markSeen("ds-training-lesson");
    tutorial.offerTraining();
  }
}
$("train").addEventListener("click", toggleTraining);

// Show the build number (the ?v= on this script's URL) so a phone can confirm it loaded the latest files.
$("version").textContent = `v${new URL(import.meta.url).searchParams.get("v") ?? "dev"}`;

$("roll").addEventListener("click", roll);
$("new").addEventListener("click", newGame);

// A history entry for a turn played at once (no animation).
const playedEntry = (kind, p, roll, tiles) => ({ p, kind, turn: game.turnCount, roll, tiles, ...snapshot() });

// Hidden long presses on the header, three seconds each.
const HOLD_SECRET_MS = 3000;

// Calls `action` when `el` is held down that long.
function onLongPress(el, action) {
  let timer = null;
  const cancel = () => clearTimeout(timer);
  el.addEventListener("pointerdown", (e) => {
    cancel();
    if (e.button === 0) timer = setTimeout(action, HOLD_SECRET_MS);
  });
  for (const type of ["pointerup", "pointerleave", "pointercancel"]) el.addEventListener(type, cancel);
  el.addEventListener("contextmenu", (e) => e.preventDefault());
}

// Easter egg: holding the title plays out the rarest possible winning game.
function playRarestWin() {
  if (replaying) endReplay();
  startRecording();
  recording = null;
  clearDrop();
  game = new DoubleShutter();
  selection = [];
  shownRoll = null;
  history = [startEntry()];
  resetWinProbView();
  for (const { roll, tiles } of rarestWin()) {
    // Any faces that add up to the roll will do; a single die ignores the second one.
    const faces = [1, 2, 3, 4, 5, 6].filter((a) => game.diceToRoll === 1 ? a === roll : roll - a >= 1 && roll - a <= 6);
    const first = faces[Math.floor(Math.random() * faces.length)];
    game.rolls.push([first, game.diceToRoll === 1 ? 1 : roll - first]);
    game.roll();
    history.push(playedEntry("roll", winChanceAfterRoll(game), roll, null));
    game.shut(tiles);
    history.push(playedEntry("shut", winChanceBefore(game), null, tiles));
  }
  render();
  drawWinProb();
  celebrateWin();
}

onLongPress($("title"), playRarestWin);

// Holding the ? forgets the settings and lesson progress saved on this device and starts over, as on a
// first visit. The player's games and account are kept. Only the game's own keys: other pages on the same site share
// this storage.
let didReset = false; // the hold that reset must not also open the rules
function resetDevice() {
  didReset = true;
  try {
    Object.keys(localStorage).filter((key) => key.startsWith("ds-") && !HISTORY_KEYS.some((k) => key.startsWith(k)))
      .forEach((key) => localStorage.removeItem(key));
  } catch { /* storage unavailable: nothing was saved */ }
  location.reload();
}

const rulesBtn = $("rules-btn");
onLongPress(rulesBtn, resetDevice);
rulesBtn.addEventListener("click", (e) => { if (!didReset || e.detail === 0) $("rules").showModal(); });
rulesBtn.addEventListener("pointerdown", () => { didReset = false; });

// ---- Stats ------------------------------------------------------------------
// Plays back a saved game with the win chance graph, opening on event `at`. The player's own game waits.
function startReplay(saved, at) {
  if (!replaying) replaying = { game, history, training };
  const { game: old, events } = replay(saved.turns);
  swapGame({ game: old, history: events, training: true });
  goToNode(at);
}

function endReplay() {
  const own = replaying;
  replaying = null;
  swapGame(own);
}

const sync = createSync(() => statsView.refresh());
const statsView = createStatsView({ watch: startReplay, sync });
$("stats-btn").addEventListener("click", () => statsView.open(savedOk));
$("replay-tour").addEventListener("click", () => {
  $("rules").close();
  startTour();
});
$("replay-stats").addEventListener("click", () => {
  $("rules").close();
  statsView.open(savedOk, "", { walk: true });
});

// ---- Tutorial ---------------------------------------------------------------
// Lessons run on a practice game. The player's own game and training setting come back afterwards.
let ownGame = null;

function swapGame(next) {
  cancelStar();
  finishRevert();
  clearDrop();
  cancelAnimationFrame(trainFrame);
  resetWinProbView();
  ({ game, history, training } = next);
  selection = [];
  shownRoll = null;
  trainShown = training ? 1 : 0;
  endTraining(); // apply the training setting at once, with no animation
  render();
  drawWinProb();
}

const tutorial = createTutorial({
  begin(withTraining) {
    if (replaying) endReplay();
    ownGame = { game, history, training };
    lessonChip = !withTraining;
    carried = 0;
    game = new DoubleShutter();
    swapGame({ game, history: [startEntry()], training: withTraining });
  },
  // A lesson leads to a new game, finished or not, with training on for the training lesson and off for
  // the other.
  end(withTraining) {
    // Leaving a game partway counts it as a loss, as the New game button does.
    ({ game, history, training } = ownGame);
    lessonChip = false;
    carried = 0;
    startRecording();
    game = new DoubleShutter();
    swapGame({ game, history: [startEntry()], training: withTraining });
    saveTraining();
    ownGame = null;
    render(); // the star arrives with the new game
  },
  focus: focusLast,
  // Fix the dice for the next roll.
  deal(dice) { game.rolls[game.turnCount] = dice; },
  jump(board, turn) {
    carried += distanceOf(history);
    game.restore({ board, dice: [], turn });
    swapGame({ game, history: [{ ...startEntry(), turn }], training });
  },
  tile: (row, col) => buttons[row][col],
  state: () => ({
    turn: game.turnCount, pending: game.awaitingMove, won: game.won,
    viewing: historyMode, events: history.length, training,
  }),
});

// Storage may be unavailable; then nothing opens or is offered on its own.
function seen(key) {
  try { return !!localStorage.getItem(key); } catch { return true; }
}
function markSeen(key) {
  try { localStorage.setItem(key, "1"); } catch { /* storage unavailable */ }
}

for (const [id, lesson] of [["replay-basics", "basics"], ["replay-training", "training"]]) {
  $(id).addEventListener("click", () => {
    $("rules").close();
    if (lesson === "training") markSeen("ds-training-lesson");
    tutorial.start(lesson);
  });
}

showTraining();
render();
drawWinProb();
resumeGame();

// Sync on arrival, when the connection returns, and on coming back to the page, where another device
// may have played since.
const invited = statsView.receiveInvite();
sync.sync();
window.addEventListener("online", () => sync.sync());
document.addEventListener("visibilitychange", () => { if (!document.hidden) sync.changed(); });
// Back from Google, show how it went. An invite shows who sent it.
const signedIn = new URLSearchParams(location.search).get("signin");
if (signedIn) window.history.replaceState(null, "", location.pathname);
if (signedIn || invited) statsView.open(savedOk, signedIn === "failed" ? "Signing in didn’t work. Please try again." : "");
// An invite opened while the game is already on screen. During a lesson or the tour it waits for the stats button.
window.addEventListener("hashchange", () => { if (statsView.receiveInvite() && !tutorial.active && !document.body.classList.contains("touring")) statsView.open(savedOk); });
// First visit, once any invite is dealt with: start the guided game, then point out what else there is,
// whether the game was finished or left early. Anyone who has already seen the rules isn't interrupted.
const TOUR_DELAY_MS = 600; // the lesson's fade out and the new board's fade in
const welcome = () => {
  if (seen("ds-seen-rules") || replaying) return;
  tutorial.start("basics", () => {
    markSeen("ds-seen-rules");
    startTour(TOUR_DELAY_MS);
  });
};
if ($("stats").open) $("stats").addEventListener("close", welcome, { once: true });
else welcome();
