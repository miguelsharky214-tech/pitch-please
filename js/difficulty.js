// Difficulty progression based on obstacles passed.
import { CONFIG } from './config.js';

export function levelIndex(score) {
  const L = CONFIG.levels;
  let i = 0;
  while (i + 1 < L.length && score >= L[i + 1].from) i++;
  return i;
}

/** Full parameter set for the gate generated at `score`. */
export function paramsFor(score) {
  const L = CONFIG.levels;
  const i = levelIndex(score);
  const lv = L[i];
  const p = { ...lv, index: i, level: i + 1 };
  if (lv.endless) {
    const k = Math.min(1, (score - lv.from) / CONFIG.endless.rampScore);
    p.gap = lv.gap + (CONFIG.endless.gapMin - lv.gap) * k;
    p.speed = lv.speed + (CONFIG.endless.speedMax - lv.speed) * k;
  } else if (i + 1 < L.length) {
    // gentle ramp toward the next level so steps are not abrupt
    const nx = L[i + 1];
    const k = (score - lv.from) / (nx.from - lv.from);
    p.gap = lv.gap + (nx.gap - lv.gap) * k * 0.5;
    p.speed = lv.speed + (nx.speed - lv.speed) * k * 0.5;
  }
  return p;
}

export function levelName(score) { return CONFIG.levels[levelIndex(score)].name; }
