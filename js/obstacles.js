// Obstacle ("gate") generation, fairness checking, geometry and collision.
// Pure module: positions are u (play widths, relative to Nugget) and v
// (fraction of playable height). Pixel geometry is derived per frame from a
// layout object so resizing never breaks a run.

import { CONFIG } from './config.js';
import { paramsFor } from './difficulty.js';

// Frame dimensions of the processed sprites (overwritten from atlas.json at runtime).
export const DIMS = {
  hay_hanging: { w: 187, h: 228, ax: 95.1, ay: 123.3 },
  hay_ground: { w: 276, h: 198, ax: 137.9, ay: 194 },
  windmill: { w: 241, h: 268, ax: 120.4, ay: 264 },
  scarecrow: { w: 240, h: 268, ax: 120.1, ay: 264 },
};
export function setDims(anims) {
  for (const k of Object.keys(DIMS)) if (anims[k]) Object.assign(DIMS[k], anims[k]);
}

const W = CONFIG.world;
const REF_RADIUS_V = 0.032; // chicken hit radius in v at the reference layout

let nextId = 1;

export class ObstacleField {
  constructor(rng) { this.rng = rng; this.reset(); }

  reset() {
    this.gates = [];
    this.notes = [];
    this.generated = 0;      // gates generated so far (drives difficulty)
    this.queue = [];         // pre-planned pattern gates
    this.last = null;
    this.sinceRecovery = 0;
  }

  /** Begin a run: first gate arrives after the practice period. */
  start(chickenV, speed) {
    this.reset();
    this.firstX = speed * CONFIG.world.practiceTime;
    this.startV = chickenV;
  }

  /** Make sure gates exist up to `aheadU` play-widths in front of Nugget. */
  fill(aheadU) {
    let guard = 0;
    while ((!this.last || this.last.x < aheadU) && guard++ < 20) this.spawn();
  }

  spawn() {
    const rng = this.rng;
    const idx = this.generated;
    const p = paramsFor(idx);
    const prev = this.last;
    let plan = this.queue.shift();

    if (!plan) {
      this.sinceRecovery++;
      if (prev && this.sinceRecovery >= W.recoveryEvery && idx > 4) {
        this.sinceRecovery = 0;
        plan = { kind: 'recovery' };
      } else if (p.combos && rng.chance(0.22)) {
        const n = rng.int(3, 4);
        const dir = rng.chance(0.5) ? -1 : 1;
        for (let i = 0; i < n; i++) this.queue.push({ kind: 'precision', dir, i, n });
        plan = this.queue.shift();
      } else if (p.patterns && rng.chance(0.2)) {
        this.queue.push({ kind: 'double2' });
        plan = { kind: 'double1' };
      } else plan = { kind: 'normal' };
    }

    const g = {
      id: nextId++, index: idx, kind: plan.kind, type: 'static',
      w: W.gateWidthU, gap: p.gap, amp: 0, omega: 0, phase: 0,
      swingAmp: 0, swingOmega: 0, center: 0.47, scored: false, nearMin: Infinity,
      hitFlash: 0, wob: rng.range(0, 6.28), level: p.level,
    };

    // ---------- spacing ----------
    let spacing = p.spacing;
    if (plan.kind === 'double2') spacing = 0.64;
    if (plan.kind === 'precision' && plan.i > 0) spacing = 0.5;
    if (plan.kind === 'recovery') spacing += 0.22;
    g.x = prev ? prev.x + spacing : this.firstX;
    g.speed = p.speed;

    // ---------- type ----------
    if (plan.kind === 'normal' || plan.kind === 'double1') {
      const types = p.types;
      g.type = idx < 3 ? 'static' : rng.pick(types);
    }
    if (plan.kind === 'precision') g.gap = p.gap + 0.035;
    if (plan.kind === 'recovery') g.gap = Math.min(0.42, p.gap + 0.08);

    if (g.type === 'moving') {
      g.amp = Math.min(p.moveAmp || 0.04, (g.gap - W.minSafeBand) / 2);
      g.omega = rng.range(1.4, 2.1);
      g.phase = rng.range(0, 6.28);
    }
    if (g.type === 'swing') { g.swingAmp = rng.range(0.32, 0.48); g.swingOmega = rng.range(2.2, 2.9); g.phase = rng.range(0, 6.28); }

    // ---------- vertical position (with reachability) ----------
    const band = g.gap - 2 * g.amp;
    const lo = W.safeTopV + band / 2, hi = W.safeBottomV - band / 2;
    let desired;
    if (!prev) desired = clamp(this.startV, lo, hi);
    else if (plan.kind === 'recovery') desired = clamp(0.47, lo, hi);
    else if (plan.kind === 'precision') desired = prev.center + plan.dir * (plan.i === 0 ? 0 : rng.range(0.03, 0.06));
    else if (plan.kind === 'double2') desired = prev.center + rng.range(-0.1, 0.1);
    else if (idx < 3) desired = prev.center + rng.range(-p.maxDy, p.maxDy);
    else if (p.alternate && rng.chance(0.6)) {
      const dir = prev.center > 0.47 ? -1 : 1;
      desired = prev.center + dir * rng.range(p.maxDy * 0.5, p.maxDy);
    } else desired = prev.center + rng.range(-p.maxDy, p.maxDy);
    desired = clamp(desired, lo, hi);
    if (prev) desired = this.makeReachable(prev, g, desired);
    g.center = clamp(desired, lo, hi);

    // Bottom decoration types need room below the gap (they stand on hay).
    const gapBottom = g.center + g.gap / 2 + g.amp;
    if (g.type === 'windmill' && gapBottom > 0.76) g.type = 'static';
    if (g.type === 'scarecrow' && gapBottom > 0.79) g.type = 'static';
    if (g.type === 'swing' && g.center - g.gap / 2 < 0.16) g.type = 'static';

    g.band = [g.center - g.gap / 2 + g.amp, g.center + g.gap / 2 - g.amp];

    // ---------- collectibles ----------
    if (p.notes && prev && rng.chance(plan.kind === 'recovery' ? 1 : 0.6)) this.placeNotes(prev, g);

    this.gates.push(g);
    this.last = g;
    this.generated++;
    return g;
  }

  /** Clamp the vertical change so the transition is physically possible. */
  makeReachable(prev, g, desired) {
    for (let k = 0; k < 12; k++) {
      if (transitionOK(prev, { ...g, center: desired })) return desired;
      desired = prev.center + (desired - prev.center) * 0.8;
    }
    return prev.center;
  }

  placeNotes(prev, g) {
    const rng = this.rng;
    const x0 = prev.x + prev.w / 2 + 0.12, x1 = g.x - g.w / 2 - 0.12;
    const y0 = (prev.band[0] + prev.band[1]) / 2, y1 = (g.band[0] + g.band[1]) / 2;
    const dur = (x1 - x0) / g.speed;
    const dy = y1 - y0;
    const P = CONFIG.physics;
    const rate = dy < 0 ? P.maxAscent * W.ascentUse * 0.8 : P.normalDescent * W.descentUse * 0.8;
    const n = rng.int(3, 4);
    const golden = rng.chance(0.12);
    // Path: hold height after the previous gate, then a steady, reachable ramp.
    const rampT = Math.abs(dy) / rate;
    const startRamp = Math.max(0, dur - rampT - W.reactionTime);
    for (let i = 0; i < n; i++) {
      const f = n === 1 ? 0.5 : i / (n - 1);
      const x = x0 + (x1 - x0) * f;
      const tt = f * dur;
      let y;
      if (rampT > dur * 0.95) y = i === n - 1 ? null : y0;  // too steep: keep notes level
      else y = tt <= startRamp ? y0 : y0 + dy * Math.min(1, (tt - startRamp) / rampT);
      if (y == null) continue;
      this.notes.push({ x, y, taken: false, gold: golden && i === n - 1, bob: rng.range(0, 6.28) });
    }
    if (g.type === 'static' || g.type === 'windmill' || g.type === 'scarecrow' || g.type === 'swing')
      this.notes.push({ x: g.x, y: (g.band[0] + g.band[1]) / 2, taken: false, gold: false, bob: rng.range(0, 6.28) });
  }

  advance(du) {
    for (const g of this.gates) g.x -= du;
    for (const n of this.notes) n.x -= du;
    while (this.gates.length && this.gates[0].x < -3) this.gates.shift();
    while (this.notes.length && this.notes[0].x < -3) this.notes.shift();
  }
}

/** Can a player get from `a`'s always-open band into `b`'s? */
export function transitionOK(a, b, opts = {}) {
  const P = CONFIG.physics;
  const speed = b.speed;
  const r = opts.radiusV ?? REF_RADIUS_V;
  const dist = b.x - a.x - (a.w + b.w) / 2 - 0.09;
  const tAvail = dist / speed - W.reactionTime - W.micLatency;
  const bandA = [a.center - a.gap / 2 + a.amp, a.center + a.gap / 2 - a.amp];
  const bandB = [b.center - b.gap / 2 + b.amp, b.center + b.gap / 2 - b.amp];
  // Vertical distance between the closest reachable points of both bands.
  let need = 0, up = false;
  if (bandB[1] - r < bandA[0] + r) { need = (bandA[0] + r) - (bandB[1] - r); up = true; }
  else if (bandB[0] + r > bandA[1] - r) { need = (bandB[0] + r) - (bandA[1] - r); }
  if (need <= 0) return true;
  const rate = up ? P.maxAscent * W.ascentUse : P.normalDescent * W.descentUse;
  return need <= rate * Math.max(0, tAvail);
}

// ---------------------------------------------------------------------
//  Pixel geometry (used by both the renderer and collision)
// ---------------------------------------------------------------------

/** Current vertical centre (v) of a gate at time t. */
export function gateCenter(g, t) { return g.amp ? g.center + g.amp * Math.sin(g.omega * t + g.phase) : g.center; }

/**
 * Compute drawable pieces + collision shapes in px.
 * @param L layout {chickenX, playW, Hp, floorY}
 * Returns a reused object.
 */
const GEO = { pieces: [], shapes: [], x: 0, gapTop: 0, gapBottom: 0, swing: null, ropes: null };
export function gateGeometry(g, t, L) {
  const G = CONFIG.geometry;
  const out = GEO;
  out.pieces.length = 0; out.shapes.length = 0; out.swing = null; out.ropes = null;
  const cx = L.chickenX + g.x * L.playW;
  const wpx = g.w * L.playW;
  const c = gateCenter(g, t);
  const gapTop = (c - g.gap / 2) * L.Hp;
  const gapBottom = (c + g.gap / 2) * L.Hp;
  out.x = cx; out.gapTop = gapTop; out.gapBottom = gapBottom;
  const inset = wpx * G.hitInset;
  const half = wpx / 2;

  // ---- top column: hanging bales (+ optional swinging bale) ----
  const hh = DIMS.hay_hanging;
  const hs = (wpx * 1.02) / (hh.w - 2 * (hh.pad ?? 4)) ;
  const pieceH = hh.h * hs;
  let topEdge = gapTop;
  if (g.type === 'swing') {
    const pendH = pieceH * 0.98;
    const pivotY = gapTop - pendH;
    const ang = g.swingAmp * Math.sin(g.swingOmega * t + g.phase);
    const r = pendH * 0.6;
    const bx = cx - Math.sin(ang) * r, by = pivotY + Math.cos(ang) * r;
    out.swing = { pivotX: cx, pivotY, ang, scale: hs * 0.98 };
    out.shapes.push({ k: 'c', x: bx, y: by, r: wpx * 0.40 });
    topEdge = pivotY + pieceH * 0.08;
  }
  // 1–2 hanging bales, then long red ropes up to the top of the screen (concept art)
  const step = pieceH * 0.84;
  const count = topEdge > pieceH * 2.1 ? 2 : 1;
  let bottom = topEdge;
  for (let n = 0; n < count; n++) {
    out.pieces.push({ s: 'hay_hanging', x: cx, by: bottom, scale: hs, frame: 0, n });
    bottom -= step;
  }
  // pieces are drawn centred on cx with their bale bottom at `by` (frame bottom = by + pad)
  const topFrameY = bottom + step + (hh.pad ?? 4) * hs - hh.h * hs;
  const fx0 = cx - (hh.w * hs) / 2;
  out.ropes = topFrameY > 0 ? { xs: [fx0 + 66.5 * hs, fx0 + 122.5 * hs], y0: -8, y1: topFrameY + 14 * hs, w: 10 * hs } : null;
  out.shapes.push({ k: 'r', x0: cx - half + inset, y0: -9999, x1: cx + half - inset, y1: topEdge - pieceH * 0.06 });

  // ---- bottom column ----
  const hg = DIMS.hay_ground;
  const gs = (wpx * 1.16) / hg.w;
  const bodyH = hg.h * G.hayGroundBodyFrac * gs;
  let stackTop = gapBottom;
  if (g.type === 'windmill') {
    const wm = G.windmill, d = DIMS.windmill;
    const ws = (wpx * wm.widthOfGate) / d.w;
    const fw = d.w * ws, fh = d.h * ws;
    const frameTop = gapBottom - (wm.hubY * fh - wm.bladeR * fw);
    const base = frameTop + d.ay * ws;
    out.pieces.push({ s: 'windmill', x: cx, base, scale: ws });
    out.shapes.push({ k: 'c', x: cx - fw / 2 + wm.hubX * fw, y: frameTop + wm.hubY * fh, r: wm.bladeR * fw * 0.93 });
    const tw = wm.tower;
    out.shapes.push({ k: 'r', x0: cx - fw / 2 + tw[0] * fw, y0: frameTop + tw[1] * fh, x1: cx - fw / 2 + tw[2] * fw, y1: base });
    stackTop = base - fh * 0.03;
  } else if (g.type === 'scarecrow') {
    const sc = G.scarecrow, d = DIMS.scarecrow;
    const ss = (wpx * sc.widthOfGate) / d.w;
    const fw = d.w * ss, fh = d.h * ss;
    const frameTop = gapBottom - sc.boxes[0][1] * fh;
    const base = frameTop + d.ay * ss;
    out.pieces.push({ s: 'scarecrow', x: cx, base, scale: ss });
    for (const b of sc.boxes) out.shapes.push({ k: 'r', x0: cx - fw / 2 + b[0] * fw, y0: frameTop + b[1] * fh, x1: cx - fw / 2 + b[2] * fw, y1: frameTop + b[3] * fh });
    stackTop = base - fh * 0.02;
  }
  // stack ground bales downward from stackTop to the floor
  const hgTopPad = hg.h * 0.05 * gs;
  let top = stackTop - hgTopPad;
  let n = 0;
  if (stackTop < L.floorY) {
    while (top < L.floorY + 4 && n < 30) {
      const last = top + bodyH + hgTopPad >= L.floorY - bodyH * 0.1;
      out.pieces.push({ s: 'hay_ground', x: cx, top, scale: gs, crop: !last, n });
      top += bodyH * 0.9; n++;
    }
    out.shapes.push({ k: 'r', x0: cx - half + inset, y0: (g.type === 'static' || g.type === 'moving' || g.type === 'swing') ? gapBottom + hgTopPad * 0.8 : stackTop + bodyH * 0.1, x1: cx + half - inset, y1: L.floorY + 999 });
  }
  return out;
}

/** Minimum clearance (px) between a circle and the gate's shapes (<0 = hit). */
export function clearance(geo, cx, cy, r) {
  let best = Infinity;
  for (const s of geo.shapes) {
    let d;
    if (s.k === 'r') {
      const dx = Math.max(s.x0 - cx, 0, cx - s.x1);
      const dy = Math.max(s.y0 - cy, 0, cy - s.y1);
      d = Math.hypot(dx, dy) - r;
    } else d = Math.hypot(cx - s.x, cy - s.y) - s.r - r;
    if (d < best) best = d;
  }
  return best;
}

export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
