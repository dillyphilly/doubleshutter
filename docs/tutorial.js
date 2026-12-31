// Guided lessons played on the real board with fixed dice. A card beside each step says what to do, the
// thing to tap pulses, and everything else ignores taps until the lesson moves on.

const $ = (id) => document.getElementById(id);

export function createTutorial(game) {
  const roll = () => [$("roll")];
  const tiles = (...spots) => () => spots.map(([row, col]) => game.tile(row, col));
  const rolled = () => game.state().pending;
  const moved = (turn) => () => !game.state().pending && game.state().turn === turn;

  const viewingStart = () => game.state().viewing && game.state().at === 0;

  // A step ends when `until` turns true, or with the card's button when it has none.
  const LESSONS = {
    basics: [
      { text: "Welcome! The goal is to shut every tile. Tap Roll.", targets: roll,
        enter: () => game.deal([3, 4]), until: rolled },
      { text: "You rolled 7. Tap tiles that add up to 7. For now, shut the 7.",
        targets: tiles([0, 6]), until: moved(1) },
      { text: "A 3 appeared! Shutting a bottom tile reveals the top tile above it. Roll again.",
        targets: roll, enter: () => game.deal([5, 3]), until: rolled },
      { text: "You can combine tiles, including revealed ones. Tap the top 3 and the bottom 5.",
        targets: tiles([1, 6], [0, 4]), until: moved(2) },
      { text: "Let’s skip ahead a few turns, to the end of a game." },
      // Every tile shut except the top 3 and top 1.
      { text: "With 6 or less showing, you roll just one die. Tap Roll.", targets: roll,
        enter: () => {
          game.jump([Array(9).fill(0), [0, 0, 0, 0, 0, 0, 3, 0, 1]], 9);
          game.deal([4, 1]);
        }, until: rolled },
      { text: "Shut the last two tiles.", targets: tiles([1, 6], [1, 8]), until: () => game.state().won },
      { text: "🎉 You shut the box! In a real game, if nothing adds up to your roll, the game ends.",
        button: "Start playing" },
    ],
    training: [
      { text: "Training mode shows your chance of winning with best play.", look: () => [$("wp-num")] },
      { text: "Tap Roll and watch the number.", targets: roll,
        enter: () => game.deal([3, 4]), until: rolled },
      { text: "Try a weaker move: shut the 3 and the 4.", targets: tiles([0, 2], [0, 3]), until: moved(1) },
      { text: "Your win chance dropped, so there was a better move. Tap the undo arrow to look back.",
        targets: () => [$("wp-prev")], until: () => game.state().viewing },
      { text: "You’re looking at the past. Tap Revert to take the move back. The dice stay the same.",
        targets: roll, until: () => !game.state().viewing && rolled() && game.state().events === 2 },
      { text: "This time, shut the 7.", targets: tiles([0, 6]), until: moved(1) },
      { text: "Much better. Let’s skip ahead a few turns, so there’s more to look back on." },
      { text: "Press and hold the undo arrow to rewind all the way to the start.",
        targets: () => [$("wp-prev")], gesture: "hold", until: viewingStart,
        // [dice, tiles shut] for each skipped turn.
        enter: () => game.play([
          [[5, 3], [[1, 6], [0, 4]]],
          [[5, 4], [[0, 8]]],
          [[6, 4], [[0, 5], [0, 3]]],
        ]) },
      { text: "Now press and hold the redo arrow to fast-forward to the present.",
        targets: () => [$("wp-next")], gesture: "hold", until: () => !game.state().viewing },
      { text: "You can scroll, too. Swipe the graph to the right, all the way back to the start.",
        targets: () => [$("winprob")], gesture: "swipe-right", until: viewingStart },
      { text: "Now swipe left, all the way back to the Now dot.",
        targets: () => [$("winprob")], gesture: "swipe-left", until: () => !game.state().viewing },
      { text: "That’s training mode. Turn it on or off with the cap before your first roll.",
        button: "Start playing" },
    ],
  };

  const card = $("tutorial");
  const next = $("tut-next");
  const skip = $("tut-skip");
  let lesson = null; // the running lesson's steps
  let index = 0;
  let offering = false;
  let closing = false; // fading out
  let onClose = null;
  let marked = [];

  function mark(elements, look = []) {
    marked.forEach((el) => ["data-tut", "data-tut-look", "data-gesture"].forEach((a) => el.removeAttribute(a)));
    marked = [...elements, ...look];
    elements.forEach((el) => el.setAttribute("data-tut", ""));
    look.forEach((el) => el.setAttribute("data-tut-look", ""));
  }

  function showCard({ count = "", text, button = null, dismiss = "Exit tutorial" }) {
    card.hidden = false;
    $("tut-count").textContent = count;
    $("tut-text").textContent = text;
    next.hidden = !button;
    next.textContent = button ?? "";
    skip.textContent = dismiss;
    skip.hidden = !dismiss;
    cancelAnimationFrame(placing);
    keepPlaced();
  }

  // The card floats by what the step is about: under the Roll button while there is room there, otherwise
  // above the turn chip, where it hides nothing the lesson asks the player to watch. A step with nothing
  // to point at sits over the board. The offer points at the training cap.
  let placing = null;

  function place() {
    const box = (id) => $(id).getBoundingClientRect();
    const about = offering ? $("train") : marked[0];
    const height = card.offsetHeight;
    const roof = parseFloat(getComputedStyle(document.querySelector("header")).paddingTop) - 4; // clear of the notch
    let top, side = "";
    if (!about) {
      const board = box("board");
      top = board.top + (board.height - height) / 2;
    } else if (about === $("roll") && !game.state().training && box("slot").bottom + 14 + height < innerHeight - 8) {
      top = box("slot").bottom + 14;
      side = "below";
    } else {
      top = box("status-row").top - height - 14;
      // The arrow only where it leads straight there: past the chip's row it would point at a button.
      if (about === $("train") || about.closest("#board")) side = "above";
    }
    top = `${Math.round(Math.max(roof, top))}px`;
    if (card.style.top !== top) card.style.top = top;
    card.dataset.side = side;
    if (!side) return;
    const target = about.getBoundingClientRect();
    const at = target.left + target.width / 2 - card.getBoundingClientRect().left;
    card.style.setProperty("--arrow", `${Math.round(Math.max(20, Math.min(card.offsetWidth - 20, at)))}px`);
  }

  // Followed frame by frame, as the board moves when training mode, the chart or the screen changes.
  function keepPlaced() {
    if (card.hidden) return;
    place();
    card.classList.add("placed"); // from here on it glides between places
    placing = requestAnimationFrame(keepPlaced);
  }

  // An animated finger over the target, for gestures that a pulse (meaning "tap") can't show.
  const hint = $("tut-gesture");
  let gesture = null; // { kind, el, target } while one shows
  let following = null;

  function follow() {
    const { left, top, width, height } = gesture.el.getBoundingClientRect();
    Object.assign(hint.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    following = requestAnimationFrame(follow);
  }

  function showGesture(kind, target) {
    cancelAnimationFrame(following);
    clearInterval(resting);
    gesture = null;
    hint.hidden = !kind;
    hint.classList.remove("touching");
    if (!kind) return;
    target.setAttribute("data-gesture", "");
    gesture = { kind, target, el: kind === "hold" ? target : $("wp-chart") };
    hint.dataset.kind = kind;
    follow();
  }

  // A swipe can take several goes, so its hint waits for the graph to sit still for a while.
  const REST_MS = 1200;
  let resting = null;

  function returnAfterRest() {
    clearInterval(resting);
    let still = 0;
    resting = setInterval(() => {
      still = game.state().moving ? 0 : still + 100;
      if (still < REST_MS) return;
      clearInterval(resting);
      hint.hidden = true;
      hint.classList.remove("touching");
      void hint.offsetWidth; // start the animation from the beginning
      hint.hidden = false;
    }, 100);
  }

  // The hint gets out of the way when the player touches the target.
  function touched(e) {
    if (!gesture?.target.contains(e.target)) return;
    hint.classList.add("touching");
    if (gesture.kind !== "hold") returnAfterRest();
  }
  window.addEventListener("pointerdown", touched, true);
  window.addEventListener("wheel", touched, { capture: true, passive: true });
  // Let go of an arrow too soon and its hint comes straight back.
  for (const type of ["pointerup", "pointercancel"]) {
    window.addEventListener(type, () => {
      if (gesture?.kind === "hold") hint.classList.remove("touching");
    }, true);
  }

  function show() {
    const step = lesson[index];
    const last = index === lesson.length - 1;
    mark([]);
    showGesture(null);
    step.enter?.();
    mark(step.targets?.() ?? [], step.look?.() ?? []);
    showCard({
      count: `${index + 1} of ${lesson.length}`,
      text: step.text,
      button: step.until ? null : step.button ?? "Next",
      dismiss: last ? "" : "Exit tutorial",
    });
    document.body.classList.toggle("tut-card-action", !step.until);
    showGesture(step.gesture, marked[0]);
  }

  function advance() {
    index += 1;
    show();
  }

  const FADE_OUT_MS = 220;
  const FADE_IN_MS = 320;
  const fade = (elements, from, to, duration) =>
    elements.map((el) => el.animate([{ opacity: from }, { opacity: to }], { duration, fill: "forwards" }));

  function dismiss() {
    offering = false;
    card.hidden = true;
    card.classList.remove("placed");
    document.body.classList.remove("tutoring", "tut-card-action");
    const done = onClose;
    onClose = null;
    done?.();
  }

  // A lesson fades out, the board is swapped while nothing shows, and a new game fades in.
  function close() {
    if (closing) return;
    mark([]);
    showGesture(null);
    if (!lesson) return dismiss(); // only the offer was showing
    closing = true;
    const training = lesson === LESSONS.training;
    const main = document.querySelector("main");
    const out = fade([card, main], 1, 0, FADE_OUT_MS);
    setTimeout(() => {
      lesson = null;
      closing = false;
      dismiss();
      game.end(training);
      out.forEach((a) => a.cancel());
      fade([main], 0, 1, FADE_IN_MS).forEach((a) => a.finished.then(() => a.cancel()));
    }, FADE_OUT_MS);
  }

  function start(name, done = null) {
    if (lesson) return;
    offering = false;
    onClose = done;
    game.begin(name === "training");
    lesson = LESSONS[name];
    index = 0;
    document.body.classList.add("tutoring");
    show();
  }

  // Asks before starting the training lesson. It doesn't block anything: rolling dismisses it.
  function offerTraining() {
    offering = true;
    document.body.classList.add("tutoring");
    showCard({ text: "Want a quick look at how training mode works?", button: "Show me", dismiss: "No thanks" });
  }

  next.addEventListener("click", () => {
    if (offering) start("training");
    else if (index === lesson.length - 1) close();
    else advance();
  });
  skip.addEventListener("click", close);

  // While a lesson runs, only the card and the marked targets respond.
  function block(e) {
    if (!lesson || (!closing && e.target.closest?.("#tutorial, [data-tut]"))) return;
    if (e.type === "keydown" && !["Enter", " ", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  for (const type of ["pointerdown", "click", "keydown", "wheel"]) {
    window.addEventListener(type, block, { capture: true, passive: false });
  }

  return {
    start,
    offerTraining,
    get active() { return !!lesson; },
    get holdable() { return lesson?.[index]?.gesture === "hold"; }, // may an arrow repeat while held?
    // Called after every board render.
    check() {
      if (offering && (game.state().pending || game.state().turn > 0)) return close();
      const step = closing ? null : lesson?.[index];
      if (!step?.until?.()) return;
      // Wait for the current tap to finish its own work before changing the step.
      queueMicrotask(() => { if (lesson?.[index] === step && step.until()) advance(); });
    },
  };
}
