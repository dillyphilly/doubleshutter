// The player's games, saved in this browser. Storage can be full or unavailable, so saving says
// whether it worked.

const GAMES = "ds-games"; // finished and abandoned games, oldest first
const CURRENT = "ds-current"; // the game being played, so closing the page doesn't lose it

/** Keys that hold the player's history rather than settings. */
export const HISTORY_KEYS = [GAMES, CURRENT];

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

/** A unique game id. crypto.randomUUID is missing when testing on a phone over plain http. */
export const newId = () => crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
