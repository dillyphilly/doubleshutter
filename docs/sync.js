// Signing in, and keeping this device's games in step with the player's account. Guests never need it:
// games are always saved here first, and joining an account sends along the ones played before.

import { loadAccount, loadGames, mergeGames, forgetAccount, markSynced, saveAccount } from "./store.js?v=2";

const UPLOAD = 25; // games per request, the most the server takes

class ApiError extends Error {
  constructor(status) { super(`Request failed (${status})`); this.status = status; }
}

async function api(path, options = {}) {
  const response = await fetch(`/api/${path}`, { credentials: "same-origin", ...options });
  // A plain file server, as used in development, answers with a page or an error instead.
  if (!response.ok || !response.headers.get("Content-Type")?.includes("json")) throw new ApiError(response.status);
  return response.json();
}

/** `onChange()` is called whenever the state below or the saved games change. */
export function createSync(onChange) {
  // account: who is signed in, { id, email }. available: whether sign-in is offered.
  // status: "syncing", "synced", "offline" or "signed-out" (the session ended; the games are still here).
  const state = { account: loadAccount(), available: false, status: "syncing" };
  const set = (changes) => { Object.assign(state, changes); onChange(); };
  let running = null;
  let again = false;

  // Who the server says we are. Its cookie can outlive this browser's own storage.
  async function identify() {
    const { user, signIn } = await api("me");
    state.available = signIn;
    if (!user) return set({ status: "signed-out" });
    const account = loadAccount();
    if (account?.id !== user.id) {
      if (account) forgetAccount({ keepGames: false }); // another person's games go; unsent ones stay
      saveAccount({ ...user, after: 0 });
    } else if (account.email !== user.email) saveAccount({ ...account, email: user.email });
    set({ account: loadAccount(), status: "syncing" });
  }

  async function exchange() {
    const { id } = state.account;
    for (;;) {
      const batch = loadGames().filter((g) => g.synced !== id).slice(0, UPLOAD);
      if (!batch.length) break;
      await api("games", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ games: batch.map(({ synced, ...game }) => game) }),
      });
      // Refused games are marked too, as sending them again wouldn't help. They stay on this device.
      if (!markSynced(batch, id)) throw new Error("Storage is full.");
    }
    for (let more = true; more;) {
      const account = loadAccount();
      if (account?.id !== id) return; // signed out meanwhile, perhaps in another tab
      const page = await api(`games?after=${account.after}`);
      if (loadAccount()?.id !== id) return;
      if (!mergeGames(page.games, id)) throw new Error("Storage is full.");
      saveAccount({ ...account, after: page.next });
      more = page.more;
    }
  }

  async function run() {
    try {
      do {
        again = false;
        await identify();
        if (state.status === "signed-out") return;
        await exchange();
      } while (again);
      set({ status: "synced" });
    } catch (e) {
      set({ status: e.status === 401 ? "signed-out" : "offline" });
    }
  }

  /** Syncs now, or once more after the sync already under way. */
  function sync() {
    if (running) again = true;
    else running = run().finally(() => { running = null; });
    return running;
  }

  return {
    state,
    sync,
    /** Something changed here worth sending, if there is an account to send it to. */
    changed() { if (state.account && state.status !== "signed-out") sync(); },
    signIn() { location.href = "/api/auth/google"; },
    /** Leaves nothing of the account on this device. Throws, changing nothing, if it can't finish. */
    async signOut() {
      if (state.status !== "signed-out") {
        await sync();
        if (state.status === "offline") throw new Error("Couldn't sync.");
        await api("auth/signout", { method: "POST" });
      }
      forgetAccount({ keepGames: false });
      set({ account: null, status: "signed-out" });
    },
    /** Deletes the account and its games from the server. The ones on this device stay. */
    async deleteAccount() {
      await running;
      await api("me", { method: "DELETE" });
      forgetAccount({ keepGames: true });
      set({ account: null, status: "signed-out" });
    },
  };
}
