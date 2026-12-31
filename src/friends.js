// Friends: display names, invite links, and the stats friends can see. Every route needs a signed-in
// user, except looking at an invite, which shows only who sent it.

import { HttpError, json, readJson, sha256 } from "./http.js";
import { isDay } from "./games.js";

const DAY_MS = 86400000;
const INVITE_DAYS = 7;
const INVITES_MAX = 20; // working links per person, one per press of Invite; more drop the oldest
const FRIENDS_MAX = 100;
const NAME_MAX = 20;
const STATS_BYTES = 200_000; // decades of days played

/** A display name as we store it, or null if it can't be one. */
export function cleanName(sent) {
  if (typeof sent !== "string") return null;
  // Control, invisible and text-direction characters could make a name pass for something else.
  const name = sent.normalize("NFC").replace(/\s+/gu, " ").replace(/(?!\u200d)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").replace(/ +/g, " ").trim();
  return /[\p{L}\p{N}\p{S}\p{P}]/u.test(name) && [...name].length <= NAME_MAX ? name : null;
}

const isCount = (n) => Number.isSafeInteger(n) && n >= 0;

/** A copy of packed stats with only the fields we keep, or null if the numbers can't be right. */
export function cleanStats(sent) {
  try {
    const { games, wins, moves, distance, perfectGames, perfectWins, days, comeback } = sent;
    if (sent.v !== 1 || ![games, wins, moves, perfectGames, perfectWins].every(isCount)) return null;
    if (wins > games || perfectGames > games || perfectWins > Math.min(wins, perfectGames)) return null;
    if (!Number.isFinite(distance) || distance < 0 || distance > moves) return null;
    const kept = {};
    let played = 0, shut = 0;
    for (const [day, [p, w]] of Object.entries(days)) {
      if (!isDay(day) || !isCount(p) || !isCount(w) || p < 1 || w > p) return null;
      kept[day] = [p, w];
      played += p;
      shut += w;
    }
    if (played > games || shut !== wins || !comeback !== !wins) return null;
    if (comeback) {
      const { id, low, lowAt } = comeback;
      if (typeof id !== "string" || !Number.isFinite(low) || low < 0 || low > 1 || !isCount(lowAt)) return null;
    }
    return {
      v: 1, games, wins, moves, distance, perfectGames, perfectWins, days: kept,
      comeback: comeback ? { id: comeback.id, low: comeback.low, lowAt: comeback.lowAt } : null,
    };
  } catch { return null; }
}

export async function setName(request, env, user) {
  const name = cleanName((await readJson(request, 1000)).name);
  if (!name) throw new HttpError(400, `Names have 1 to ${NAME_MAX} characters.`);
  await env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(name, user.id).run();
  return json({ name });
}

export async function setStats(request, env, user) {
  const stats = cleanStats((await readJson(request, STATS_BYTES)).stats);
  if (!stats) throw new HttpError(400, "Those stats don't add up.");
  await env.DB.prepare("UPDATE users SET stats = ? WHERE id = ?").bind(JSON.stringify(stats), user.id).run();
  return json({ ok: true });
}

export async function listFriends(env, user) {
  const { results } = await env.DB.prepare(
    "SELECT u.id, u.name, u.stats FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ? ORDER BY f.created",
  ).bind(user.id).all();
  return json({ friends: results.map((r) => ({ id: r.id, name: r.name, stats: JSON.parse(r.stats ?? "null") })) });
}

/** The one game of a friend's that can be watched: their best comeback. */
export async function friendComeback(env, user, friendId) {
  const row = await env.DB.prepare(
    "SELECT g.data, u.stats FROM friends f JOIN users u ON u.id = f.friend_id " +
    "JOIN games g ON g.user_id = u.id AND g.game_id = json_extract(u.stats, '$.comeback.id') AND g.training = 0 " +
    "WHERE f.user_id = ? AND f.friend_id = ?",
  ).bind(user.id, friendId).first();
  if (!row) throw new HttpError(404, "Not found.");
  return json({ game: JSON.parse(row.data), lowAt: JSON.parse(row.stats).comeback.lowAt });
}

/** Ends a friendship for both. The remover's links stop working too, or one could bring the friend back. */
export async function removeFriend(env, user, friendId) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM friends WHERE user_id = ? AND friend_id = ?").bind(user.id, friendId),
    env.DB.prepare("DELETE FROM friends WHERE user_id = ? AND friend_id = ?").bind(friendId, user.id),
    env.DB.prepare("DELETE FROM invites WHERE user_id = ?").bind(user.id),
  ]);
  return json({ ok: true });
}

// ---- Invites ---------------------------------------------------------------
/**
 * Saves an invite. The browser makes its token, so the link can go into the share sheet the moment Invite
 * is pressed: iPhones only open it straight from a press, not after waiting for the server.
 */
export async function createInvite(request, env, user) {
  if (!user.name) throw new HttpError(409, "Choose a name first.");
  const { token } = await readJson(request, 1000);
  if (typeof token !== "string" || !/^[\w-]{43}$/.test(token)) throw new HttpError(400, "Not an invite.");
  const now = Date.now();
  const expires = now + INVITE_DAYS * DAY_MS;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM invites WHERE expires <= ?").bind(now),
    env.DB.prepare("INSERT INTO invites (token_hash, user_id, expires) VALUES (?, ?, ?)")
      .bind(await sha256(token), user.id, expires),
    env.DB.prepare(
      "DELETE FROM invites WHERE user_id = ? AND token_hash NOT IN " +
      "(SELECT token_hash FROM invites WHERE user_id = ? ORDER BY expires DESC, rowid DESC LIMIT ?)",
    ).bind(user.id, user.id, INVITES_MAX),
  ]);
  return json({ expires });
}

async function findInvite(request, env) {
  const { token } = await readJson(request, 1000);
  const from = typeof token === "string" && await env.DB.prepare(
    "SELECT u.id, u.name FROM invites i JOIN users u ON u.id = i.user_id WHERE i.token_hash = ? AND i.expires > ?",
  ).bind(await sha256(token), Date.now()).first();
  if (!from) throw new HttpError(404, "This invite has expired.");
  return from;
}

const areFriends = async (env, a, b) =>
  !!(await env.DB.prepare("SELECT 1 yes FROM friends WHERE user_id = ? AND friend_id = ?").bind(a, b).first());

/** Who an invite is from. `user` is null for a guest. */
export async function lookAtInvite(request, env, user) {
  const from = await findInvite(request, env);
  return json({
    name: from.name, own: from.id === user?.id, friends: !!user && await areFriends(env, user.id, from.id),
  });
}

export async function acceptInvite(request, env, user) {
  if (!user.name) throw new HttpError(409, "Choose a name first.");
  const from = await findInvite(request, env);
  if (from.id === user.id) throw new HttpError(400, "This is your own invite.");
  if (!await areFriends(env, user.id, from.id)) {
    const { n } = await env.DB.prepare(
      "SELECT MAX((SELECT COUNT(*) FROM friends WHERE user_id = ?), (SELECT COUNT(*) FROM friends WHERE user_id = ?)) n",
    ).bind(user.id, from.id).first();
    if (n >= FRIENDS_MAX) throw new HttpError(409, `One of you already has ${FRIENDS_MAX} friends.`);
    const add = "INSERT INTO friends (user_id, friend_id, created) VALUES (?, ?, ?) ON CONFLICT DO NOTHING";
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare(add).bind(user.id, from.id, now),
      env.DB.prepare(add).bind(from.id, user.id, now),
    ]);
  }
  return json({ name: from.name });
}
