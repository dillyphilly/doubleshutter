// The whole game with made-up friends, for trying accounts and friends without Google or Cloudflare.
// Nothing is kept: everyone starts over when this stops.
//
// Usage: node dev/demo.mjs [port]     (Node.js 22.13 or later)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { randomBytes } from "node:crypto";
import { extname, normalize } from "node:path";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/worker.js";
import { DoubleShutter, winChanceBefore } from "../docs/game.js?v=8";
import { localDay, pack, summarize } from "../docs/stats.js";
import { d1, migrate } from "./d1.mjs";

const PORT = Number(process.argv[2] ?? 8100); // its own port, so it never touches games saved at another one
const DOCS = new URL("../docs", import.meta.url).pathname;
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".png": "image/png", ".gif": "image/gif", ".webmanifest": "application/manifest+json",
};

const sqlite = new DatabaseSync(":memory:");
sqlite.exec("PRAGMA foreign_keys = ON");
migrate(sqlite);
const env = { DB: d1(sqlite), GOOGLE_CLIENT_ID: "demo", GOOGLE_CLIENT_SECRET: "demo" };

// ---- Signing in without Google ---------------------------------------------
const setCookies = (response) => response.headers.getSetCookie();
let claims; // what the stand-in for Google says next
globalThis.fetch = async () => Response.json({
  id_token: `.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.`,
});

async function signInAs(who, origin) {
  const start = await worker.fetch(new Request(`${origin}/api/auth/google`), env);
  const to = new URL(start.headers.get("Location")).searchParams;
  claims = {
    iss: "https://accounts.google.com", aud: "demo", exp: Date.now() / 1000 + 60, nonce: to.get("nonce"),
    sub: who, email: `${who}@example.com`,
  };
  return worker.fetch(new Request(`${origin}/api/auth/google/callback?code=demo&state=${to.get("state")}`,
    { headers: { Cookie: setCookies(start)[0].split(";")[0] } }), env);
}

const CHOOSER = `<!doctype html><meta name="viewport" content="width=device-width"><title>Demo sign-in</title>
<body style="font:18px/2.4 system-ui;background:#1f2430;color:#e8e6e3;padding:24px"><h1>Demo sign-in</h1>
<p>This stands in for Google. Who are you?</p>
<p><a style="color:#f2c14e" href="/demo/you">You, with friends and games</a><br>
<a style="color:#f2c14e" href="/demo/new">Someone new</a> (use a private window to answer an invite)</p>`;

// ---- Made-up people --------------------------------------------------------
let seed = 12;
const random = () => { // repeatable
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const die = () => 1 + Math.floor(random() * 6);

// `skill` is how often the best move is found rather than any move.
function playGame(skill) {
  const game = new DoubleShutter();
  const turns = [];
  while (!game.isOver) {
    const dice = [die(), die()];
    game.rolls.push(dice);
    game.roll();
    if (game.isOver) { turns.push([...dice, []]); break; }
    const options = game.moveOptions();
    const chance = (tiles) => {
      const board = game.board.map((row) => [...row]);
      for (const t of tiles) game.board[t.row][t.index] = 0;
      const p = winChanceBefore(game);
      game.board = board;
      return p;
    };
    const tiles = random() < skill ? options.map((o) => [chance(o), o]).sort((a, b) => b[0] - a[0])[0][1]
      : options[Math.floor(random() * options.length)];
    turns.push([...dice, tiles.map((t) => t.row * 9 + t.index)]);
    game.shut(tiles);
  }
  return turns;
}

async function addPerson({ who, name, games, skill, idle = 0 }) {
  const origin = "http://demo";
  const cookie = setCookies(await signInAs(who, origin)).find((c) => c.startsWith("ds_session")).split(";")[0];
  const call = async (method, path, body = {}) => {
    const response = await worker.fetch(new Request(`${origin}/api/${path}`, {
      method, headers: { Cookie: cookie, Origin: origin }, body: JSON.stringify(body),
    }), env);
    if (!response.ok) throw new Error(`${method} ${path}: ${await response.text()}`);
    return response.json();
  };
  const all = Array.from({ length: games }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() - idle - Math.floor((games - 1 - i) / 4)); // four games a day, up to `idle` days ago
    return {
      v: 1, id: `demo-${who}-${i}`, started: date.getTime(), ended: date.getTime() + i, day: localDay(date),
      training: false, turns: playGame(skill),
    };
  });
  for (let i = 0; i < all.length; i += 25) await call("POST", "games", { games: all.slice(i, i + 25) });
  await call("PUT", "me", { name });
  await call("PUT", "stats", { stats: pack(summarize(all)) });
  return call;
}

const you = await addPerson({ who: "you", name: "Alex", games: 72, skill: 0.85 });
for (const friend of [
  { who: "maya", name: "Maya", games: 130, skill: 0.95 }, { who: "theo", name: "Theo", games: 60, skill: 0.6, idle: 3 },
  { who: "priya", name: "Priya", games: 88, skill: 0.8 }, { who: "sam", name: "Sam", games: 6, skill: 0.7 },
]) {
  const call = await addPerson(friend);
  const token = randomBytes(32).toString("base64url");
  await you("POST", "invites", { token });
  await call("POST", "invites/accept", { token });
}

// ---- Serving ---------------------------------------------------------------
async function answer(request, url) {
  const [, person] = url.pathname.match(/^\/demo\/(you|new)$/) ?? [];
  if (person) return signInAs(person === "new" ? `new-${Date.now()}` : person, url.origin);
  if (url.pathname === "/api/auth/google") return new Response(CHOOSER, { headers: { "Content-Type": "text/html" } });
  if (url.pathname.startsWith("/api/")) return worker.fetch(request, env);
  const path = normalize(decodeURIComponent(url.pathname)).replace(/\/$/, "/index.html");
  try {
    return new Response(await readFile(DOCS + path), {
      headers: { "Content-Type": TYPES[extname(path)] ?? "application/octet-stream", "Cache-Control": "no-store" },
    });
  } catch { return new Response("Not found", { status: 404 }); }
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const response = await answer(new Request(url, {
      method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined,
    }), url);
    const headers = Object.fromEntries(response.headers);
    if (setCookies(response).length) headers["set-cookie"] = setCookies(response);
    res.writeHead(response.status, headers).end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    console.error(e);
    res.writeHead(500).end();
  }
}).listen(PORT, () => {
  const lan = Object.values(networkInterfaces()).flat().find((n) => n.family === "IPv4" && !n.internal)?.address;
  console.log(`Demo with made-up friends\n  this machine: http://localhost:${PORT}`);
  if (lan) console.log(`  phone (same Wi-Fi): http://${lan}:${PORT}`);
  console.log("Open your stats, then Sign in with Google (a stand-in here).");
});
