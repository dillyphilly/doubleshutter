// The win celebration: confetti, then a card with a happy dance and a Share button.

// Happy-dance GIFs, as file names inside docs/gifs/. Each win shows one this device hasn't seen yet.
const GIFS = ["baby.gif", "bob.gif", "carl.gif", "carlton.gif", "lisa.gif", "reggie.gif", "sam.gif"];

const CARD_DELAY_MS = 600;
const RAIN_MS = 1800; // new confetti keeps arriving this long
const COLORS = ["#f2c14e", "#4fd08a", "#6d8ee0", "#8f72d6", "#e0645c"];

const dialog = document.getElementById("celebrate");
const canvas = dialog.querySelector(":scope > canvas"); // the confetti layer
const card = dialog.querySelector(".card");
const art = document.getElementById("celebrate-art");
const shareBtn = document.getElementById("celebrate-share");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let win = null; // { turns, training, perfect, gifUrl, gifFile } for the card on screen
let frame = null;
let cardTimer = null;

// ---- Confetti --------------------------------------------------------------
function confetti() {
  const ctx = canvas.getContext("2d");
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.scale(dpr, dpr);

  const between = (a, b) => a + Math.random() * (b - a);
  const piece = (x, y, vx, vy) => ({
    x, y, vx, vy, size: between(6, 12), angle: between(0, 7), spin: between(-9, 9),
    color: COLORS[Math.floor(Math.random() * COLORS.length)],
  });
  // Two cannons in the bottom corners, strong enough to reach near the top of any screen.
  const gravity = 900; // px/s²
  const reach = Math.sqrt(2 * gravity * h);
  const pieces = [];
  for (let i = 0; i < 90; i++) {
    for (const [x, side] of [[0, 1], [w, -1]]) {
      pieces.push(piece(x, h, side * between(0.05, 0.9) * w, -between(0.6, 1.35) * reach));
    }
  }

  const t0 = performance.now();
  let last = t0, owed = 0;
  const step = (now) => {
    const dt = Math.min(0.05, Math.max(0, now - last) / 1000);
    last = now;
    if (now - t0 < RAIN_MS) {
      for (owed += dt * 90; owed >= 1; owed--) pieces.push(piece(between(0, w), -12, between(-40, 40), between(60, 180)));
    }
    ctx.clearRect(0, 0, w, h);
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i];
      // Air drag: launches slow down quickly, and everything flutters down at a gentle speed.
      p.vx *= 1 - 0.9 * dt;
      p.vy = Math.min(p.vy + gravity * dt, 220);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      if (p.y > h + 20 && p.vy > 0) { pieces.splice(i, 1); continue; }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, (p.size / 2) * (0.4 + Math.abs(Math.sin(p.angle * 2))));
      ctx.restore();
    }
    frame = pieces.length ? requestAnimationFrame(step) : null;
  };
  frame = requestAnimationFrame(step);
}

// ---- The dance ------------------------------------------------------------
// Which GIFs have had their turn, remembered on this device so reloading doesn't start over.
let seen = [];

function nextGif() {
  try { seen = JSON.parse(localStorage.getItem("ds-gifs-seen")) ?? seen; } catch { /* storage unavailable */ }
  let left = GIFS.filter((n) => !seen.includes(n));
  if (!left.length) {
    // A new round, which mustn't open with the one that just closed the last.
    const last = seen.at(-1);
    left = GIFS.length > 1 ? GIFS.filter((n) => n !== last) : GIFS;
    seen = [];
  }
  const name = left[Math.floor(Math.random() * left.length)];
  seen = [...seen, name];
  try { localStorage.setItem("ds-gifs-seen", JSON.stringify(seen)); } catch { /* storage unavailable */ }
  return name;
}

// The file is fetched up front: sharing must start straight from the tap, with no waiting.
function showDance(current) {
  art.replaceChildren();
  if (!GIFS.length) return;
  const name = nextGif();
  current.gifUrl = new URL(`gifs/${encodeURIComponent(name)}`, import.meta.url).href;

  const img = new Image();
  img.alt = "A happy dance";
  img.onerror = () => { art.replaceChildren(); current.gifUrl = null; };
  if (reducedMotion.matches) {
    // A still: the first frame, copied to a canvas.
    img.onload = () => {
      const still = document.createElement("canvas");
      still.width = img.naturalWidth;
      still.height = img.naturalHeight;
      still.getContext("2d").drawImage(img, 0, 0);
      if (win === current) art.replaceChildren(still);
    };
  } else {
    art.append(img);
  }
  img.src = current.gifUrl;

  fetch(current.gifUrl)
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(r.status))))
    .then((blob) => { current.gifFile = new File([blob], name, { type: "image/gif" }); })
    .catch(() => {}); // sharing falls back to a link
}

// ---- Sharing ---------------------------------------------------------------
async function share() {
  const { turns, training, perfect, gifUrl, gifFile } = win;
  const message = `🎉 I ${perfect ? "played a perfect game and " : ""}shut the box in Double Shutter in ${turns} turns!${training ? " (training mode)" : ""}`;
  const game = new URL(".", import.meta.url).href;
  const linked = [message, gifUrl, game].filter(Boolean).join("\n");

  if (navigator.share) {
    // The GIF itself where the device allows it, otherwise a link to it.
    const attach = gifFile && navigator.canShare?.({ files: [gifFile] });
    try {
      await navigator.share(attach ? { files: [gifFile], text: `${message}\n${game}` } : { text: linked });
      return;
    } catch (e) {
      if (e.name === "AbortError") return; // the player closed the share sheet
    }
  }
  try {
    await navigator.clipboard.writeText(linked);
    shareBtn.textContent = "Copied ✓";
  } catch {
    shareBtn.textContent = "Couldn't copy";
  }
}

// ---- Opening and closing ---------------------------------------------------
export function celebrate({ turns, training, perfect }) {
  closeCelebration();
  win = { turns, training, perfect, gifUrl: null, gifFile: null };
  shareBtn.textContent = "Share";
  document.getElementById("celebrate-training").hidden = !training;
  document.getElementById("celebrate-title").textContent = perfect ? "Perfect win!" : "You shut the box!";
  document.getElementById("celebrate-perfect").hidden = !perfect;
  showDance(win);
  card.classList.remove("on");
  dialog.showModal();
  if (!reducedMotion.matches) confetti();
  cardTimer = setTimeout(() => {
    card.classList.add("on");
    shareBtn.focus();
  }, reducedMotion.matches ? 0 : CARD_DELAY_MS);
}

// Show the last win's card again, as it was, without the fanfare.
export function reopenCelebration() {
  if (!win || dialog.open) return;
  shareBtn.textContent = "Share";
  card.classList.add("on");
  dialog.showModal();
  shareBtn.focus();
}

function closeCelebration() {
  if (dialog.open) dialog.close();
}

dialog.addEventListener("close", () => {
  clearTimeout(cardTimer);
  cancelAnimationFrame(frame);
  frame = null;
  canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
});
dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); }); // outside the card
document.getElementById("celebrate-close").addEventListener("click", closeCelebration);
shareBtn.addEventListener("click", share);
