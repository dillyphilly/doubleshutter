// Signing in, and keeping this device's games in step with the player's account. Guests never need it:
// games are always saved here first, and joining an account sends along the ones played before. An
// account also has the stats that friends see, worked out here once its games are all in.

import { pack, summarize } from "./stats.js?v=3";
import { loadAccount, loadGames, mergeGames, forgetAccount, markSynced, saveAccount } from "./store.js?v=3";

const PUBLISHED = 1; // raise this to send everyone's stats again, such as after adding a new one
const UPLOAD = 25; // games per request, the most the server takes

export class ApiError extends Error {
  constructor(status) { super(`Request failed (${status})`); this.status = status; }
}

/** Calls the API, sending `body` as JSON. */
export async function api(path, { method = "GET", body, keepalive = false } = {}) {
  const response = await fetch(`/api/${path}`, {
    method, keepalive, credentials: "same-origin",
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  // A plain file server, as used in development, answers with a page or an error instead.
  if (!response.ok || !response.headers.get("Content-Type")?.includes("json")) throw new ApiError(response.status);
  return response.json();
}

/** `onChange()` is called whenever the state below or the saved games change. */
export function createSync(onChange) {
  // account: who is signed in, { id, email, name }. available: whether sign-in is offered.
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
    } else if (account.email !== user.email || account.name !== user.name) saveAccount({ ...account, ...user });
    set({ account: loadAccount(), status: "syncing" });
  }

  async function exchange() {
    const { id } = state.account;
    for (;;) {
      const batch = loadGames().filter((g) => g.synced !== id).slice(0, UPLOAD);
      if (!batch.length) break;
      await api("games", { method: "POST", body: { games: batch.map(({ synced, ...game }) => game) } });
      if (loadAccount()?.id !== id) return;
      statsChanged();
      // Refused games are marked too, as sending them again wouldn't help. They stay on this device.
      if (!markSynced(batch, id)) throw new Error("Storage is full.");
    }
    for (let more = true; more;) {
      const account = loadAccount();
      if (account?.id !== id) return; // signed out meanwhile, perhaps in another tab
      const page = await api(`games?after=${account.after}`);
      if (loadAccount()?.id !== id) return;
      if (page.games.length) statsChanged();
      if (!mergeGames(page.games, id)) throw new Error("Storage is full.");
      saveAccount({ ...loadAccount(), after: page.next });
      more = page.more;
    }
    await publish(id);
  }

  // Remembered in storage, so stats that didn't get sent before the page closed are sent next time.
  const statsChanged = () => saveAccount({ ...loadAccount(), published: 0 });

  async function publish(id) {
    if (loadAccount()?.published === PUBLISHED) return;
    try {
      await api("stats", { method: "PUT", body: { stats: pack(summarize(loadGames().filter((g) => g.synced === id))) } });
    } catch (e) {
      if (e.status === 401) throw e;
      console.warn("Couldn't share stats with friends:", e); // the games are safe; tried again next time
      return;
    }
    if (loadAccount()?.id === id) saveAccount({ ...loadAccount(), published: PUBLISHED });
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
    /** Sets the name friends see. */
    async setName(name) {
      const saved = await api("me", { method: "PUT", body: { name } });
      saveAccount({ ...loadAccount(), ...saved });
      set({ account: loadAccount() });
    },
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
