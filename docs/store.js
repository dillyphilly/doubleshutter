// The player's games, saved in this browser. Storage can be full or unavailable, so saving says
// whether it worked.

const GAMES = "ds-games"; // finished and abandoned games, oldest first
const CURRENT = "ds-current"; // the game being played, so closing the page doesn't lose it

const ACCOUNT = "ds-account"; // who is signed in: { id, email, name, after, published }.
// `after` is how far we've synced, and `published` whether friends have the latest stats (sync.js).

/** Keys that hold the player's history and account rather than settings. */
export const HISTORY_KEYS = [GAMES, CURRENT, ACCOUNT];

function read(key) {
  let raw = null;
  try {
    raw = localStorage.getItem(key);
    return JSON.parse(raw);
  } catch {
    // Unreadable data is set aside, not overwritten by the next save.
    try { if (raw) localStorage.setItem(`${key}-damaged`, raw); } catch { /* storage unavailable */ }
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch { return false; }
}

export function loadGames() {
  const games = read(GAMES);
  return Array.isArray(games) ? games : [];
}

/** Adds a game. A counted game is final; a training game can be undone, so its latest ending stands. */
export function saveGame(game) {
  const games = loadGames();
  const at = games.findIndex((g) => g.id === game.id);
  if (at < 0) games.push(game);
  else if (games[at].training) games[at] = game;
  return write(GAMES, games);
}

export const loadCurrent = () => read(CURRENT);
export const saveCurrent = (game) => write(CURRENT, game);
export function clearCurrent() {
  try { localStorage.removeItem(CURRENT); } catch { /* storage unavailable */ }
}

// ---- Account ---------------------------------------------------------------
// A game that is in the player's account carries `synced`, that account's id.

export const loadAccount = () => read(ACCOUNT);
export const saveAccount = (account) => write(ACCOUNT, account);

/** Marks these games as sent, unless one has changed since it was read. */
export function markSynced(sent, account) {
  const ended = new Map(sent.map((g) => [g.id, g.ended]));
  return write(GAMES, loadGames().map((g) => (ended.get(g.id) === g.ended ? { ...g, synced: account } : g)));
}

/** Adds games from the account. */
export function mergeGames(incoming, account) {
  if (!incoming.length) return true;
  const games = new Map(loadGames().map((g) => [g.id, g]));
  for (const game of incoming) {
    const own = games.get(game.id);
    if (!own || own.synced) games.set(game.id, { ...game, synced: account }); // unsent changes here win
  }
  return write(GAMES, [...games.values()].sort((a, b) => a.ended - b.ended));
}

/** Signs this device out. Without `keepGames`, the games that are safe in the account are removed. */
export function forgetAccount({ keepGames }) {
  const games = loadGames();
  write(GAMES, keepGames ? games.map(({ synced, ...game }) => game) : games.filter((g) => !g.synced));
  try { localStorage.removeItem(ACCOUNT); } catch { /* storage unavailable */ }
}

/** A unique game id. crypto.randomUUID is missing when testing on a phone over plain http. */
export const newId = () => crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
