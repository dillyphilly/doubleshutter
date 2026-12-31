// Once a game stops being perfect, a small red total takes the star's place in the turn chip: the win
// chance its moves have given up so far, in points. It only looks back, like the star.

import { fmtPoints } from "./leaderboard.js?v=1";

const still = window.matchMedia("(prefers-reduced-motion: reduce)");
const ROOM = { duration: 260, easing: "cubic-bezier(0.333, 0, 0.667, 1)" }; // as the star's going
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
    // Puts the total in the repainted chip. `animate` is false when a game is picked up as it was,
    // such as after a reload.
    show(chip, distance, animate) {
      chip.append(element);
      if (distance === total) return;
      const was = total;
      const from = shown;
      const width = was ? element.offsetWidth : 0;
      stop();
      total = distance;
      element.setAttribute("aria-label", `${fmtPoints(distance)} points from optimal`);
      write(distance);
      if (!animate || still.matches) return;
      const full = element.offsetWidth;
      if (!was) {
        // Room opens as the star leaves, then the number settles into it from above.
        running = [
          element.animate([{ width: "0px", marginLeft: "0px" }, { width: `${full}px`, marginLeft: "6px" }], ROOM),
          number.animate([{ opacity: 0, transform: "translateY(-7px)" }, { opacity: 1, transform: "none" }],
            { duration: 300, delay: 140, fill: "backwards", easing: "ease-out" }),
        ];
      } else {
        running = [
          element.animate([{ width: `${width}px` }, { width: `${full}px` }], ROOM),
          number.animate([{ transform: "none" }, { transform: "scale(1.18)", offset: 0.35 }, { transform: "none" }],
            { duration: COUNT_MS, easing: "ease-in-out" }),
        ];
      }
      if (was) countUp(from); // the first one arrives whole
    },
    // A new game: the total fades and the chip closes up.
    clear(chip) {
      if (!total) {
        if (running.length) chip.append(element); // still closing
        return;
      }
      stop();
      total = 0;
      if (still.matches) return element.remove();
      chip.append(element);
      const close = element.animate(
        [{ width: `${element.offsetWidth}px`, marginLeft: "6px", opacity: 1 }, { width: "0px", marginLeft: "0px", opacity: 0 }],
        { ...ROOM, fill: "forwards" });
      running = [close];
      close.finished.then(() => { stop(); element.remove(); }, () => {});
    },
  };
}
