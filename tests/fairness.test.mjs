// Obstacle fairness: reachability of every generated sequence + a
// latency-limited "human-like" bot flying thousands of gates.
// Run:  node tests/fairness.test.mjs
import { CONFIG } from '../js/config.js';
import { ObstacleField, transitionOK, gateGeometry, clearance } from '../js/obstacles.js';
import { FlightBody, CMD } from '../js/physics.js';
import { paramsFor } from '../js/difficulty.js';
import { RNG } from '../js/rng.js';
import { AutoCalibrator, ManualCalibrator } from '../js/calibration.js';
import { hzToSemi } from '../js/voiceTracker.js';
import { report, check } from './harness.mjs';

const LAYOUTS = {
  '390x844': { vw: 390, vh: 844 },
  '360x800': { vw: 360, vh: 800 },
  '1366x768': { vw: 1366, vh: 768 },
};
function layout({ vw, vh }) {
  const playW = Math.min(vw, Math.max(vh * CONFIG.layout.maxPlayAspect, 340));
  const floorY = Math.round(vh * (1 - CONFIG.layout.groundFrac));
  const L = { vw, vh, playW, floorY, Hp: floorY, chickenX: (vw - playW) / 2 + playW * CONFIG.chicken.xFrac, chickenW: playW * CONFIG.chicken.widthU };
  L.r = L.chickenW * CONFIG.chicken.hitRadiusOfWidth;
  return L;
}

// ---------------------------------------------------------- 1. static reachability
{
  let pairs = 0, bad = 0, minBand = 1, firstMaxDy = 0;
  const types = {};
  for (let seed = 1; seed <= 400; seed++) {
    const f = new ObstacleField(new RNG(seed));
    f.start(0.42, paramsFor(0).speed);
    for (let i = 0; i < 260; i++) f.spawn();
    const gs = f.gates;
    for (let i = 1; i < gs.length; i++) {
      pairs++;
      if (!transitionOK(gs[i - 1], gs[i])) bad++;
      minBand = Math.min(minBand, gs[i].band[1] - gs[i].band[0]);
      types[gs[i].type] = (types[gs[i].type] || 0) + 1;
      if (i <= 5) firstMaxDy = Math.max(firstMaxDy, Math.abs(gs[i].center - gs[i - 1].center));
    }
  }
  check('every consecutive gate pair passes the reachability check', bad === 0, `${bad} impossible of ${pairs} pairs (400 seeds × 260 gates)`);
  check('always-open band never below minimum', minBand >= CONFIG.world.minSafeBand - 1e-9, `smallest band ${minBand.toFixed(3)} v`);
  check('first gates are gentle for new players', firstMaxDy <= 0.121, `max Δ over first 5 gates ${firstMaxDy.toFixed(3)} v`);
  check('all obstacle types appear', ['static', 'moving', 'swing', 'windmill', 'scarecrow'].every((t) => types[t] > 0), JSON.stringify(types));
}

// ---------------------------------------------------------- 2. bot flight
// The bot sees the world 0.30 s late (reaction + mic latency) and only uses
// the same discrete commands as a player: FALL / LOW / HOVER / FLY(strength).
function runBot(seed, L, maxGates = 220, { latency = 0.3 } = {}) {
  const rng = new RNG(seed);
  const field = new ObstacleField(rng);
  const body = new FlightBody();
  let speed = paramsFor(0).speed, score = 0, t = 0;
  body.reset(CONFIG.chicken.startV);
  field.start(body.y, speed);
  const dt = CONFIG.physics.simDt;
  const hist = [];
  const delaySteps = Math.round(latency / dt);
  while (t < 2000) {
    t += dt;
    speed += (paramsFor(score).speed - speed) * Math.min(1, dt * 0.5);
    field.advance(speed * dt);
    field.fill((L.vw - L.chickenX) / L.playW + 0.6);
    // decide using delayed observation
    hist.push({ y: body.y, vy: body.vy });
    const obs = hist.length > delaySteps ? hist[hist.length - 1 - delaySteps] : hist[0];
    if (hist.length > delaySteps + 2) hist.shift();
    const rU = L.r / L.playW;
    const next = field.gates.find((g) => g.x + g.w / 2 > -rU);
    let target = 0.45;
    if (next) {
      const c = (next.band[0] + next.band[1]) / 2;
      // look ahead: aim for the band of the next gate once the current one is behind
      target = c;
    }
    const err = obs.y + obs.vy * latency - target; // predicted offset now (+ = too low)
    // velocity controller (stable with latency), expressed only through player commands
    const want = Math.max(-0.5, Math.min(0.35, -err * 2.2));
    let cmd = CMD.HOVER, s = 0;
    if (want < -0.06) { cmd = CMD.FLY; s = Math.max(0, Math.min(1, (-want / CONFIG.physics.maxAscent - CONFIG.physics.minAscentFrac) / (1 - CONFIG.physics.minAscentFrac))); }
    else if (want > 0.2) cmd = CMD.FALL;
    else if (want > 0.06) cmd = CMD.LOW;
    body.step(cmd, s, dt, (L.r / L.Hp) * 0.8);
    const cy = body.y * L.Hp;
    if (cy + L.r >= L.floorY && (field.gates[0] && field.gates[0].x <= 0.55)) return { score, death: 'ground', t };
    for (const g of field.gates) {
      if (g.x > 1.2) break;
      if (!g.scored && g.x + g.w / 2 < -rU) { g.scored = true; score++; if (score >= maxGates) return { score, death: null }; }
      if (Math.abs(g.x) < g.w / 2 + rU + 0.45) {
        const geo = gateGeometry(g, t, L);
        if (clearance(geo, L.chickenX, cy, L.r) < 0) return { score, death: g.type, gate: g.index, t };
      }
    }
  }
  return { score, death: 'timeout' };
}

for (const [name, dims] of Object.entries(LAYOUTS)) {
  const L = layout(dims);
  const res = [];
  for (let seed = 1; seed <= 120; seed++) res.push(runBot(seed, L));
  const done = res.filter((r) => !r.death).length;
  const deaths = {};
  for (const r of res) if (r.death) deaths[r.death] = (deaths[r.death] || 0) + 1;
  const earliest = Math.min(...res.map((r) => (r.death ? r.score : 999)));
  check(`[${name}] latency-limited bot clears 220 gates in ≥ 90% of runs`, done / res.length >= 0.9, `${done}/${res.length} complete; deaths ${JSON.stringify(deaths)}; earliest death at ${earliest}`);
  check(`[${name}] no death in the first 10 gates`, earliest >= 10, `earliest ${earliest}`);
}

// ---------------------------------------------------------- 3. difficulty curve
{
  const p0 = paramsFor(0), p50 = paramsFor(50), p200 = paramsFor(200), p400 = paramsFor(400);
  check('gap shrinks with progress', p0.gap > p50.gap && p50.gap > p200.gap, `${p0.gap.toFixed(3)} → ${p50.gap.toFixed(3)} → ${p200.gap.toFixed(3)}`);
  check('speed rises with progress and caps', p0.speed < p50.speed && p200.speed <= CONFIG.endless.speedMax && p400.speed <= CONFIG.endless.speedMax + 1e-9, `${p0.speed} → ${p50.speed.toFixed(3)} → ${p400.speed.toFixed(3)}`);
  check('level gaps match spec (42/36/32/29/27/25%)', [0, 6, 16, 31, 51, 76].map((s) => paramsFor(s).gap).join() === '0.42,0.36,0.32,0.29,0.27,0.25');
}

// ---------------------------------------------------------- 4. calibration
{
  const ac = new AutoCalibrator(); let hz = 0;
  for (let i = 0; i < 60 && !hz; i++) hz = ac.push({ voiced: true, semiAbs: hzToSemi(150) + (Math.random() - 0.5) * 0.6 }, 1 / 60);
  check('auto calibration finds a steady hum', Math.abs(1200 * Math.log2(hz / 150)) < 40, `${hz.toFixed(1)} Hz`);
  const ac2 = new AutoCalibrator(); let h2 = 0;
  for (let i = 0; i < 90; i++) h2 = h2 || ac2.push({ voiced: true, semiAbs: hzToSemi(150) + (i % 2 ? 4 : -4) }, 1 / 60);
  check('auto calibration ignores unsteady sliding pitch', !h2);
  const mc = new ManualCalibrator(); let res = null, t = 0;
  while (!res && t < 6) { const s = t < 1.4 ? hzToSemi(140) : hzToSemi(140 * Math.pow(2, 7 / 12)); res = mc.push({ voiced: true, semiAbs: s }, 1 / 60); t += 1 / 60; }
  check('manual calibration completes in 3–5 s', res && t <= 5, res ? `${t.toFixed(2)} s, base ${res.baselineHz.toFixed(1)} Hz, fullAt ${res.fullAt.toFixed(1)} st` : 'no result');
}

report('fairness + calibration');
