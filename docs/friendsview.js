// The Friends side of the stats screen: accepting invites, choosing a name, the leaderboard, and
// inviting friends.

import { unpack } from "./stats.js?v=5";
import { BOARDS, MIN_GAMES, rank } from "./leaderboard.js?v=5";
import { api } from "./sync.js?v=5";

const $ = (id) => document.getElementById(id);
const INVITE = "ds-invite"; // the invite being answered, kept while signing in with Google
// A phone shares through its own sheet, straight to a contact. A computer copies the invite to paste.
const touch = window.matchMedia("(pointer: coarse)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const OFFLINE = "Couldn’t reach the server. Check your connection and try again.";

/** `sync` is from sync.js. `ownStats()` gives the player's own stats. */
export function createFriendsView({ sync, ownStats }) {
  let friends = null; // null until they first load
  let loadedFor = null; // the account they belong to
  let failed = false; // the last load didn't work
  let board = BOARDS[0];
  let naming = false; // changing a name that is already set
  let managing = false; // the names to remove are on show
  let leaving = null; // the friend being removed, while the player confirms
  let link = null; // an invite link to copy by hand, when nothing else worked
  let copied = false; // the last press of Invite copied it
  let problem = "";
  let received = null; // the token of an invite to answer, in case storage is unavailable
  let invite = null; // that invite once looked up: { token, name, own, friends }
  let answer = ""; // what came of the invite

  const member = () => (sync.state.account && sync.state.status !== "signed-out" ? sync.state.account : null);

  // ---- Leaderboard -----------------------------------------------------------
  const chips = BOARDS.map((b) => {
    const chip = document.createElement("button");
    chip.type = "button";
    // In the colour of its number on the You side, as is everyone's number for it.
    const label = document.createElement("span");
    label.dataset.board = b.key;
    label.textContent = b.label;
    chip.append(label);
    chip.addEventListener("click", () => { board = b; showBoard(); });
    return chip;
  });
  $("boards").append(...chips);
  // Every note sits unseen under the one on show, so the space is that of the longest and the card holds still.
  const noteText = (b, waiting) => b.note + (waiting && b.average ? ` Ranked from ${MIN_GAMES} games.` : "");
  const notes = BOARDS.map(() => {
    const span = document.createElement("span");
    span.setAttribute("aria-hidden", "true");
    return span;
  });
  $("board-note").append(...notes);
  const rows = new Map(); // person id -> its <li>, kept so that it can move to its new place

  function rowFor(person) {
    let row = rows.get(person.id);
    if (!row) {
      row = document.createElement("li");
      for (const part of ["place", "who", "score"]) {
        const span = document.createElement("span");
        span.className = part;
        row.append(span);
      }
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
    const waiting = people.some((p) => p.stats?.games > 0 && p.stats.games < MIN_GAMES);
    notes.forEach((span, i) => { span.textContent = noteText(BOARDS[i], waiting); });
    $("board-note-text").textContent = noteText(board, waiting);

    const list = $("ranking");
    const before = new Map([...list.children].map((row) => [row, row.offsetTop]));
    const next = ranking.map(({ person, place, text }) => {
      const row = rowFor(person);
      row.className = person.you ? "you" : "";
      const [placeEl, who, score] = row.children;
      placeEl.textContent = place ?? "–";
      who.textContent = person.you ? `${person.name} (you)` : person.name;
      score.textContent = text;
      score.dataset.board = board.key;
      score.classList.toggle("unranked", place === null);
      return row;
    });
    list.replaceChildren(...next);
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

  // ---- Removing --------------------------------------------------------------
  function showRemoval() {
    const any = !!friends?.length;
    if (!friends?.some((f) => f.id === leaving?.id)) leaving = null;
    if (!any) managing = false;
    $("friend-manage").hidden = !any;
    $("friend-manage").textContent = managing ? "Done" : "Remove a friend";
    $("friend-manage").setAttribute("aria-expanded", String(managing));
    $("friend-list").hidden = !managing || !!leaving;
    $("friend-remove-confirm").hidden = !leaving;
    if (leaving) {
      $("friend-remove-question").textContent =
        `Remove ${leaving.name}? You’ll disappear from each other’s lists, and your invite links will stop working.`;
    }
    if ($("friend-list").hidden) return;
    $("friend-list").replaceChildren(...friends.map((friend) => {
      const row = document.createElement("li");
      const who = document.createElement("span");
      who.textContent = friend.name;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "quiet";
      button.textContent = "Remove";
      button.setAttribute("aria-label", `Remove ${friend.name}`);
      button.addEventListener("click", () => {
        leaving = friend;
        problem = "";
        show();
        $("friend-remove-no").focus();
      });
      row.append(who, button);
      return row;
    }));
  }

  async function removeLeaving() {
    const gone = leaving;
    if (!gone) return;
    try {
      await api(`friends/${gone.id}`, { method: "DELETE" });
      friends = friends?.filter((f) => f.id !== gone.id) ?? null;
      link = null; // removing a friend cancels the links
      copied = false;
      answer = "";
      leaving = null;
    } catch {
      problem = `Couldn’t remove ${gone.name}. Check your connection and try again.`;
    }
    show();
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

  // Nothing here waits before sharing or copying: both only work straight from the press.
  function sendInvite() {
    if (!navigator.onLine) { problem = OFFLINE; return show(); }
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace("=", "");
    const url = `${new URL("invite/", location.href).href.split(/[?#]/)[0]}#invite=${token}`; // its own preview
    const text = "Play Double Shutter with me!";
    // keepalive: the save finishes even if the player leaves for their messages at once.
    api("invites", { method: "POST", body: { token }, keepalive: true }).catch(() => {
      problem = "That invite didn’t save, so its link won’t work. Check your connection and invite again.";
      link = null;
      copied = false;
      show();
    });
    link = null;
    copied = false;
    const byHand = () => { link = url; show(); $("invite-link").select(); };
    const copy = () => {
      if (!navigator.clipboard) return byHand(); // plain http, as in the demo on a phone
      navigator.clipboard.writeText(`${text}\n${url}`).then(() => { copied = true; show(); }, byHand);
    };
    if (touch.matches && navigator.share) {
      navigator.share({ text, url }).catch((e) => { if (e.name !== "AbortError") copy(); }); // closed sheet: fine
    } else copy();
    show();
  }

  // ---- Showing ---------------------------------------------------------------
  function show() {
    const account = member();
    if (account?.id !== loadedFor) { // someone else's friends must not linger
      loadedFor = account?.id ?? null;
      friends = null;
      link = null;
      copied = false;
      naming = false;
      managing = false;
      leaving = null;
      rows.clear();
      $("ranking").replaceChildren();
    }
    const named = !!account?.name;
    const ready = named && !naming;

    $("friend-answer").textContent = answer;
    $("friend-problem").textContent = problem || (failed && ready ? "Couldn’t load your friends. They’ll be back when you’re online." : "");
    $("friend-invite").hidden = !invite;
    if (invite) {
      $("friend-invite-text").textContent = `${invite.name} invited you to be friends. You’ll see each other on a leaderboard.`;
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
    $("invite-make").textContent = copied ? "Invite copied ✓" : "Invite a friend";
    $("invite-note").textContent = copied ? "Paste it into a message. The link works for 7 days."
      : link ? "Copy this link and send it. It works for 7 days."
        : "Anyone with your link can be your friend for 7 days.";
    $("invite-link").hidden = !link;
    $("invite-link").value = link ?? "";
    showRemoval();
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
  onPress("invite-make", sendInvite);
  onPress("friend-rename", () => editName(true));
  onPress("friend-manage", () => { managing = !managing; leaving = null; show(); });
  onPress("friend-remove-no", () => { leaving = null; show(); $("friend-manage").focus(); });
  onPress("friend-remove-yes", removeLeaving);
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
    reset() { problem = ""; answer = ""; naming = false; managing = false; leaving = null; link = null; copied = false; },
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
  };
}
