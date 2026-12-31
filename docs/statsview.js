// The stats screen: nine lifetime numbers and a calendar of the days played, for the player or for
// one of their friends. The Friends side is in friendsview.js.

import { summarize, timeline, localDay } from "./stats.js?v=4";
import { loadGames } from "./store.js?v=3";
import { fmtChance, fmtPoints, plural } from "./leaderboard.js?v=4";
import { createFriendsView } from "./friendsview.js?v=7";
import { createStatsTour } from "./statstour.js?v=6";
import { drawGraph } from "./statsgraph.js?v=4";

const $ = (id) => document.getElementById(id);
const BEST_WIN_RATE = 0.0649; // win chance from the start with best play

const dateOf = (day) => new Date(`${day}T12:00:00`);
const fmtDay = (day, options) => dateOf(day).toLocaleDateString(undefined, options);

function el(tag, className, text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

const STATUS = {
  syncing: "Syncing…", synced: "Up to date", offline: "Couldn’t sync. Your games are saved here for now.",
  "signed-out": "You’ve been signed out. Sign in to keep syncing.",
};

/**
 * `watch(game, lowAt)` plays back a saved game, opening on that event. `sync` is from sync.js; call
 * `refresh()` when it reports a change.
 */
export function createStatsView({ watch, sync }) {
  const dialog = $("stats");
  let own = null; // the player's stats
  let stats = null; // the ones on show
  let side = "you"; // or "friends"
  let friend = null; // the friend whose stats are on show, { id, name, stats }
  let lastStatus = null; // of syncing
  let left = null; // where the screen was when a comeback was opened from it
  let month = null; // the first of the month on show
  let graphed = null; // the stat whose graph has taken the grid's place, by its key

  const possessive = (name) => `${name}’${/s$/i.test(name) ? "" : "s"}`;

  // With a `key`, one of the player's own tiles opens its graph when tapped.
  function tile(label, value, note, color = "", key = null) {
    const box = el("div", `stat ${color}`.trim());
    box.append(el("dt", "", label), el("dd", "value", value), el("dd", "note", note));
    if (!key || friend) return box; // friends' games aren't here, only their totals
    const button = el("button", "open");
    button.type = "button";
    button.dataset.stat = key;
    button.setAttribute("aria-label", `${label}, ${value}. See it over time`);
    button.addEventListener("click", () => openGraph(key));
    const cell = el("dd", "cover");
    cell.append(button);
    box.append(cell);
    return box;
  }

  function openGraph(key) {
    graphed = key;
    showGraph();
    $("stat-back").focus({ preventScroll: true });
  }

  function closeGraph() {
    graphed = null;
    showGraph();
  }

  function showGraph() {
    const open = !!graphed && !friend;
    $("stat-area").classList.toggle("graphing", open); // the grid keeps its room underneath
    $("stat-graph").hidden = !open;
    $("stat-hint").hidden = !!friend;
    if (open) drawGraph($("stat-graph"), graphed, timeline(loadGames()));
  }
  $("stat-back").addEventListener("click", () => {
    const key = graphed;
    closeGraph();
    $("stats-numbers").querySelector(`[data-stat="${key}"]`)?.focus({ preventScroll: true });
  });

  function showMonth() {
    const today = localDay();
    const year = month.getFullYear(), m = month.getMonth();
    $("cal-title").textContent = month.toLocaleDateString(undefined, { month: "long", year: "numeric" });

    const cells = ["S", "M", "T", "W", "T", "F", "S"].map((d) => {
      const head = el("span", "cal-head", d);
      head.setAttribute("aria-hidden", "true");
      return head;
    });
    const count = new Date(year, m + 1, 0).getDate();
    for (let d = 1; d <= count; d++) {
      const day = localDay(new Date(year, m, d));
      const { played = 0, wins = 0 } = stats.days.get(day) ?? {};
      const cell = el("span", `day${wins ? " shut" : played ? " played" : ""}${day === today ? " today" : ""}`, d);
      if (d === 1) cell.style.gridColumnStart = month.getDay() + 1;
      if (wins > 1) cell.append(el("span", "times", `×${wins}`));
      cell.setAttribute("role", "img");
      cell.setAttribute("aria-label", fmtDay(day, { month: "long", day: "numeric" }) +
        (played ? `: ${plural(played, "game")}${wins ? `, shut the box ${plural(wins, "time")}` : ""}` : ": not played"));
      cells.push(cell);
    }
    $("cal-days").replaceChildren(...cells);

    const first = [...stats.days.keys()].sort()[0] ?? today;
    const key = localDay(month).slice(0, 7);
    $("cal-prev").disabled = key <= first.slice(0, 7);
    $("cal-next").disabled = key >= today.slice(0, 7);
  }

  function showNumbers() {
    const { games, wins, moves, distance, perfectGames, perfectWins, comeback, bestDay, playedStreak, shutStreak } = stats;
    const none = "–";
    const comebackTile = tile("Best comeback", comeback ? fmtChance(comeback.low) : none,
      comeback ? "Lowest chance won" : friend ? "No wins yet" : "Win a game to set one");
    comebackTile.classList.add("comeback");
    if (comeback) {
      // The whole tile plays the game back. An eye over it says so: on hover, or in its corner on touch.
      const button = el("button", "watch");
      button.type = "button";
      button.setAttribute("aria-label",
        `Watch ${friend ? possessive(friend.name) : "your"} best comeback, ${fmtChance(comeback.low)}`);
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.600-6.500 10-6.500S22 12 22 12s-3.600 6.500-10 6.500S2 12 2 12z"/><circle cx="12" cy="12" r="2.800"/></svg>';
      button.addEventListener("click", async () => {
        let { game, lowAt } = comeback;
        if (friend) {
          const from = friend;
          button.disabled = true;
          try { ({ game, lowAt } = await friends.comeback(from)); } catch {
            button.disabled = false;
            if (friend === from) $("friend-detail-problem").textContent = "Couldn’t load this game. Please try again.";
            return;
          }
          if (!dialog.open || friend !== from) return; // the player has moved on
        }
        left = { side, friend, month, scroll: card.scrollTop };
        dialog.close();
        watch(game, lowAt, friend && possessive(friend.name));
      });
      const cell = el("dd", "cover");
      cell.append(button);
      comebackTile.append(cell);
    }
    const streak = (label, { current, best }, color, key) =>
      tile(label, plural(current, "day"), `Best: ${best}`, color, key);
    // The same nine, in the same order, as the leaderboard's. Gold is a perfect game, purple anything to
    // do with shutting the box, and a perfect win, being both, runs from one to the other.
    $("stats-numbers").replaceChildren(
      tile("From optimal", moves ? fmtPoints(distance / moves, 2) : none, "Points lost per move", "red", "distance"),
      tile("Boxes shut", String(wins), `in ${plural(games, "game")}`, "box", "wins"),
      tile("Shut rate", games ? fmtChance(wins / games) : none, `Best play: ${fmtChance(BEST_WIN_RATE)}`, "box", "rate"),
      comebackTile,
      tile("Perfect wins", String(perfectWins), "And a shut box", "both", "perfectWins"),
      tile("Perfect rate", games ? fmtChance(perfectGames / games) : none, `${perfectGames} of ${plural(games, "game")}`, "gold", "perfectRate"),
      streak("Play streak", playedStreak, "", "played"),
      streak("Shut streak", shutStreak, "box", "shut"),
      tile("Most in a day", bestDay ? String(bestDay.wins) : none,
        bestDay ? fmtDay(bestDay.day, { month: "short", day: "numeric", year: "numeric" }) : "Boxes shut", "box", "day"),
    );
    showGraph();
  }

  // ---- Account ---------------------------------------------------------------
  let asking = null; // "signout" or "delete" while waiting for the player to confirm
  let problem = "";

  function showAccount() {
    const { account, available, status } = sync.state;
    const signedOut = status === "signed-out";
    $("account").hidden = !account && !available;
    $("account-guest").hidden = !!account;
    $("account-user").hidden = !account;
    $("account-signin").hidden = !available || (!!account && !signedOut);
    $("account-email").textContent = account?.email ?? "";
    $("account-status").textContent = STATUS[status];
    $("account-problem").textContent = problem;
    $("account-actions").hidden = !account || !!asking;
    $("account-delete").hidden = signedOut; // the server needs to know who is asking
    $("account-confirm").hidden = !asking;
    $("account-question").textContent = asking === "delete"
      ? "Delete your account and its synced games for good? Games on this device stay here."
      : "Sign out? Your games stay in your account and leave this device.";
    $("account-yes").textContent = asking === "delete" ? "Delete account" : "Sign out";
    $("stats-where").textContent = account ? "" : "Stats are saved in this browser only.";
  }

  function ask(what) {
    asking = what;
    problem = "";
    showAccount();
    if (what) $("account-no").focus();
  }
  $("account-signin").addEventListener("click", () => sync.signIn());
  $("account-signout").addEventListener("click", () => ask("signout"));
  $("account-delete").addEventListener("click", () => ask("delete"));
  $("account-no").addEventListener("click", () => ask(null));
  $("account-yes").addEventListener("click", async () => {
    const deleting = asking === "delete";
    $("account-yes").disabled = true;
    try {
      await (deleting ? sync.deleteAccount() : sync.signOut());
    } catch {
      problem = `Couldn’t ${deleting ? "delete your account" : "sign out"}. Check your connection and try again.`;
    }
    $("account-yes").disabled = false;
    asking = null;
    refresh();
  });

  // Everything that depends on the saved games or the account. The month on show stays put.
  function refresh() {
    if (!dialog.open) return;
    own = summarize(loadGames());
    show();
  }

  function show() {
    const social = hasFriends();
    const list = social && side === "friends" && !friend;
    $("stats-title").textContent = friend ? friend.name : "Stats";
    $("stats-back").hidden = !friend;
    $("stats-tabs").hidden = !social || !!friend;
    for (const name of ["you", "friends"]) $(`tab-${name}`).setAttribute("aria-pressed", String(side === name));
    $("friends").hidden = !list;
    $("stats-body").hidden = list;
    $("stats-own").hidden = !!friend;
    $("friend-detail").hidden = !friend;
    if (list) {
      friends.show();
      return tour.refresh();
    }
    stats = friend ? friend.stats : own;
    $("calendar").hidden = !!friend; // which days a friend played is theirs
    $("friend-empty").hidden = !!stats;
    $("friend-empty").textContent = friend ? `${friend.name} hasn’t shared any games yet.` : "";
    $("stats-shown").hidden = !stats;
    if (stats) {
      showMonth();
      showNumbers();
    }
    if (!friend) showAccount();
    tour.refresh();
  }

  // A plain file server has no accounts, so no friends. An invite shows before the server has answered.
  function hasFriends() {
    const { account, available } = sync.state;
    return !!account || available || friends.waiting;
  }

  // ---- Walkthrough -----------------------------------------------------------
  const tour = createStatsTour({
    dialog,
    social: hasFriends,
    named: () => !!sync.state.account?.name && sync.state.status !== "signed-out",
    goTo(name) {
      if (side === name && !friend) return;
      friend = null;
      side = name;
      friends.reset();
      enter({ keepScroll: card.scrollTop });
      if (name === "friends") friends.load();
    },
  });
  dialog.addEventListener("close", () => { if (!dialog.open) tour.end(); });

  // ---- Friends ---------------------------------------------------------------
  const friends = createFriendsView({
    sync,
    ownStats: () => own,
    openFriend(person) {
      if (person) friend = person;
      else side = "you";
      enter();
    },
  });

  const thisMonth = () => new Date(new Date().getFullYear(), new Date().getMonth(), 1);

  // Moves to another part of the screen.
  function enter({ keepScroll = 0 } = {}) {
    month = thisMonth();
    graphed = null;
    $("friend-detail-problem").textContent = "";
    askRemove(false);
    show();
    card.scrollTop = keepScroll;
  }
  const card = dialog.querySelector(".card");

  function askRemove(on) {
    $("friend-remove").hidden = on;
    $("friend-remove-confirm").hidden = !on;
    if (on) {
      $("friend-remove-question").textContent =
        `Remove ${friend.name}? You’ll disappear from each other’s lists, and your invite links will stop working.`;
      $("friend-remove-no").focus();
    }
  }
  $("friend-remove").addEventListener("click", () => askRemove(true));
  $("friend-remove-no").addEventListener("click", () => { askRemove(false); $("friend-remove").focus(); });
  $("friend-remove-yes").addEventListener("click", async () => {
    const leaving = friend;
    $("friend-remove-yes").disabled = true;
    try {
      await friends.remove(leaving);
      if (friend === leaving) { friend = null; enter(); }
    } catch {
      $("friend-detail-problem").textContent = `Couldn’t remove ${leaving.name}. Check your connection and try again.`;
    }
    $("friend-remove-yes").disabled = false;
  });
  $("stats-back").addEventListener("click", () => {
    friend = null;
    enter();
    $("tab-friends").focus();
  });
  for (const name of ["you", "friends"]) {
    $(`tab-${name}`).addEventListener("click", () => {
      if (side === name) return;
      side = name;
      friends.reset();
      enter();
      if (name === "friends") friends.load();
    });
  }

  const turnMonth = (by) => {
    month = new Date(month.getFullYear(), month.getMonth() + by, 1);
    showMonth();
  };
  $("cal-prev").addEventListener("click", () => turnMonth(-1));
  $("cal-next").addEventListener("click", () => turnMonth(1));
  $("stats-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); }); // outside the card

  return {
    /** The account or the saved games have changed. */
    refresh() {
      // An invite waits for the server to say who is signed in, which also decides whether to offer signing in.
      const { status } = sync.state;
      if (dialog.open && side === "friends" && status !== lastStatus && status !== "syncing") friends.load();
      lastStatus = status;
      refresh();
    },
    /** Shows the screen again as it was left to watch a comeback. */
    reopen() {
      if (!left || dialog.open) return;
      ({ side, friend, month } = left);
      tour.end();
      dialog.showModal();
      own = summarize(loadGames());
      show();
      card.scrollTop = left.scroll;
      left = null;
    },
    /** Takes an invite from the page's address. Returns whether there was one. */
    receiveInvite: () => friends.receive(),
    /**
     * `saved` is false when this browser couldn't store the latest game; `message` is about signing in.
     * An unanswered invite opens the Friends side. `walk` starts the walkthrough, which is otherwise
     * only offered, the first time.
     */
    open(saved, message = "", { walk = false } = {}) {
      tour.end();
      asking = null;
      problem = message;
      friend = null;
      friends.reset();
      side = friends.waiting && !message ? "friends" : "you";
      $("stats-unsaved").hidden = saved;
      if (!dialog.open) dialog.showModal();
      own = summarize(loadGames());
      enter();
      if (side === "friends") friends.load();
      // Not over an invite or a sign-in message, which are what the player came for.
      if (walk) tour.start();
      else if (side === "you" && !message) tour.offerOnce();
    },
  };
}
