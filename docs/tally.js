// Once a game stops being perfect, a small red total appears just right of the turn chip: the win
// chance its moves have given up so far, in points. It only looks back, like the star it follows.

import { fmtPoints } from "./leaderboard.js?v=1";

const still = window.matchMedia("(prefers-reduced-motion: reduce)");
// Flicked out of the way: up and to the right in a small arc, gone by the time it comes down.
const FLICK = [
  { opacity: 1, transform: "none", easing: "cubic-bezier(0.2, 0.7, 0.4, 1)" },
  { opacity: 0.8, transform: "translate(17px, -13px) rotate(11deg)", offset: 0.5, easing: "cubic-bezier(0.5, 0, 0.8, 0.6)" },
  { opacity: 0, transform: "translate(32px, -3px) rotate(22deg)" },
];
const FLICK_MS = 420;
const COUNT_MS = 450;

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
        // It settles in from above as the star drops away.
        running = [number.animate([{ opacity: 0, transform: "translateY(-7px)" }, { opacity: 1, transform: "none" }],
          { duration: 300, delay: 140, fill: "backwards", easing: "ease-out" })];
        return;
      }
      running = [number.animate([{ transform: "none" }, { transform: "scale(1.18)", offset: 0.35 }, { transform: "none" }],
        { duration: COUNT_MS, easing: "ease-in-out" })];
      countUp(from);
    },
    // A new game: the total is flicked away. It leaves from where it stands, not following the chip as
    // that narrows for the new game.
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
