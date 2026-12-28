// The quiet star beside the turn number marks a game with no weak move so far. When it lasts to the
// end it comes off the chip, puts on a show over the board and flies into the stats button.

const SHAPE = "M12 2.6l2.8 5.9 6.3.8-4.6 4.5 1.2 6.4L12 17.1l-5.7 3.1 1.2-6.4-4.6-4.5 6.3-.8z";
const svg = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${SHAPE}"/></svg>`;
const SPARKS = 10;

export function starMark() {
  const el = document.createElement("span");
  el.className = "star-mark";
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", "Perfect game");
  el.innerHTML = svg;
  return el;
}

let end = null; // ends the flight in progress

// Drop a flight whose game is being left.
export function cancelStar() {
  end?.(false);
}

// Flies from the star at `from`, over the middle of `board`, into the `home` button. Resolves true when
// it lands (a tap skips straight there) and false if it was cancelled.
export function flyStar({ from, board, home, delay, onLiftoff }) {
  cancelStar();
  const layer = document.createElement("div");
  layer.className = "star-flight";
  layer.setAttribute("aria-hidden", "true");
  layer.innerHTML = `<div class="star-body"><div class="star-ring"></div>${"<i></i>".repeat(SPARKS)}${svg}</div>`;
  document.body.append(layer);
  const body = layer.firstChild;
  const star = body.querySelector("svg");
  const size = body.offsetWidth;
  const running = [];
  let timer = null;
  let done = false;

  return new Promise((resolve) => {
    const finish = end = (landed) => {
      if (done) return;
      done = true;
      end = null;
      clearTimeout(timer);
      running.forEach((a) => a.cancel());
      layer.remove();
      if (landed) {
        onLiftoff(); // a skip during the wait still takes the star off the chip
        plop(home);
      }
      resolve(landed);
    };
    layer.addEventListener("click", () => finish(true));

    const play = (el, frames, options) => {
      const animation = el.animate(frames, { fill: "both", ...options });
      running.push(animation);
      return animation.finished;
    };
    const middle = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width };
    };
    const at = ({ x, y }, scale, turn = 0) =>
      `translate(${x - size / 2}px, ${y - size / 2}px) scale(${scale}) rotate(${turn}deg)`;

    async function show() {
      const start = middle(from);
      const centre = middle(board);
      const goal = middle(home);
      onLiftoff();
      body.style.visibility = "visible";

      // 1. It comes alive: grows as it moves out over the board.
      await play(body, [{ transform: at(start, start.width / size) }, { transform: at(centre, 1, 360) }],
        { duration: 700, easing: "cubic-bezier(0.34, 1.3, 0.64, 1)" });

      // 2. It earns its glow: a building shake, then the glow bursts out.
      const glow = (px) => `drop-shadow(0 0 ${px}px rgb(242 193 78 / 0.95))`;
      const shake = [0, -6, 7, -10, 11, -14, 15, -16, 0].map((deg, i) => ({
        offset: i * 0.075, transform: `rotate(${deg}deg) scale(1)`, filter: glow(i * 2),
      }));
      const ring = body.querySelector(".star-ring");
      const burst = { duration: 550, delay: 600, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
      play(ring, [{ opacity: 0.9, transform: "scale(0.4)" }, { opacity: 0, transform: "scale(2.2)" }],
        { ...burst, fill: "forwards" }).catch(() => {});
      body.querySelectorAll("i").forEach((spark, i) => {
        const turn = `rotate(${(360 / SPARKS) * i}deg)`;
        play(spark, [
          { opacity: 1, transform: `${turn} translateY(-${size * 0.35}px) scaleY(1)` },
          { opacity: 0, transform: `${turn} translateY(-${size * 1.1}px) scaleY(0.3)` },
        ], { ...burst, fill: "forwards" }).catch(() => {});
      });
      await play(star, [
        ...shake,
        { offset: 0.72, transform: "rotate(0deg) scale(1.3)", filter: glow(32) },
        { offset: 1, transform: "rotate(0deg) scale(1)", filter: glow(14) },
      ], { duration: 1100 });

      // 3. It flies home, on a slight arc, and drops into the stats button.
      const via = { x: (centre.x + goal.x) / 2 + 30, y: (centre.y + goal.y) / 2 + 30 };
      await play(body, [
        { transform: at(centre, 1, 360) },
        { transform: at(via, 0.55, 180), offset: 0.5 },
        { transform: at(goal, 24 / size) },
      ], { duration: 650, easing: "cubic-bezier(0.55, 0, 0.85, 0.6)" });
      finish(true);
    }

    timer = setTimeout(() => show().catch(() => {}), delay); // a cancelled animation rejects
  });
}

// The stats button swallows the star.
function plop(home) {
  home.animate([
    { transform: "scale(1)", color: "var(--accent)" },
    { transform: "scale(1.45, 1.2)", color: "var(--accent)", offset: 0.25 },
    { transform: "scale(0.85, 0.95)", color: "var(--accent)", offset: 0.5 },
    { transform: "scale(1.1)", color: "var(--accent)", offset: 0.7 },
    { transform: "scale(1)" },
  ], { duration: 600, easing: "ease-out" });
}
