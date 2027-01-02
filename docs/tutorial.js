// Guided lessons played on the real board with fixed dice. A card beside each step says what to do, the
// thing to tap pulses, and everything else ignores taps until the lesson moves on.

const $ = (id) => document.getElementById(id);

export function createTutorial(game) {
  const roll = () => [$("roll")];
  const tiles = (...spots) => () => spots.map(([row, col]) => game.tile(row, col));
  const graph = () => [$("winprob")];
  const chip = () => [$("status")];
  const debt = () => [document.querySelector("#status .tally")];
  const rolled = () => game.state().pending;
  const moved = (turn) => () => !game.state().pending && game.state().turn === turn;

  // A step ends when `until` turns true, or with the card's button when it has none.
  const LESSONS = {
    basics: [
      { text: "Welcome! The goal is to shut every tile. Tap Roll.", targets: roll,
        enter: () => game.deal([3, 4]), until: rolled },
      { text: "You rolled 7. Tap tiles that add up to 7. For now, shut the 7.",
        targets: tiles([0, 6]), until: moved(1) },
      { text: "This chip counts your turns. The gold star beside it means every move so far has been the best one. Keep it to the end for a perfect game.",
        look: chip },
      { text: "A 3 appeared! Shutting a bottom tile reveals the top tile above it. Roll again.",
        targets: roll, enter: () => game.deal([5, 3]), until: rolled },
      { text: "You can combine tiles, including revealed ones. Tap the top 3 and the bottom 5.",
        targets: tiles([1, 6], [0, 4]), until: moved(2) },
      { text: "Shutting the 8 alone would have been better, so the star dropped off and a red number took its place.",
        look: chip },
      { text: "The red number is how far you are from optimal. That move gave up 3.5 points of your chance to shut the box.",
        look: debt },
      { text: "Each weaker move adds to it, so the closer to zero, the better. Your stats show the average lost per move under Move score.",
        look: debt },
      { text: "Let’s skip ahead a few turns, to the end of a game." },
      // Every tile shut except the top 3 and top 1.
      { text: "With 6 or less showing, you roll just one die. Tap Roll.", targets: roll,
        enter: () => {
          game.jump([Array(9).fill(0), [0, 0, 0, 0, 0, 0, 3, 0, 1]], 9);
          game.deal([4, 1]);
        }, until: rolled },
      { text: "Shut the last two tiles.", targets: tiles([1, 6], [1, 8]), until: () => game.state().won },
      { text: "🎉 You shut the box, so the red number is flicked away. In a real game, if nothing adds up to your roll, the game ends.",
        button: "Start playing" },
    ],
    training: [
      { text: "This is your win probability: the chance you’ll shut the box from here if you make the best move every time.",
        look: () => [$("wp-num")] },
      { text: "Making those best moves is optimal play. The graph above that number helps you learn it, move by move.",
        look: graph },
      { text: "Tap Roll.", targets: roll, enter: () => game.deal([3, 4]), until: rolled },
      { text: "Each roll adds a hollow dot, labelled with its total. The line’s height is your win probability, and a roll can nudge it either way. That’s luck.",
        look: graph, focus: true },
      { text: "Now try a weaker move: shut the 3 and the 4.", targets: tiles([0, 2], [0, 3]), until: moved(1) },
      { text: "Each move adds a filled dot, labelled with the tiles you shut. The line dropped here: your move gave up chances that a better one would have kept.",
        look: graph, focus: true },
      { text: "Go back and find that better move. Tap the undo arrow.",
        targets: () => [$("wp-prev")], until: () => game.state().viewing },
      { text: "You’re looking at the past. Tap Revert to take the move back. The dice stay the same.",
        targets: roll, until: () => !game.state().viewing && rolled() && game.state().events === 2 },
      { text: "This time, shut the 7.", targets: tiles([0, 6]), until: moved(1) },
      { text: "The line stayed level, so that was the best move. Reverting after a drop to find it is how you learn optimal play.",
        look: graph, focus: true },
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
    marked.forEach((el) => ["data-tut", "data-tut-look"].forEach((a) => el.removeAttribute(a)));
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
  // above the turn chip, where it hides nothing the lesson asks the player to watch. A step about the win
  // chance sits right on top of the graph. A step with nothing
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
    } else if (about.closest("#winprob")) {
      // Right over the graph: these steps only ask to be read, and the board behind has stepped back.
      top = box("winprob").top - height - 10;
      side = "above";
    } else if (about === $("roll") && !game.state().training && box("slot").bottom + 14 + height < innerHeight - 8) {
      top = box("slot").bottom + 14;
      side = "below";
    } else {
      top = box("status-row").top - height - 14;
      if (about === $("status") || about.classList.contains("tally")) side = "above";
      // The arrow only where it leads straight there: past the chip's row it would point at a button.
      if (about === $("train") || about.closest("#board")) side = "above";
    }
    top = `${Math.round(Math.max(roof, Math.min(top, innerHeight - height - 8)))}px`;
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

  function show() {
    const step = lesson[index];
    const last = index === lesson.length - 1;
    mark([]);
    step.enter?.();
    game.focus(!!step.focus);
    mark(step.targets?.() ?? [], step.look?.() ?? []);
    showCard({
      count: `${index + 1} of ${lesson.length}`,
      text: step.text,
      button: step.until ? null : step.button ?? "Next",
      dismiss: last ? "" : "Exit tutorial",
    });
    document.body.classList.toggle("tut-card-action", !step.until);
    // On a short screen (a phone on its side) the graph is below the fold, so the lesson scrolls to it and back.
    if (marked[0]?.closest("#winprob")) $("winprob").scrollIntoView({ block: "end", behavior: "smooth" });
    else window.scrollTo({ top: 0, behavior: "smooth" });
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
    game.focus(false);
    card.hidden = true;
    card.classList.remove("placed");
    window.scrollTo({ top: 0 });
    document.body.classList.remove("tutoring", "tut-card-action");
    const done = onClose;
    onClose = null;
    done?.();
  }

  // A lesson fades out, the board is swapped while nothing shows, and a new game fades in.
  function close() {
    if (closing) return;
    mark([]);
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
