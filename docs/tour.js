// The end of onboarding: four stops that point out training mode, a new game, stats and help on their real
// buttons. It is a modal dialog with a see-through backdrop, so nothing else can be tapped or reached
// by keyboard while it shows, and only its own button ends it.

const STOPS = [
  { target: "train", title: "Training mode",
    text: "See your win chance and undo moves. Turn it on before your first roll." },
  { target: "new", title: "New game",
    text: "Start over at any point. A game you leave partway counts as a loss." },
  { target: "stats-btn", title: "Your stats", text: "Your streaks, perfect games and best comeback." },
  { target: "rules-btn", title: "Help", text: "The rules and lessons, any time." },
];

// `delay` holds the first card back while the board settles. The dialog is up, and blocking, all along.
export function startTour(delay = 0) {
  const dialog = document.createElement("dialog");
  dialog.className = "tour";
  dialog.setAttribute("closedby", "none");
  dialog.setAttribute("aria-labelledby", "tour-title");
  dialog.setAttribute("aria-describedby", "tour-text");
  dialog.innerHTML = '<h2 id="tour-title"></h2><p id="tour-text"></p>'
    + '<div><span></span><button type="button" class="primary"></button></div>';
  const [title, text, foot] = dialog.children;
  const [count, next] = foot.children;
  let index = 0;
  let target = null;

  // Under the button it is about, its arrow on the button's middle, without leaving the screen.
  function place() {
    const r = target.getBoundingClientRect();
    const width = dialog.offsetWidth;
    const middle = r.left + r.width / 2;
    const left = Math.max(8, Math.min(middle - width / 2, document.documentElement.clientWidth - width - 8));
    dialog.style.left = `${left}px`;
    dialog.style.top = `${r.bottom + 12}px`;
    dialog.style.setProperty("--arrow", `${middle - left}px`);
  }

  function show() {
    const stop = STOPS[index];
    target?.classList.remove("tour-target");
    target = document.getElementById(stop.target);
    target.classList.add("tour-target");
    title.textContent = stop.title;
    text.textContent = stop.text;
    count.textContent = `${index + 1} of ${STOPS.length}`;
    next.textContent = index === STOPS.length - 1 ? "Got it" : "Next";
    place();
  }

  next.addEventListener("click", () => {
    if (++index < STOPS.length) show();
    else dialog.close();
  });
  // Escape would otherwise end it early.
  const hold = (e) => { if (e.key === "Escape") e.preventDefault(); };
  window.addEventListener("keydown", hold, true);
  dialog.addEventListener("cancel", (e) => e.preventDefault());
  dialog.addEventListener("close", () => {
    window.removeEventListener("keydown", hold, true);
    target?.classList.remove("tour-target");
    document.body.classList.remove("touring");
    window.removeEventListener("resize", place);
    dialog.remove();
  });

  document.body.append(dialog);
  dialog.classList.add("waiting");
  dialog.showModal();
  setTimeout(() => {
    dialog.classList.remove("waiting");
    document.body.classList.add("touring");
    window.addEventListener("resize", place);
    show();
    next.focus({ preventScroll: true });
  }, delay);
}
