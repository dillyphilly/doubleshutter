// The API against a real SQLite database, with a stand-in for Google. Run with: node --test
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/worker.js";

const ORIGIN = "https://doubleshutter.io";
let env, sqlite, google;

// The parts of D1's interface that the Worker uses.
function d1(db) {
  const prepare = (sql) => {
    let args = [];
    const statement = {
      bind(...values) { args = values; return statement; },
      async first() { return db.prepare(sql).get(...args) ?? null; },
      async all() { return { results: db.prepare(sql).all(...args) }; },
      async run() { return db.prepare(sql).run(...args); },
    };
    return statement;
  };
  return {
    prepare,
    async batch(statements) {
      db.exec("BEGIN");
      try { for (const s of statements) await s.run(); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  };
}

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  sqlite.exec(readFileSync(new URL("../migrations/0001_accounts_and_games.sql", import.meta.url), "utf8"));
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
  assert.deepEqual(later.user, { id: user.id, email: "new@example.com" });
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
