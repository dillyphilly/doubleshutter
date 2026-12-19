import { DoubleShutter, winChanceBefore, winChanceAfterRoll } from "./game.js?v=3";

const DIE_FACES = "⚀⚁⚂⚃⚄⚅";
const $ = (id) => document.getElementById(id);
const tileKey = (t) => `${t.row}:${t.index}`;

let game = new DoubleShutter();
let selection = [];
// Win chance after every event: the start, each roll, and each completed move.
let history = [{ p: winChanceBefore(game), kind: "start", turn: 0 }];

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
    const shut = selection.map((t) => ({ row: t.row, value: t.value }));
    game.shut(selection);
    selection = [];
    record("shut", shut);
  }
  render();
}

function roll() {
  if (game.isOver) return newGame();
  if (game.dice.length) return;
  selection = [];
  game.roll();
  record("roll");
  render();
}

function newGame() {
  game = new DoubleShutter();
  selection = [];
  shownRoll = null;
  history = [{ p: winChanceBefore(game), kind: "start", turn: 0 }];
  resetWinProbView();
  render();
  drawWinProb();
}

function requestNewGame() {
  if (game.turnCount > 0 && !game.isOver) $("confirm-new").showModal();
  else newGame();
}

function record(kind, tiles = null) {
  const p = kind === "roll" ? winChanceAfterRoll(game) : winChanceBefore(game);
  history.push({ p, kind, turn: game.turnCount, roll: kind === "roll" ? game.currentRoll : null, tiles });
  // A new event deselects any pinned point. The old points keep their place (offset by one step)
  // and one pan animation glides to the new latest value, whether or not the graph was scrolled
  // back. The line and the label lane are redrawn together on every frame, so they can't drift.
  const oldPan = panX;
  resetWinProbView();
  panX = oldPan + WP_STEP;
  drawWinProb();
  panTo(0);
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

// ---- Win chance sparkline -------------------------------------------------
const SVGNS = "http://www.w3.org/2000/svg";
const WP_BASE_STEP = 40; // horizontal px between events at phone-portrait width
let WP_STEP = WP_BASE_STEP;
let wpScale = 1;        // grows with the chart width (landscape, tablets)
const WP_BASE_LANE = 24; // height of the label lane above the plot
const WP_BASE_PAD = 14; // vertical room so the biggest dot, its stroke and glow are never clipped
const WP_MAX_INLINE_TILES = 3; // longer moves show two tiles and a "+N" chip until selected
const WP_MIN_SPAN = 0.06; // never zoom tighter than 6 percentage points
let scrubIndex = null;  // index being inspected, or null for "latest"
let pinned = false;     // a tapped point stays selected until the next event
let panX = 0;           // how far the graph is dragged back toward the start, in px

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

// The label above one node: the roll total, or the tiles that were shut.
function eventLabel(e, selected) {
  const el = document.createElement("div");
  el.className = `wp-ev ${e.kind}${selected ? " sel" : ""}`;
  if (e.kind === "roll") { el.textContent = e.roll; return el; }
  const tiles = [...e.tiles].sort((p, q) => q.value - p.value);
  const collapse = tiles.length > WP_MAX_INLINE_TILES && !selected;
  for (const t of collapse ? tiles.slice(0, 2) : tiles) el.append(miniTile(t));
  if (collapse) {
    const more = document.createElement("span");
    more.className = "mini more";
    more.textContent = `+${tiles.length - 2}`;
    el.append(more);
  }
  if (selected && tiles.length > WP_MAX_INLINE_TILES) el.classList.add("open"); // wraps over the plot
  return el;
}

function drawWinProb() {
  const chart = $("wp-chart");
  const svg = $("wp-svg");
  const w = chart.clientWidth;
  if (!w) return;
  // Scale the whole component with its width, like the board tiles do.
  wpScale = Math.min(2, Math.max(1, w / 420));
  WP_STEP = WP_BASE_STEP * wpScale;
  $("winprob").style.setProperty("--k", wpScale.toFixed(3));
  const h = chart.clientHeight;
  if (!h) return;
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.replaceChildren();

  const cx = w / 2;
  const last = history.length - 1;
  const first = 0;
  const x = (i) => cx + (i - last) * WP_STEP + panX;
  // Zoom the y-axis to the whole game so small swings are easy to see and panning never rescales it.
  const all = history.map((e) => e.p);
  let lo = Math.min(...all), hi = Math.max(...all);
  const span = Math.max(hi - lo, WP_MIN_SPAN);
  const mid = (hi + lo) / 2;
  lo = mid - span / 2; hi = mid + span / 2;
  // Keep the axis inside 0-100% so a 0% (or 100%) result rests exactly on the baseline.
  if (lo < 0) { hi -= lo; lo = 0; }
  if (hi > 1) { lo -= hi - 1; hi = 1; }
  const pad = WP_BASE_PAD * wpScale;
  const lane = WP_BASE_LANE * wpScale;          // label lane sits above the plot
  const plotTop = lane + pad;
  const y = (p) => plotTop + (1 - (p - lo) / (hi - lo)) * (h - plotTop - pad);

  if (lo === 0) svg.append(svgEl("line", { class: "base", x1: 0, x2: w, y1: y(0), y2: y(0) }));
  if (x(last) < w) svg.append(svgEl("line", { class: "future", x1: x(last), x2: w, y1: y(history[last].p), y2: y(history[last].p) }));

  const slide = svgEl("g", { class: "slide" });
  const pts = [];
  for (let i = first; i <= last; i++) pts.push(`${x(i).toFixed(1)},${y(history[i].p).toFixed(1)}`);
  if (pts.length > 1) {
    const bottom = h - pad;
    slide.append(svgEl("path", {
      class: "area", d: `M${pts[0]} L${pts.slice(1).join(" L")} L${x(last)},${bottom} L${x(first)},${bottom} Z`,
    }));
    slide.append(svgEl("path", { class: "line", d: `M${pts[0]} L${pts.slice(1).join(" L")}` }));
  }
  // Rolls are hollow dots, completed moves are filled. Every point is a tappable node.
  for (let i = first; i < last; i++) {
    slide.append(svgEl("circle", {
      class: `pt ${history[i].kind === "roll" ? "" : "shut"}`, cx: x(i), cy: y(history[i].p), r: 3.5 * wpScale,
    }));
  }
  const headClass = game.isOver ? (game.won ? "win" : "lose") : "";
  const headKind = history[last].kind === "roll" ? "roll" : "";
  slide.append(svgEl("circle", { class: `head ${headKind} ${headClass}`, cx: x(last), cy: y(history[last].p), r: 5 * wpScale }));
  svg.append(slide);

  if (scrubIndex !== null) {
    const i = scrubIndex;
    svg.append(svgEl("line", { class: "cursor", x1: x(i), x2: x(i), y1: lane, y2: h }));
    svg.append(svgEl("circle", { class: `cursor-dot ${history[i].kind === "roll" ? "roll" : ""}`, cx: x(i), cy: y(history[i].p), r: 4 * wpScale }));
  }

  // Labels above each node (the start node has none).
  const labels = document.createElement("div");
  labels.className = "slide wp-labels-inner";
  for (let i = 1; i <= last; i++) {
    if (x(i) < -WP_STEP * 2 || x(i) > w + WP_STEP * 2) continue;
    const el = eventLabel(history[i], i === scrubIndex);
    el.style.left = `${x(i)}px`;
    // An expanded move wraps to roughly one step wide so it never covers its neighbors' labels.
    if (el.classList.contains("open")) el.style.maxWidth = `${WP_STEP * 1.4}px`;
    labels.append(el);
  }
  $("wp-labels").replaceChildren(labels);

  updateWinProbText();
}

function updateWinProbText() {
  const last = history.length - 1;
  const i = scrubIndex ?? last;
  const e = history[i];
  const prev = i > 0 ? history[i - 1].p : null;
  $("wp-num").textContent = fmtPct(e.p);

  const delta = $("wp-delta");
  let change = 0;
  if (prev !== null) change = tenths(e.p) - tenths(prev);
  const mag = (Math.abs(change) / 10).toFixed(1);
  delta.className = change > 0 ? "up" : change < 0 ? "down" : "flat";
  delta.textContent = prev === null ? "" : change > 0 ? `▲ ${mag}` : change < 0 ? `▼ ${mag}` : "– 0.0";
  delta.hidden = prev === null;

  // The graph labels are visual only; screen readers get the selected event here.
  $("wp-live").textContent = (scrubIndex !== null ? `${describeEvent(e)}. ` : "") +
    `Win chance ${fmtPct(e.p)}` + (change ? `, ${change > 0 ? "up" : "down"} ${mag}` : "");
}

const maxPan = () => Math.max(0, (history.length - 1) * WP_STEP);
const clampPan = (v) => Math.min(maxPan(), Math.max(0, v));

// The event nearest to a pointer x position.
function indexAt(clientX) {
  const rect = $("wp-chart").getBoundingClientRect();
  const last = history.length - 1;
  const raw = last + Math.round((clientX - rect.left - rect.width / 2 - panX) / WP_STEP);
  return Math.min(last, Math.max(0, raw));
}

function selectIndex(i, pin) {
  const next = i === history.length - 1 ? null : i;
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

// Glide the graph so the pinned point sits at the center.
let panAnim = null;
function cancelPanAnim() { if (panAnim) cancelAnimationFrame(panAnim); panAnim = null; }
function panTo(target, dur = 260, done = null) {
  cancelPanAnim();
  target = clampPan(target);
  if (reducedMotion.matches || target === panX) { panX = target; drawWinProb(); done?.(); return; }
  const from = panX, t0 = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - t0) / dur);
    panX = from + (target - from) * (1 - (1 - t) ** 3);
    drawWinProb();
    if (t < 1) { panAnim = requestAnimationFrame(step); return; }
    panAnim = null;
    done?.();
  };
  panAnim = requestAnimationFrame(step);
}

// Momentum with a sticky landing: project where a flick would coast to, snap that to the nearest
// node, glide there (matching the release speed), then select it.
const MOMENTUM_MS = 300; // how long a release velocity "carries"
function settle(velocity) {
  const last = history.length - 1;
  const projected = clampPan(panX + velocity * MOMENTUM_MS);
  const idx = Math.min(last, Math.max(0, last - Math.round(projected / WP_STEP)));
  const target = (last - idx) * WP_STEP;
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
  drag = { x: e.clientX, pan: panX, moved: false, samples: [{ t: e.timeStamp, x: e.clientX }] };
});
chartEl.addEventListener("pointermove", (e) => {
  if (drag) {
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 6) { drag.moved = true; unpin(); }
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
    const pin = !(pinned && scrubIndex === i); // tapping the pinned point again unpins it
    selectIndex(i, pin);
    if (pin && i !== history.length - 1) panTo((history.length - 1 - i) * WP_STEP);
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
  unpin();
  panX = clampPan(panX - e.deltaX);
  drawWinProb();
  // The OS supplies its own momentum for wheel/trackpad scrolling; land on a node once it stops.
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(() => settle(0), 140);
}, { passive: false });
window.addEventListener("resize", () => drawWinProb());

// Show the build number (the ?v= on this script's URL) so a phone can confirm it loaded the latest files.
$("version").textContent = `v${new URL(import.meta.url).searchParams.get("v") ?? "dev"}`;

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
drawWinProb();
