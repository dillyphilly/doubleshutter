// The Friends side of the stats screen: accepting invites, choosing a name, the leaderboard, and
// inviting friends.

import { unpack } from "./stats.js?v=3";
import { BOARDS, MIN_GAMES, rank } from "./leaderboard.js?v=1";
import { api } from "./sync.js?v=2";

const $ = (id) => document.getElementById(id);
const INVITE = "ds-invite"; // the invite being answered, kept while signing in with Google
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const OFFLINE = "Couldn’t reach the server. Check your connection and try again.";

/**
 * `sync` is from sync.js. `ownStats()` gives the player's own stats, and `openFriend(friend)` shows
 * someone else's: { id, name, stats }.
 */
export function createFriendsView({ sync, ownStats, openFriend }) {
  let friends = null; // null until they first load
  let loadedFor = null; // the account they belong to
  let failed = false; // the last load didn't work
  let board = BOARDS[0];
  let naming = false; // changing a name that is already set
  let link = null; // the invite link made on this visit
  let problem = "";
  let received = null; // the token of an invite to answer, in case storage is unavailable
  let invite = null; // that invite once looked up: { token, name, own, friends }
  let answer = ""; // what came of the invite

  const member = () => (sync.state.account && sync.state.status !== "signed-out" ? sync.state.account : null);

  // ---- Leaderboard -----------------------------------------------------------
  const chips = BOARDS.map((b) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.textContent = b.label;
    chip.addEventListener("click", () => { board = b; showBoard(); });
    return chip;
  });
  $("boards").append(...chips);
  const rows = new Map(); // person id -> its <li>, kept so that it can move to its new place

  function rowFor(person) {
    let row = rows.get(person.id);
    if (!row) {
      row = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      for (const part of ["place", "who", "score"]) {
        const span = document.createElement("span");
        span.className = part;
        button.append(span);
      }
      row.append(button);
      rows.set(person.id, row);
    }
    return row;
  }

  function showBoard() {
    const account = member();
    if (!account) return;
    const you = { id: account.id, name: account.name, stats: ownStats(), you: true };
    const people = [you, ...(friends ?? [])];
    chips.forEach((chip, i) => chip.setAttribute("aria-pressed", String(BOARDS[i] === board)));
    const ranking = rank(people, board);
    const waiting = board.average && ranking.some((r) => r.person.stats?.games < MIN_GAMES);
    $("board-note").textContent = board.note + (waiting ? ` Ranked from ${MIN_GAMES} games.` : "");

    const list = $("ranking");
    const before = new Map([...list.children].map((row) => [row, row.offsetTop]));
    const next = ranking.map(({ person, place, text }) => {
      const row = rowFor(person);
      row.className = person.you ? "you" : "";
      const button = row.firstChild;
      const [placeEl, who, score] = button.children;
      placeEl.textContent = place ?? "–";
      who.textContent = person.you ? `${person.name} (you)` : person.name;
      score.textContent = text;
      score.classList.toggle("unranked", place === null);
      button.setAttribute("aria-label",
        `${place ? `Number ${place}: ` : ""}${who.textContent}, ${text}. See ${person.you ? "your" : "their"} stats`);
      button.onclick = () => openFriend(person.you ? null : person);
      return row;
    });
    const focused = document.activeElement;
    list.replaceChildren(...next);
    if (list.contains(focused)) focused.focus(); // moving a row drops its focus
    for (const id of rows.keys()) if (!people.some((p) => p.id === id)) rows.delete(id);
    if (reducedMotion.matches) return;
    // Everyone glides from their old place to the new one, and newcomers fade in.
    for (const row of next) {
      if (!before.has(row)) row.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: "ease-out" });
      else if (before.get(row) !== row.offsetTop) {
        row.animate([{ transform: `translateY(${before.get(row) - row.offsetTop}px)` }, { transform: "none" }],
          { duration: 300, easing: "ease-in-out" });
      }
    }
  }

  // ---- Loading ---------------------------------------------------------------
  async function load() {
    const account = member();
    if (!account) return;
    try {
      const { friends: list } = await api("friends");
      if (member()?.id !== account.id) return;
      friends = list.map((f) => ({ ...f, stats: f.stats && unpack(f.stats) }));
      failed = false;
    } catch { failed = true; }
    show();
  }

  // ---- Invites ---------------------------------------------------------------
  const storedInvite = () => { try { return localStorage.getItem(INVITE); } catch { return received; } };
  function forgetInvite() {
    invite = received = null;
    try { localStorage.removeItem(INVITE); } catch { /* storage unavailable */ }
  }

  async function lookAtInvite() {
    const token = storedInvite();
    if (!token) return;
    try {
      invite = { token, ...await api("invites/look", { method: "POST", body: { token } }) };
    } catch (e) {
      if (e.status === 404) {
        forgetInvite();
        answer = "This invite link has expired or was cancelled. Ask your friend for a new one.";
      } else problem = OFFLINE;
    }
    if (invite && (invite.own || invite.friends)) {
      answer = invite.own ? "This is your own invite link. Send it to a friend." : `You and ${invite.name} are already friends.`;
      forgetInvite();
    }
    show();
  }

  async function acceptInvite() {
    try {
      const { name } = await api("invites/accept", { method: "POST", body: { token: invite.token } });
      answer = `You and ${name} are friends now.`;
      forgetInvite();
      await load();
    } catch (e) {
      if (e.status === 404) return lookAtInvite();
      problem = e.status === 409 ? "One of you has reached the limit of 100 friends." : OFFLINE;
    }
    show();
  }

  async function makeLink() {
    try {
      const { token } = await api("invites", { method: "POST" });
      link = `${location.origin}${location.pathname}#invite=${token}`;
    } catch { problem = OFFLINE; }
    show();
    if (link) $("invite-link").select();
  }

  async function shareLink() {
    if (navigator.share) {
      try {
        await navigator.share({ text: "Play Double Shutter with me", url: link });
        return;
      } catch (e) {
        if (e.name === "AbortError") return; // the player closed the share sheet
      }
    }
    try {
      await navigator.clipboard.writeText(link);
      $("invite-share").textContent = "Copied ✓";
    } catch {
      $("invite-link").select(); // ready to copy by hand
    }
  }

  // ---- Showing ---------------------------------------------------------------
  function show() {
    const account = member();
    if (account?.id !== loadedFor) { // someone else's friends must not linger
      loadedFor = account?.id ?? null;
      friends = null;
      link = null;
      naming = false;
      rows.clear();
      $("ranking").replaceChildren();
    }
    const named = !!account?.name;
    const ready = named && !naming;

    $("friend-answer").textContent = answer;
    $("friend-problem").textContent = problem || (failed && ready ? "Couldn’t load your friends. They’ll be back when you’re online." : "");
    $("friend-invite").hidden = !invite;
    if (invite) {
      $("friend-invite-text").textContent = `${invite.name} invited you to be friends. You’ll see each other’s stats, calendar and best comeback.`;
      $("friend-invite-next").textContent = !account ? "Sign in below to accept." : named ? "" : "Choose a name below to accept.";
      $("friend-accept").hidden = !named;
    }
    $("friends-guest").hidden = !!account;
    $("friends-guest-text").hidden = !!invite; // the invite says why to sign in
    $("friend-name").hidden = !account || ready;
    $("friend-name-cancel").hidden = !named;
    $("leaderboard").hidden = !ready || !friends?.length;
    $("friends-none").hidden = !ready || !friends || !!friends.length;
    $("friends-tools").hidden = !ready;
    $("friends-you").textContent = account?.name ?? "";
    $("invite-make").hidden = !!link;
    $("invite-made").hidden = !link;
    $("invite-link").value = link ?? "";
    $("invite-share").textContent = navigator.share ? "Share" : "Copy";
    if (!$("leaderboard").hidden) showBoard();
  }

  function editName(on) {
    naming = on;
    problem = "";
    $("friend-name-input").value = member()?.name ?? "";
    show();
    (on ? $("friend-name-input") : $("friend-rename")).focus();
  }

  // A button that waits for the server can't be pressed twice.
  function onPress(id, action, event = "click") {
    let busy = false;
    $(id).addEventListener(event, async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      problem = "";
      try { await action(); } finally { busy = false; }
    });
  }
  const signIn = $("account-signin").cloneNode(true);
  signIn.id = "friends-signin";
  signIn.hidden = false;
  signIn.addEventListener("click", () => sync.signIn());
  $("friends-guest").append(signIn);
  onPress("friend-accept", acceptInvite);
  onPress("friend-decline", () => { forgetInvite(); show(); });
  onPress("invite-make", makeLink);
  onPress("invite-share", shareLink);
  onPress("friend-rename", () => editName(true));
  onPress("friend-name-cancel", () => editName(false));
  onPress("friend-name", async () => {
    try {
      await sync.setName($("friend-name-input").value);
      naming = false;
    } catch (e) {
      problem = e.status === 400 ? "Choose a name with 1 to 20 characters." : OFFLINE;
    }
    show();
  }, "submit");

  return {
    show,
    /** Something may have changed on the server. */
    load() { load(); if (storedInvite()) lookAtInvite(); },
    /** Forgets messages from an earlier visit to the screen. */
    reset() { problem = ""; answer = ""; naming = false; },
    /** Takes the invite out of the page's address. Returns whether one is waiting for an answer. */
    receive() {
      const token = location.hash.match(/^#invite=([\w-]{43})$/)?.[1];
      if (token) {
        window.history.replaceState(null, "", location.pathname + location.search);
        received = token;
        invite = null;
        try { localStorage.setItem(INVITE, token); } catch { /* storage unavailable */ }
      }
      return !!token;
    },
    get waiting() { return !!storedInvite(); },
    async remove(friend) {
      await api(`friends/${friend.id}`, { method: "DELETE" });
      friends = friends?.filter((f) => f.id !== friend.id) ?? null;
      link = null; // removing a friend cancels the links
      answer = "";
    },
    comeback: (friend) => api(`friends/${friend.id}/comeback`),
  };
}
