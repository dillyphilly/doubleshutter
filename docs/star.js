// The quiet star beside the turn number marks a game with no weak move so far. When it lasts to the
// end it comes off the chip, puts on a show over the board and flies into the stats button.

const SHAPE = "M12 2.6l2.8 5.9 6.3.8-4.6 4.5 1.2 6.4L12 17.1l-5.7 3.1 1.2-6.4-4.6-4.5 6.3-.8z";
const svg = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${SHAPE}"/></svg>`;
const SPARKS = 10;
const still = window.matchMedia("(prefers-reduced-motion: reduce)");

// The star in the turn chip: one element, put back each time the chip is repainted, so an animation
// under way carries on.
export function createStarMark() {
  // Going takes as long as the training switch, on the same curve.
  const LEAVE = { duration: 260, easing: "cubic-bezier(0.333, 0, 0.667, 1)", fill: "forwards" };
  const element = document.createElement("span");
  element.className = "star-mark";
  element.setAttribute("role", "img");
  element.setAttribute("aria-label", "Perfect so far");
  element.innerHTML = svg;
  const star = element.firstChild;
  let running = [];
  let leaving = false;

  const stop = () => {
    running.forEach((a) => a.cancel());
    running = [];
    leaving = false;
  };
  const hide = () => {
    stop();
    element.remove();
  };
  // Making room in the chip, or giving it up, goes with the star's own movement.
  const gap = { width: "0px", marginLeft: "0px" };
  const room = { width: "14px", marginLeft: "6px" };

  // The star goes and the chip closes up around it, both at once.
  const leave = (frames) => {
    stop();
    leaving = true;
    const close = element.animate([room, gap], LEAVE);
    running = [star.animate(frames, LEAVE), close];
    close.finished.then(hide, () => {});
  };

  return {
    element,
    hide,
    // `again` is a star that was already there and now stands for a new game: it turns over in place.
    show(chip, arriving, again) {
      if (leaving) stop();
      chip.append(element);
      if (!arriving || still.matches) return;
      stop();
      if (again) {
        running = [star.animate([
          { transform: "scale(1) rotate(0deg)" },
          { transform: "scale(1.2) rotate(180deg)", offset: 0.5 },
          { transform: "scale(1) rotate(360deg)" },
        ], { duration: 450, easing: "ease-in-out" })];
        return;
      }
      running = [
        element.animate([gap, room], { duration: 250, easing: "ease-out" }),
        star.animate([
          { opacity: 0, transform: "scale(0) rotate(-90deg)" },
          { opacity: 1, transform: "scale(1.3) rotate(8deg)", offset: 0.7 },
          { opacity: 1, transform: "scale(1) rotate(0deg)" },
        ], { duration: 450, delay: 100, fill: "backwards", easing: "ease-out" }),
      ];
    },
    // Keeps a chip that is closing up after its star in the repainted chip.
    keep(chip) {
      if (leaving) chip.append(element);
    },
    // Tips and drops away.
    lose(chip) {
      if (still.matches) return hide();
      chip.append(element);
      leave([
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: "translateY(9px) scale(0.3) rotate(50deg)" },
      ]);
    },
    // Has flown off (the flight draws it from here), leaving only its room to close.
    depart() {
      if (leaving || !element.isConnected) return;
      if (still.matches) return hide();
      leave([{ opacity: 0 }, { opacity: 0 }]);
    },
  };
}

let end = null; // ends the flight in progress

// Drop a flight whose game is being left.
export function cancelStar() {
  end?.(false);
}

// Flies from the star at `from`, over the middle of `board`, into the `home` button. Nothing can cut it
// short: until it lands, its layer takes every tap and the page underneath is inert, so the keyboard
// can't press Play again either. Resolves true when it lands and false if it was cancelled.
export function flyStar({ from, board, home, delay, onLiftoff }) {
  cancelStar();
  const layer = document.createElement("div");
  layer.className = "star-flight";
  layer.setAttribute("aria-hidden", "true");
  layer.innerHTML = `<div class="star-halo"></div><div class="star-body"><div class="star-ring"></div>${"<i></i>".repeat(SPARKS)}${svg}</div>`
    + `<p class="star-caption">Perfect game!</p>`;
  document.body.append(layer);
  const [halo, body, caption] = layer.children;
  const page = document.querySelectorAll("body > header, body > main");
  page.forEach((el) => { el.inert = true; });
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
      page.forEach((el) => { el.inert = false; });
      if (landed) {
        onLiftoff(); // even if the show never started, the star leaves the chip
        if (!still.matches) plop(home);
      }
      resolve(landed);
    };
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

    // The caption sits under the star, `drop` star-widths below its middle, and the halo is centred on the two.
    const captionAt = (centre, scale, drop = 0.37) =>
      `translate(${centre.x}px, ${centre.y + size * drop}px) translateX(-50%) scale(${scale})`;
    const haloAt = ({ x, y }) => `translate(${x}px, ${y + size * 0.08}px) translate(-50%, -50%)`;

    // With reduced motion the star and its caption only fade in and out, over the board.
    async function showStill() {
      const centre = middle(board);
      onLiftoff();
      body.style.visibility = "visible";
      body.style.transform = at(centre, 1);
      caption.style.transform = captionAt(centre, 1);
      halo.style.transform = haloAt(centre);
      const fade = [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }];
      await Promise.all([halo, body, caption].map((el) => play(el, fade, { duration: 1800 })));
      finish(true);
    }

    async function show() {
      const start = middle(from);
      const centre = middle(board);
      const goal = middle(home);
      onLiftoff();
      body.style.visibility = "visible";

      // 1. It comes alive: grows as it moves out over the board.
      await play(body, [{ transform: at(start, start.width / size) }, { transform: at(centre, 1, 360) }],
        { duration: 700, easing: "cubic-bezier(0.34, 1.3, 0.64, 1)" });

      // 2. It earns its glow: a quick shake, a shrink to wind up, then a pop that bursts into light.
      const glow = (px) => `drop-shadow(0 0 ${px}px rgb(242 193 78 / 0.95))`;
      await play(star, [0, -5, 6, -7, 7, -5, 0].map((deg) => ({ transform: `rotate(${deg}deg)`, filter: glow(0) })),
        { duration: 380 });
      await play(star, [{ transform: "scale(1)", filter: glow(0) }, { transform: "scale(0.78)", filter: glow(4) }],
        { duration: 220, easing: "ease-in-out" });

      const burst = { duration: 550, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" };
      play(body.querySelector(".star-ring"),
        [{ opacity: 0.9, transform: "scale(0.4)" }, { opacity: 0, transform: "scale(2.2)" }], burst).catch(() => {});
      body.querySelectorAll("i").forEach((spark, i) => {
        const turn = `rotate(${(360 / SPARKS) * i}deg)`;
        play(spark, [
          { opacity: 1, transform: `${turn} translateY(-${size * 0.35}px) scaleY(1)` },
          { opacity: 0, transform: `${turn} translateY(-${size * 1.1}px) scaleY(0.3)` },
        ], burst).catch(() => {});
      });
      halo.style.transform = haloAt(centre);
      // The star's pop. The caption bursts out of the star and the halo fades up on the same beat.
      const pop = { duration: 600, easing: "ease-out" };
      play(halo, [{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 1 }], pop).catch(() => {});
      play(caption, [
        { opacity: 0, transform: captionAt(centre, 0.5, 0.12) },
        { opacity: 1, transform: captionAt(centre, 1.3, 0.43), offset: 0.3 },
        { opacity: 1, transform: captionAt(centre, 1) },
      ], pop).catch(() => {});
      await play(star, [
        { transform: "scale(0.78)", filter: glow(4) },
        { transform: "scale(1.35)", filter: glow(34), offset: 0.3 },
        { transform: "scale(1)", filter: glow(14) },
      ], pop);
      await play(star, [{ filter: glow(14) }, { filter: glow(14) }], { duration: 500 }); // time to read it

      // 3. It flies home, on a slight arc, and drops into the stats button.
      for (const el of [halo, caption]) play(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 200 }).catch(() => {});
      const via = { x: (centre.x + goal.x) / 2 + 30, y: (centre.y + goal.y) / 2 + 30 };
      await play(body, [
        { transform: at(centre, 1, 360) },
        { transform: at(via, 0.55, 180), offset: 0.5 },
        { transform: at(goal, 24 / size) },
      ], { duration: 650, easing: "cubic-bezier(0.55, 0, 0.85, 0.6)" });
      finish(true);
    }

    // A show that fails must still unlock the page. (After a cancel, which also rejects, this does nothing.)
    timer = setTimeout(() => (still.matches ? showStill() : show()).catch(() => finish(true)), delay);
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
