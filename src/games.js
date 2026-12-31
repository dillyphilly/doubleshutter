// Checks games sent by players before they are stored.

import { playTurns } from "../docs/stats.js";

const isTime = (n) => Number.isSafeInteger(n) && n > 0;
export const isDay = (day) => typeof day === "string" && /^\d{4}-\d\d-\d\d$/.test(day) &&
  new Date(`${day}T00:00:00Z`).toJSON()?.slice(0, 10) === day;

/** A copy with only the fields we keep, or null if it isn't a game that follows the rules. */
export function cleanGame(sent) {
  try {
    const { id, started, ended, day, training, turns } = sent;
    if (sent.v !== 1 || typeof id !== "string" || !/^[\w-]{8,64}$/.test(id)) return null;
    if (!isTime(started) || !isTime(ended) || !isDay(day) || typeof training !== "boolean") return null;
    if (!Array.isArray(turns) || !turns.length) return null;
    playTurns(turns);
    return { v: 1, id, started, ended, day, training, turns: turns.map(([a, b, tiles]) => [a, b, [...tiles]]) };
  } catch { return null; }
}
