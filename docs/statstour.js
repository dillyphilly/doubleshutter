// A walkthrough of the stats screen, both sides of it, in a card floating beside each part. It is
// offered the first time the screen is opened, and can be started again from the help panel.

const SEEN = "ds-stats-tour";
const $ = (id) => document.getElementById(id);
const visible = (el) => el && !el.closest("[hidden]");

/**
 * `dialog` is the stats screen. `social()` says whether there is a Friends side, `named()` whether the
 * player has signed in and chosen a name, and `goTo(side)` shows "you" or "friends". Call `refresh()` whenever the screen redraws, and `end()` when it closes.
 */
export function createStatsTour({ dialog, social, named, goTo }) {
  const card = dialog.querySelector(".card");
  const box = document.createElement("section");
  box.className = "stats-tour";
  box.setAttribute("aria-label", "Stats walkthrough");
  box.innerHTML = '<p class="count"></p><p class="words" aria-live="polite"></p>'
    + '<div><button type="button" class="skip"></button><button type="button" class="primary"></button></div>';
  const [count, words, buttons] = box.children;
  const [skip, next] = buttons.children;
  let steps = null; // the running walkthrough, or null
  let index = 0;
  let offering = false;
  let marked = null;

  // The Friends side shows different things before signing in, naming yourself and making a friend.
  // Only a named player has somewhere to invite from, so only they get the stop about it.
  const friendsStops = () => {
    if (!social()) return [];
    const stop = (target, text) => ({ side: "friends", target: () => target() ?? $("stats-tabs"), text });
    const shown = (...ids) => ids.map($).find(visible);
    const about = stop(() => shown("leaderboard", "friends-guest", "friend-name", "friends-none"), () => {
      if (visible($("leaderboard"))) return "Friends: pick a number to rank everyone by. Tap a friend to see their stats.";
      const first = visible($("friends-guest")) ? "sign in and invite someone"
        : visible($("friend-name")) ? "choose a name and invite someone" : "have a friend";
      return `Friends: once you ${first}, `
        + "you can rank each other on these numbers and see their stats.";
    });
    if (!named()) return [about];
    return [about, stop(() => shown("friends-tools"), () => "Invite a friend with a link. It works for 7 days.")];
  };
  const allSteps = () => [
    { side: "you", target: () => $("stats-numbers"),
      text: () => "Your nine numbers. Gold is perfect games, purple is shutting the box. Tap one to see it over time." },
    { side: "you", target: () => $("stats-numbers").querySelector(".comeback"),
      text: () => "Once you’ve won, tap Best comeback to watch that game again." },
    { side: "you", target: () => $("cal-days").parentElement,
      text: () => "The calendar marks the days you played, in purple where you shut the box." },
    ...friendsStops(),
  ];

  function mark(el) {
    marked?.classList.remove("stats-tour-target");
    marked = el;
    marked?.classList.add("stats-tour-target");
  }

  // Points at the step's part of the screen, which may only just have arrived from the server.
  function point() {
    const step = steps[index];
    const target = step.target();
    words.textContent = step.text();
    if (target !== marked) {
      mark(target);
      // Scrolls the stats only: the page behind must stay put.
      const above = target.getBoundingClientRect().top - card.getBoundingClientRect().top;
      card.scrollTop += above - card.querySelector(".stats-bar").offsetHeight - 10;
    }
    place();
  }

  // Under what it is about, else over it, else along the bottom. The offer sits in the middle.
  function place() {
    const screen = dialog.getBoundingClientRect();
    const height = box.offsetHeight;
    let top = (screen.height - height) / 2;
    if (marked) {
      const at = marked.getBoundingClientRect();
      const under = at.bottom - screen.top + 14, over = at.top - screen.top - height - 14;
      const lowest = screen.height - height - 12;
      top = under <= lowest ? under : over >= card.querySelector(".stats-bar").offsetHeight ? over : lowest;
    }
    box.style.top = `${Math.max(8, top)}px`;
  }
  card.addEventListener("scroll", () => { if (steps) place(); }, { passive: true });
  window.addEventListener("resize", () => { if (steps || offering) place(); });

  function show() {
    const step = steps[index];
    goTo(step.side);
    count.textContent = `${index + 1} of ${steps.length}`;
    skip.textContent = "Skip";
    skip.hidden = index === steps.length - 1;
    next.textContent = index === steps.length - 1 ? "Done" : "Next";
    point();
  }

  function end() {
    steps = null;
    offering = false;
    mark(null);
    box.remove();
    dialog.classList.remove("walking");
  }

  // Walked to the end, the player stays on the side it ended on, Friends. Skipping goes back to their own.
  function finish(skipped) {
    const walked = !!steps;
    end();
    if (walked) {
      if (skipped) goTo("you");
      card.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function start() {
    end();
    remember();
    steps = allSteps();
    index = 0;
    dialog.append(box);
    dialog.classList.add("walking");
    show();
    next.focus({ preventScroll: true });
  }

  function offer() {
    end();
    remember();
    offering = true;
    count.textContent = "";
    words.textContent = "Want a quick look around your stats?";
    skip.textContent = "No thanks";
    skip.hidden = false;
    next.textContent = "Show me";
    dialog.append(box);
    place();
  }

  function remember() {
    try { localStorage.setItem(SEEN, "1"); } catch { /* storage unavailable */ }
  }

  next.addEventListener("click", () => {
    if (offering) start();
    else if (index === steps.length - 1) finish(false);
    else {
      index += 1;
      show();
    }
  });
  skip.addEventListener("click", () => finish(true));

  // While it walks, only the card underneath and the way out respond. Scrolling still works.
  card.addEventListener("click", (e) => {
    if (!steps || e.target.closest("#stats-close")) return;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  // The friends arrive from the server after their side is already showing.
  new MutationObserver(() => { if (steps) point(); })
    .observe($("friends"), { attributes: true, attributeFilter: ["hidden"], childList: true, subtree: true });

  return {
    start,
    end,
    /** Offers it, unless it has been offered on this device before. */
    offerOnce() {
      try { if (localStorage.getItem(SEEN)) return; } catch { return; } // storage unavailable: don't nag
      offer();
    },
    refresh() { if (steps) point(); },
  };
}
