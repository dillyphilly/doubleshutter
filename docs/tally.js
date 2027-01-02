// Once a game stops being perfect, a small red total slides out to the right of the turn chip: the win
// chance its moves have given up so far, in points. It only looks back, like the star it follows.

import { fmtPoints } from "./leaderboard.js?v=5";

const still = window.matchMedia("(prefers-reduced-motion: reduce)");
// Flicked from the side, like a pin-wheel flying off its stick: one arc up and to the right, rolling all
// the way, and gone before it comes back down to where it began. The frames are sampled from a single
// throw so that nothing eases to a stop partway: steady across, falling under gravity, spinning evenly.
const AIRBORNE = 0.85; // how much of the throw is seen, 1 being back at its starting height
const FLICK = Array.from({ length: 25 }, (_, i) => {
  const t = (i / 24) * AIRBORNE;
  const x = 36 * t, y = -32 * t * (1 - t), turn = 215 * t;
  return {
    offset: i / 24,
    opacity: Math.min(1, Math.max(0, (AIRBORNE - t) / (AIRBORNE - 0.35))),
    transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${turn.toFixed(1)}deg)`,
  };
});
const FLICK_MS = 320;
const EMERGE_MS = 420;
const COUNT_MS = 450; // a further weaker move: the total counts up with a small bump

const textOf = (distance) => {
  const points = fmtPoints(distance);
  return points.startsWith("<") ? points : `−${points}`;
};

export function createTally() {
  const element = document.createElement("span");
  element.className = "tally";
  element.setAttribute("role", "img");
  const number = document.createElement("span");
  element.append(number);
  let total = 0; // 0 while there is nothing to show
  let shown = 0; // the value on screen, which lags behind `total` while counting up
  let frame = null;
  let running = [];

  const stop = () => {
    cancelAnimationFrame(frame);
    running.forEach((a) => a.cancel());
    running = [];
  };
  const write = (value) => {
    shown = value;
    number.textContent = textOf(value);
  };
  // Back to riding the chip's edge.
  const attach = (chip) => {
    element.removeAttribute("style");
    chip.append(element);
  };
  const hide = () => {
    stop();
    total = 0;
    element.remove();
  };

  function countUp(from) {
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, Math.max(0, now - t0) / COUNT_MS);
      write(from + (total - from) * (1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    step(t0);
  }

  return {
    element,
    hide,
    // Puts the total beside the repainted chip; its place follows the chip's edge. `animate` is false
    // when a game is picked up as it was, such as after a reload.
    show(chip, distance, animate) {
      attach(chip);
      if (distance === total) return;
      const was = total;
      const from = shown;
      stop();
      total = distance;
      element.setAttribute("aria-label", `${fmtPoints(distance)} points from optimal`);
      write(distance);
      if (!animate || still.matches) return;
      if (!was) {
        // It slides out from behind the chip as the star drops away.
        const tucked = element.offsetWidth + parseFloat(getComputedStyle(element).marginLeft);
        running = [number.animate(
          [{ opacity: 0, transform: `translateX(${-tucked}px)` }, { opacity: 1, offset: 0.35 }, { opacity: 1, transform: "none" }],
          { duration: EMERGE_MS, delay: 60, fill: "backwards", easing: "cubic-bezier(0.25, 0.8, 0.4, 1)" })];
        return;
      }
      running = [number.animate([{ transform: "none" }, { transform: "scale(1.18)", offset: 0.35 }, { transform: "none" }],
        { duration: COUNT_MS, easing: "ease-in-out" })];
      countUp(from);
    },
    // A new game, or a shut box: the total is flicked away. It leaves from where it stands, not
    // following the chip as that changes width.
    clear(chip) {
      if (!total) return; // nothing to show, or already on its way
      stop();
      total = 0;
      if (still.matches || !element.isConnected && !chip.isConnected) return element.remove();
      attach(chip);
      const row = chip.parentElement;
      const at = element.getBoundingClientRect();
      const from = row.getBoundingClientRect();
      Object.assign(element.style, { left: `${at.left - from.left}px`, top: `${at.top - from.top}px`, marginLeft: "0" });
      row.append(element);
      const flick = number.animate(FLICK, { duration: FLICK_MS, fill: "forwards" });
      running = [flick];
      flick.finished.then(() => { stop(); element.remove(); }, () => {});
    },
  };
}
