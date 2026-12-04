// Ranks / achievements.
import { ACHIEVEMENTS, GAME_OVER_MESSAGES } from './config.js';
import { Store } from './storage.js';

/** Title earned for a score (highest threshold reached). */
export function rankFor(score) {
  let t = 'FRESHLY HATCHED';
  for (const a of ACHIEVEMENTS) if (score >= a.at) t = a.title;
  return t;
}

/** Returns a newly unlocked achievement title at exactly this score, if any. */
export function checkUnlock(score) {
  const a = ACHIEVEMENTS.find((x) => x.at === score);
  if (!a) return null;
  const got = Store.data.achievements;
  const fresh = !got.includes(a.title);
  if (fresh) { got.push(a.title); Store.save(); }
  return { title: a.title, fresh };
}

/** Random game-over line for a score, never the same twice in a row. */
export function gameOverMessage(score) {
  const group = GAME_OVER_MESSAGES.find((g) => score <= g.max) || GAME_OVER_MESSAGES.at(-1);
  const opts = group.lines.filter((l) => l !== Store.data.lastMessage);
  const msg = opts[Math.floor(Math.random() * opts.length)] || group.lines[0];
  Store.data.lastMessage = msg;
  return msg;
}
