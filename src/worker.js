// The API: Google sign-in, syncing saved games, and friends (friends.js). Everything outside /api/ is a static file.
//
// Needs the D1 binding DB, and the secrets GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. Without the
// secrets the game still works, and offers no sign-in.

import { cleanGame } from "./games.js";
import {
  acceptInvite, createInvite, friendComeback, listFriends, lookAtInvite, removeFriend, setName, setStats,
} from "./friends.js";
import { HEADERS, HttpError, json, randomToken, readJson, sha256 } from "./http.js";

const SESSION_COOKIE = "ds_session";
const SESSION_DAYS = 365;
const OAUTH_COOKIE = "ds_oauth";
const OAUTH_MINUTES = 10;
const DAY_MS = 86400000;
const UPLOAD_MAX = 25; // games per request; docs/sync.js sends this many at a time
const UPLOAD_BYTES = 100_000;
const PAGE = 500;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      return await route(request, env, url);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "Something went wrong." }, 500);
    }
  },
};

async function route(request, env, url) {
  const { method } = request;
  // Browsers send Origin with every request that changes something: refuse other sites' pages.
  if (method !== "GET" && request.headers.get("Origin") !== url.origin) throw new HttpError(403, "Wrong origin.");
  switch (`${method} ${url.pathname}`) {
    case "GET /api/me": return me(request, env, url);
    case "DELETE /api/me": return deleteAccount(request, env, url);
    case "GET /api/auth/google": return startGoogle(env, url);
    case "GET /api/auth/google/callback": return finishGoogle(request, env, url);
    case "POST /api/auth/signout": return signOut(request, env, url);
    case "GET /api/games": return listGames(request, env, url);
    case "POST /api/games": return addGames(request, env);
    case "PUT /api/me": return setName(request, env, await requireUser(request, env));
    case "PUT /api/stats": return setStats(request, env, await requireUser(request, env));
    case "GET /api/friends": return listFriends(env, await requireUser(request, env));
    case "POST /api/invites": return createInvite(request, env, await requireUser(request, env));
    case "POST /api/invites/look": return lookAtInvite(request, env, await currentUser(request, env));
    case "POST /api/invites/accept": return acceptInvite(request, env, await requireUser(request, env));
  }
  const [, friendId, comeback] = url.pathname.match(/^\/api\/friends\/([\w-]+)(\/comeback)?$/) ?? [];
  if (friendId && method === "GET" && comeback) return friendComeback(env, await requireUser(request, env), friendId);
  if (friendId && method === "DELETE" && !comeback) return removeFriend(env, await requireUser(request, env), friendId);
  throw new HttpError(404, "Not found.");
}

// ---- Helpers ---------------------------------------------------------------
const redirect = (to, cookies) => {
  const response = new Response(null, { status: 302, headers: { ...HEADERS, Location: String(to) } });
  for (const c of cookies) response.headers.append("Set-Cookie", c);
  return response;
};

function cookie(url, name, value, { path = "/", seconds }) {
  const secure = url.protocol === "https:" ? "; Secure" : ""; // plain http only when run locally
  return `${name}=${value}; Path=${path}; Max-Age=${seconds}; HttpOnly; SameSite=Lax${secure}`;
}

function readCookie(request, name) {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return null;
}

// ---- Sessions --------------------------------------------------------------
const sessionCookie = (url, token) =>
  cookie(url, SESSION_COOKIE, token, { seconds: token ? SESSION_DAYS * 86400 : 0 });

/** The signed-in user, or null: { id, email, name, token, hash, expires }. */
async function currentUser(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const hash = await sha256(token);
  const row = await env.DB.prepare(
    "SELECT u.id, u.email, u.name, s.expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ?",
  ).bind(hash, Date.now()).first();
  return row && { ...row, token, hash };
}

async function requireUser(request, env) {
  const user = await currentUser(request, env);
  if (!user) throw new HttpError(401, "Not signed in.");
  return user;
}

async function me(request, env, url) {
  const user = await currentUser(request, env);
  const cookies = [];
  // Renewed about monthly, so only a year away signs someone out.
  if (user && user.expires < Date.now() + (SESSION_DAYS - 30) * DAY_MS) {
    await env.DB.prepare("UPDATE sessions SET expires = ? WHERE token_hash = ?")
      .bind(Date.now() + SESSION_DAYS * DAY_MS, user.hash).run();
    cookies.push(sessionCookie(url, user.token));
  }
  return json({
    user: user && { id: user.id, email: user.email, name: user.name },
    signIn: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  }, 200, cookies);
}

async function signOut(request, env, url) {
  const token = readCookie(request, SESSION_COOKIE);
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  return json({ ok: true }, 200, [sessionCookie(url, "")]);
}

async function deleteAccount(request, env, url) {
  const { id } = await requireUser(request, env);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM friends WHERE user_id = ? OR friend_id = ?").bind(id, id),
    env.DB.prepare("DELETE FROM invites WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM games WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id),
  ]);
  return json({ ok: true }, 200, [sessionCookie(url, "")]);
}

// ---- Google sign-in --------------------------------------------------------
const callbackUrl = (url) => `${url.origin}/api/auth/google/callback`;

async function startGoogle(env, url) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) throw new HttpError(503, "Sign-in isn't set up.");
  const state = randomToken(), nonce = randomToken(), verifier = randomToken();
  const to = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  to.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: callbackUrl(url), response_type: "code",
    scope: "openid email", state, nonce, prompt: "select_account",
    code_challenge: await sha256(verifier), code_challenge_method: "S256",
  });
  return redirect(to, [cookie(url, OAUTH_COOKIE, [state, nonce, verifier].join("."),
    { path: "/api/auth", seconds: OAUTH_MINUTES * 60 })]);
}

async function finishGoogle(request, env, url) {
  const done = (result, cookies = []) => redirect(`${url.origin}/?signin=${result}`,
    [cookie(url, OAUTH_COOKIE, "", { path: "/api/auth", seconds: 0 }), ...cookies]);

  // The state ties this visit to the one that left for Google from the same browser.
  const [state, nonce, verifier] = (readCookie(request, OAUTH_COOKIE) ?? "").split(".");
  if (!verifier || url.searchParams.get("state") !== state) return done("failed");
  if (url.searchParams.get("error") === "access_denied") return done("cancelled");
  const code = url.searchParams.get("code");
  if (!code) return done("failed");

  const person = await googleIdentity(env, url, { code, nonce, verifier });
  if (!person) return done("failed");

  const now = Date.now();
  const token = randomToken();
  // Returns the existing person's id when they have signed in before.
  const { id } = await env.DB.prepare(
    "INSERT INTO users (id, google_sub, email, created) VALUES (?, ?, ?, ?) " +
    "ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email RETURNING id",
  ).bind(crypto.randomUUID(), person.sub, person.email, now).first();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires < ?").bind(now),
    env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)")
      .bind(await sha256(token), id, now + SESSION_DAYS * DAY_MS),
  ]);
  return done("ok", [sessionCookie(url, token)]);
}

/** Trades the code for who signed in: { sub, email }, or null if anything doesn't check out. */
async function googleIdentity(env, url, { code, nonce, verifier }) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, code, code_verifier: verifier,
      grant_type: "authorization_code", redirect_uri: callbackUrl(url),
    }),
  });
  if (!response.ok) {
    console.error("Google refused the code:", response.status, await response.text());
    return null;
  }
  // The token comes straight from Google over HTTPS, so its signature needs no checking.
  try {
    const { id_token: idToken } = await response.json();
    const payload = idToken.split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload), (c) => c.charCodeAt(0))));
    const valid = ["https://accounts.google.com", "accounts.google.com"].includes(claims.iss) &&
      claims.aud === env.GOOGLE_CLIENT_ID && claims.exp * 1000 > Date.now() && claims.nonce === nonce &&
      claims.sub && claims.email;
    return valid ? { sub: claims.sub, email: claims.email } : null;
  } catch { return null; }
}

// ---- Games -----------------------------------------------------------------
/** Games saved since `after`, oldest first. `next` is where to continue from. */
async function listGames(request, env, url) {
  const { id } = await requireUser(request, env);
  const after = Math.max(0, Math.trunc(Number(url.searchParams.get("after"))) || 0);
  const { results } = await env.DB.prepare(
    "SELECT seq, data FROM games WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?",
  ).bind(id, after, PAGE).all();
  return json({
    games: results.map((r) => JSON.parse(r.data)),
    next: results.at(-1)?.seq ?? after,
    more: results.length === PAGE,
  });
}

/** Saves games. Ones that break the rules are refused by id, without failing the rest. */
async function addGames(request, env) {
  const { id } = await requireUser(request, env);
  const { games } = await readJson(request, UPLOAD_BYTES);
  if (!Array.isArray(games) || games.length > UPLOAD_MAX) throw new HttpError(400, "Expected a list of games.");

  const refused = [];
  const statements = games.flatMap((sent) => {
    const game = cleanGame(sent);
    if (!game) { refused.push(sent?.id ?? null); return []; }
    // A counted game is final. A training game can be undone, so its latest ending replaces it.
    return [
      env.DB.prepare("DELETE FROM games WHERE user_id = ? AND game_id = ? AND training = 1").bind(id, game.id),
      env.DB.prepare("INSERT INTO games (user_id, game_id, training, data) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
        .bind(id, game.id, game.training ? 1 : 0, JSON.stringify(game)),
    ];
  });
  if (statements.length) await env.DB.batch(statements);
  return json({ refused });
}
