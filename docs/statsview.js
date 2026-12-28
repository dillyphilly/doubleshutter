// The stats screen: streaks, a calendar of the days played, and lifetime numbers.

import { summarize, localDay } from "./stats.js?v=1";
import { loadGames } from "./store.js?v=1";

const $ = (id) => document.getElementById(id);
const BEST_WIN_RATE = 0.0649; // win chance from the start with best play

/** A distance as points of win chance. A real but tiny loss never reads as zero. */
export function fmtPoints(distance, digits = 1) {
  const text = (distance * 100).toFixed(digits);
  return distance > 0 && Number(text) === 0 ? `<${(10 ** -digits).toFixed(digits)}` : text;
}

const dateOf = (day) => new Date(`${day}T12:00:00`);
const fmtDay = (day, options) => dateOf(day).toLocaleDateString(undefined, options);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function el(tag, className, text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/** `watch(game, lowAt)` plays back a saved game, opening on that event. */
export function createStatsView({ watch }) {
  const dialog = $("stats");
  let stats = null;
  let month = null; // the first of the month on show

  function tile(label, value, note, gold = false) {
    const box = el("div", `stat${gold ? " gold" : ""}`);
    box.append(el("dt", "", label), el("dd", "value", value), el("dd", "note", note));
    return box;
  }

  function showStreaks() {
    const box = (label, { current, best }, gold) =>
      tile(label, plural(current, "day"), `Best: ${best}`, gold);
    $("stats-streaks").replaceChildren(
      box("Play streak", stats.playedStreak, false),
      box("Shut streak", stats.shutStreak, true),
    );
  }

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
    const { games, wins, moves, distance, perfectGames, perfectWins, comeback, bestDay } = stats;
    const none = "–";
    const comebackTile = tile("Best comeback", comeback ? `${(comeback.low * 100).toFixed(1)}%` : none,
      comeback ? "Lowest win chance in a win" : "Win a game to set one");
    if (comeback) {
      const button = el("button", "watch", "Watch");
      button.type = "button";
      button.addEventListener("click", () => {
        dialog.close();
        watch(comeback.game, comeback.lowAt);
      });
      const cell = el("dd", "");
      cell.append(button);
      comebackTile.append(cell);
    }
    $("stats-numbers").replaceChildren(
      tile("Boxes shut", String(wins), `in ${plural(games, "game")}`),
      tile("Shut rate", wins ? `1 in ${Math.round(games / wins)}` : none, `Best play: 1 in ${Math.round(1 / BEST_WIN_RATE)}`),
      tile("Perfect wins", String(perfectWins), "Perfect game and a shut box", true),
      tile("Perfect games", String(perfectGames), "Every move was optimal"),
      tile("From optimal", moves ? fmtPoints(distance / moves, 2) : none, "Win chance points lost per move"),
      tile("Most in a day", bestDay ? String(bestDay.wins) : none,
        bestDay ? fmtDay(bestDay.day, { month: "short", day: "numeric", year: "numeric" }) : "Boxes shut"),
      comebackTile,
    );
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
    /** `saved` is false when this browser couldn't store the latest game. */
    open(saved) {
      const now = new Date();
      stats = summarize(loadGames());
      month = new Date(now.getFullYear(), now.getMonth(), 1);
      showStreaks();
      showMonth();
      showNumbers();
      $("stats-unsaved").hidden = saved;
      dialog.showModal();
      dialog.querySelector(".card").scrollTop = 0;
    },
  };
}
