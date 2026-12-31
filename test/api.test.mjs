// The API against a real SQLite database, with a stand-in for Google. Run with: node --test
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/worker.js";
import { d1, migrate } from "../dev/d1.mjs";

const ORIGIN = "https://doubleshutter.io";
let env, sqlite, google;

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  migrate(sqlite);
  env = { DB: d1(sqlite), GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret" };
  google = { claims: {}, status: 200, sent: null };
  globalThis.fetch = async (to, { body }) => {
    assert.equal(to, "https://oauth2.googleapis.com/token");
    google.sent = body;
    const payload = Buffer.from(JSON.stringify(google.claims)).toString("base64url");
    return Response.json({ id_token: `head.${payload}.signature` }, { status: google.status });
  };
});

const call = (path, { method = "GET", cookie, body, origin = ORIGIN } = {}) =>
  worker.fetch(new Request(ORIGIN + path, {
    method, body: body && JSON.stringify(body),
    headers: { ...(cookie && { Cookie: cookie }), ...(method !== "GET" && origin && { Origin: origin }) },
  }), env);

const cookieFrom = (response, name) =>
  response.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))?.split(";")[0];

// Goes to Google and comes back, with chances to tamper on the way.
async function signIn({ sub = "g1", email = "a@example.com", claims = {}, state, oauth } = {}) {
  const start = await call("/api/auth/google");
  const to = new URL(start.headers.get("Location"));
  google.claims = {
    iss: "https://accounts.google.com", aud: "client", exp: Date.now() / 1000 + 60, sub, email,
    nonce: to.searchParams.get("nonce"), ...claims,
  };
  const back = await call(`/api/auth/google/callback?code=c&state=${state ?? to.searchParams.get("state")}`,
    { cookie: oauth ?? cookieFrom(start, "ds_oauth") });
  return { to, back, result: new URL(back.headers.get("Location")).searchParams.get("signin"), cookie: cookieFrom(back, "ds_session") };
}

const game = (id, extra = {}) => ({
  v: 1, id: `game-000-${id}`, started: 1, ended: 2, day: "2027-01-01", training: false, turns: [[3, 4, [6]]], ...extra,
});
const send = (cookie, games) => call("/api/games", { method: "POST", cookie, body: { games } });
const list = async (cookie, after = 0) => (await call(`/api/games?after=${after}`, { cookie })).json();

test("signing in, and coming back later as the same person", async () => {
  const { to, back, result, cookie } = await signIn();
  assert.equal(result, "ok");
  assert.equal(to.searchParams.get("redirect_uri"), `${ORIGIN}/api/auth/google/callback`);
  assert.ok(google.sent.get("code_verifier"));
  assert.match(back.headers.getSetCookie().find((c) => c.startsWith("ds_session")), /HttpOnly; SameSite=Lax; Secure/);
  const { user } = await (await call("/api/me", { cookie })).json();
  assert.equal(user.email, "a@example.com");

  const again = await signIn({ email: "new@example.com" });
  const later = await (await call("/api/me", { cookie: again.cookie })).json();
  assert.deepEqual(later.user, { id: user.id, email: "new@example.com", name: null });
});

test("the session token itself isn't stored", async () => {
  const { cookie } = await signIn();
  const { token_hash: stored } = sqlite.prepare("SELECT * FROM sessions").get();
  assert.ok(!cookie.includes(stored));
});

test("sign-ins that don't check out are refused", async () => {
  for (const bad of [
    { state: "forged" }, { oauth: "ds_oauth=" }, { claims: { aud: "another app" } }, { claims: { nonce: "old" } },
    { claims: { iss: "https://evil.example" } }, { claims: { exp: 1 } },
  ]) {
    const { result, cookie } = await signIn(bad);
    assert.equal(result, "failed", JSON.stringify(bad));
    assert.equal(cookie, undefined);
  }
  google.status = 400;
  assert.equal((await signIn()).result, "failed");
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM users").get().n, 0);
});

test("guests, expired sessions and missing setup", async () => {
  assert.deepEqual(await (await call("/api/me")).json(), { user: null, signIn: true });
  assert.equal((await call("/api/games")).status, 401);
  const { cookie } = await signIn();
  sqlite.exec("UPDATE sessions SET expires = 1");
  assert.equal((await (await call("/api/me", { cookie })).json()).user, null);
  assert.equal((await send(cookie, [game("a1")])).status, 401);
  delete env.GOOGLE_CLIENT_SECRET;
  assert.equal((await (await call("/api/me")).json()).signIn, false);
  assert.equal((await call("/api/auth/google")).status, 503);
});

test("an ageing session is renewed", async () => {
  const { cookie } = await signIn();
  assert.equal(cookieFrom(await call("/api/me", { cookie }), "ds_session"), undefined);
  sqlite.prepare("UPDATE sessions SET expires = ?").run(Date.now() + 86400000);
  assert.equal(cookieFrom(await call("/api/me", { cookie }), "ds_session"), cookie);
  assert.ok(sqlite.prepare("SELECT expires FROM sessions").get().expires > Date.now() + 300 * 86400000);
});

test("other sites can't make changes", async () => {
  const { cookie } = await signIn();
  for (const origin of ["https://evil.example", null]) {
    assert.equal((await call("/api/me", { method: "DELETE", cookie, origin })).status, 403);
  }
});

test("games sync, once each, and only to their owner", async () => {
  const a = await signIn(), b = await signIn({ sub: "g2" });
  await send(a.cookie, [game("a1"), game("a2")]);
  await send(a.cookie, [game("a1", { day: "2020-01-01" })]); // a counted game is final
  const first = await list(a.cookie);
  assert.deepEqual(first.games, [game("a1"), game("a2")]);
  assert.deepEqual((await list(b.cookie)).games, []);
  await send(b.cookie, [game("a1")]); // the same id under another person is separate
  await send(a.cookie, [game("a3")]);
  assert.deepEqual((await list(a.cookie, first.next)).games, [game("a3")]);
});

test("a training game's latest ending replaces it, and is sent again", async () => {
  const { cookie } = await signIn();
  await send(cookie, [game("t1", { training: true })]);
  const { next } = await list(cookie);
  const later = game("t1", { training: true, ended: 9 });
  await send(cookie, [later]);
  assert.deepEqual((await list(cookie, next)).games, [later]);
  assert.equal((await list(cookie)).games.length, 1);
});

test("invalid games are refused without losing the rest", async () => {
  const { cookie } = await signIn();
  const bad = [
    game("b1", { turns: [[3, 4, [0]]] }), game("b2", { turns: [] }), game("b3", { day: "2027-02-30" }),
    game("b4", { v: 2 }), game("b5", { started: "x" }), game("b6", { turns: [[3, 4, [6.5]]] }),
  ];
  const response = await (await send(cookie, [...bad, null, game("ok1", { junk: "x".repeat(100) })])).json();
  assert.deepEqual(response.refused, [...bad.map((g) => g.id), null]);
  assert.deepEqual((await list(cookie)).games, [game("ok1")]);
  assert.equal((await send(cookie, Array(26).fill(game("c1")))).status, 400);
  assert.equal((await send(cookie, [game("d1", { junk: "x".repeat(200_000) })])).status, 413);
  assert.equal((await call("/api/games", { method: "POST", cookie, body: "nope" })).status, 400);
});

test("signing out ends only that session; deleting the account removes everything", async () => {
  const one = await signIn(), two = await signIn(), other = await signIn({ sub: "g2" });
  await send(two.cookie, [game("a1")]);
  await send(other.cookie, [game("b1")]);
  await call("/api/auth/signout", { method: "POST", cookie: one.cookie });
  assert.equal((await call("/api/games", { cookie: one.cookie })).status, 401);
  assert.equal((await list(two.cookie)).games.length, 1);
  assert.equal((await call("/api/me", { method: "DELETE", cookie: two.cookie })).status, 200);
  assert.equal((await call("/api/games", { cookie: two.cookie })).status, 401);
  for (const table of ["users", "sessions", "games"]) {
    assert.equal(sqlite.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n, 1, table);
  }
  assert.equal((await list(other.cookie)).games.length, 1);
});

// ---- Friends ---------------------------------------------------------------
const put = (path, cookie, body) => call(path, { method: "PUT", cookie, body });
const post = (path, cookie, body = {}) => call(path, { method: "POST", cookie, body });
const friendsOf = async (cookie) => (await (await call("/api/friends", { cookie })).json()).friends;
let invites = 0;
async function invite(cookie) {
  const token = String(++invites).padStart(43, "t");
  assert.equal((await post("/api/invites", cookie, { token })).status, 200);
  return token;
}

async function person(name) {
  const { cookie } = await signIn({ sub: name, email: `${name}@example.com` });
  assert.equal((await put("/api/me", cookie, { name })).status, 200);
  const { user } = await (await call("/api/me", { cookie })).json();
  return { cookie, id: user.id };
}
async function pair() {
  const ana = await person("Ana"), ben = await person("Ben");
  assert.equal((await post("/api/invites/accept", ben.cookie, { token: await invite(ana.cookie) })).status, 200);
  return { ana, ben };
}
const packed = (extra = {}) => ({
  v: 1, games: 3, wins: 1, moves: 9, distance: 0.2, perfectGames: 1, perfectWins: 0,
  days: { "2027-01-01": [2, 1] }, comeback: { id: "game-000-a1", low: 0.01, lowAt: 3 }, ...extra,
});

test("an invite makes both people friends, showing names and stats but no email", async () => {
  const { ana, ben } = await pair();
  assert.equal((await put("/api/stats", ana.cookie, { stats: packed({ junk: 1 }) })).status, 200);
  assert.deepEqual(await friendsOf(ben.cookie), [{ id: ana.id, name: "Ana", stats: packed() }]);
  assert.deepEqual(await friendsOf(ana.cookie), [{ id: ben.id, name: "Ben", stats: null }]);
  assert.deepEqual(await friendsOf((await person("Cal")).cookie), []);
});

test("looking at an invite", async () => {
  const ana = await person("Ana"), ben = await person("Ben");
  const token = await invite(ana.cookie);
  const look = async (cookie) => (await post("/api/invites/look", cookie, { token })).json();
  assert.deepEqual(await look(), { name: "Ana", own: false, friends: false });
  assert.deepEqual(await look(ana.cookie), { name: "Ana", own: true, friends: false });
  assert.equal((await post("/api/invites/accept", ana.cookie, { token })).status, 400);
  await post("/api/invites/accept", ben.cookie, { token });
  assert.equal((await post("/api/invites/accept", ben.cookie, { token })).status, 200); // twice does no harm
  assert.deepEqual(await look(ben.cookie), { name: "Ana", own: false, friends: true });
  assert.ok(!JSON.stringify(sqlite.prepare("SELECT * FROM invites").all()).includes(token));
  sqlite.exec("UPDATE invites SET expires = 1");
  for (const t of [token, "nope", null]) {
    assert.equal((await post("/api/invites/look", ben.cookie, { token: t })).status, 404);
    assert.equal((await post("/api/invites/accept", ben.cookie, { token: t })).status, 404);
  }
});

test("only the newest twenty invites work", async () => {
  const { cookie } = await person("Ana");
  const tokens = [];
  for (let i = 0; i < 21; i++) tokens.push(await invite(cookie));
  const status = async (token) => (await post("/api/invites/look", cookie, { token })).status;
  assert.deepEqual([await status(tokens[0]), await status(tokens[1]), await status(tokens[20])], [404, 200, 200]);
});

test("an invite token has to be long and plain", async () => {
  const { cookie } = await person("Ana");
  for (const token of [undefined, "short", "a".repeat(44), `${"a".repeat(42)}!`, 5]) {
    assert.equal((await post("/api/invites", cookie, { token })).status, 400, String(token));
  }
});

test("removing a friend works both ways and cancels the remover's invites", async () => {
  const { ana, ben } = await pair();
  const token = await invite(ana.cookie);
  assert.equal((await call(`/api/friends/${ben.id}`, { method: "DELETE", cookie: ana.cookie })).status, 200);
  assert.deepEqual([await friendsOf(ana.cookie), await friendsOf(ben.cookie)], [[], []]);
  assert.equal((await post("/api/invites/accept", ben.cookie, { token })).status, 404);
});

test("friends can watch the best comeback, and no other game", async () => {
  const { ana, ben } = await pair();
  const cal = await person("Cal");
  await send(ana.cookie, [game("a1"), game("a2")]);
  const watch = (who) => call(`/api/friends/${ana.id}/comeback`, { cookie: who.cookie });
  assert.equal((await watch(ben)).status, 404); // no stats yet
  await put("/api/stats", ana.cookie, { stats: packed() });
  assert.deepEqual(await (await watch(ben)).json(), { game: game("a1"), lowAt: 3 });
  assert.equal((await watch(cal)).status, 404);
  assert.equal((await call(`/api/friends/${ana.id}/comeback`)).status, 401);
});

test("friends need a name, and an account", async () => {
  const { cookie } = await signIn();
  assert.equal((await post("/api/invites", cookie)).status, 409);
  assert.equal((await post("/api/invites/accept", cookie, { token: "x" })).status, 409);
  for (const name of ["", "  ", "\u200b\u202e", "\u200d", "x".repeat(21), 5, null]) {
    assert.equal((await put("/api/me", cookie, { name })).status, 400, JSON.stringify(name));
  }
  const named = async (name) => (await (await put("/api/me", cookie, { name })).json()).name;
  assert.equal(await named("  Zoë \n\u202e B "), "Zoë B");
  assert.equal(await named("👩‍🚀"), "👩‍🚀");
  for (const path of ["/api/friends", "/api/invites", "/api/invites/accept", "/api/stats"]) {
    const method = path === "/api/friends" ? "GET" : path === "/api/stats" ? "PUT" : "POST";
    assert.equal((await call(path, { method })).status, 401, path);
  }
});

test("stats that can't be right are refused", async () => {
  const { cookie } = await person("Ana");
  for (const bad of [
    null, { v: 2 }, { wins: 4 }, { wins: 2 }, { distance: 10 }, { distance: "0" }, { games: 1.5 }, { perfectWins: 2 },
    { days: { "2027-02-30": [2, 1] } }, { days: { "2027-01-01": [1, 2] } }, { days: { "2027-01-01": [9, 1] } },
    { comeback: null }, { comeback: { id: "x", low: 2, lowAt: 1 } }, { days: null },
  ]) {
    assert.equal((await put("/api/stats", cookie, { stats: bad && packed(bad) })).status, 400, JSON.stringify(bad));
  }
});

test("deleting an account takes it off friends' lists", async () => {
  const { ana, ben } = await pair();
  await invite(ana.cookie);
  assert.equal((await call("/api/me", { method: "DELETE", cookie: ana.cookie })).status, 200);
  assert.deepEqual(await friendsOf(ben.cookie), []);
  for (const table of ["friends", "invites"]) assert.equal(sqlite.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n, 0);
});
