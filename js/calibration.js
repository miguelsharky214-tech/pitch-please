// Baseline handling, pitch → control mapping, automatic and manual calibration.
// Pure module (testable in Node).

import { CONFIG } from './config.js';
import { hzToSemi, semiToHz, median } from './voiceTracker.js';

export const ZONE = { SILENT: 'silent', LOW: 'low', HOVER: 'hover', FLY: 'fly' };

export class VoiceMapper {
  constructor() {
    this.baselineSemi = hzToSemi(CONFIG.voice.defaultBaselineHz);
    this.custom = null;            // manual calibration range {hoverHigh, fullAt}
    this.setSensitivity('normal');
    this.zone = ZONE.SILENT;
    this.out = { zone: ZONE.SILENT, strength: 0, rel: 0, voiced: false };
  }
  setSensitivity(name) {
    this.sensName = CONFIG.sensitivity[name] ? name : 'normal';
    this.recompute();
  }
  setCustom(c) { this.custom = c; this.recompute(); }
  recompute() {
    const p = { ...CONFIG.sensitivity[this.sensName] };
    if (this.custom) {
      const k = this.sensName === 'relaxed' ? 1.2 : this.sensName === 'sensitive' ? 0.8 : 1;
      p.fullAt = clamp(this.custom.fullAt * k, 3.5, 11);
      p.hoverHigh = clamp(this.custom.hoverHigh * k, 1.0, 3.0);
    }
    this.p = p;
  }
  setBaselineHz(hz) { this.baselineSemi = hzToSemi(hz); }
  get baselineHz() { return semiToHz(this.baselineSemi); }

  /** @param voice VoiceTracker output */
  map(voice) {
    const o = this.out, p = this.p;
    if (!voice.voiced) { this.zone = ZONE.SILENT; o.zone = ZONE.SILENT; o.strength = 0; o.voiced = false; return o; }
    const rel = voice.semiAbs - this.baselineSemi;
    // Hysteresis: the boundary you are inside is "sticky".
    const h = p.hysteresis;
    const hiEdge = this.zone === ZONE.FLY ? p.hoverHigh - h : this.zone === ZONE.HOVER ? p.hoverHigh + h : p.hoverHigh;
    const loEdge = this.zone === ZONE.LOW ? p.hoverLow + h : this.zone === ZONE.HOVER ? p.hoverLow - h : p.hoverLow;
    let zone;
    if (rel > hiEdge) zone = ZONE.FLY;
    else if (rel < loEdge) zone = ZONE.LOW;
    else zone = ZONE.HOVER;
    this.zone = zone;
    o.zone = zone; o.rel = rel; o.voiced = true;
    o.strength = zone === ZONE.FLY ? clamp((rel - p.hoverHigh) / (p.fullAt - p.hoverHigh), 0, 1) : 0;
    return o;
  }

  /** Meter position 0..1 for the HUD (DROP | HOVER | FLY). */
  meterPos(rel) {
    const p = this.p;
    // piecewise: [-8, hoverLow] → [0, .3], [hoverLow, hoverHigh] → [.3,.6], [hoverHigh, fullAt+2] → [.6,1]
    if (rel <= p.hoverLow) return clamp(0.3 * (rel + 8) / (p.hoverLow + 8), 0, 0.3);
    if (rel <= p.hoverHigh) return 0.3 + 0.3 * (rel - p.hoverLow) / (p.hoverHigh - p.hoverLow);
    return clamp(0.6 + 0.4 * (rel - p.hoverHigh) / (p.fullAt + 2 - p.hoverHigh), 0.6, 1);
  }
}

/** Collects the first stable comfortable hum. */
export class AutoCalibrator {
  constructor() { this.reset(); }
  reset() { this.buf = []; this.t = 0; this.voicedTime = 0; this.done = false; this.baselineHz = 0; }
  /** @returns {number|0} baseline Hz when found */
  push(voice, dt) {
    this.t += dt;
    if (this.done) return this.baselineHz;
    if (!voice.voiced || voice.inGrace) { if (!voice.voiced) { this.buf.length = 0; this.voicedTime = 0; } return 0; }
    this.buf.push(voice.semiAbs); this.voicedTime += dt;
    const maxN = 90;
    if (this.buf.length > maxN) this.buf.shift();
    // Keep only the recent window that is steady.
    const C = CONFIG.calibration;
    while (this.buf.length > 3 && spread(this.buf) > C.stableSpread) { this.buf.shift(); this.voicedTime = Math.min(this.voicedTime, this.buf.length * dt); }
    if (this.voicedTime >= C.stableTime && this.buf.length >= 4) {
      this.done = true;
      this.baselineHz = semiToHz(median(this.buf));
      return this.baselineHz;
    }
    return 0;
  }
  progress() { return clamp(this.voicedTime / CONFIG.calibration.stableTime, 0, 1); }
}

/** Optional 3-step manual calibration: comfortable hum → higher → done. */
export class ManualCalibrator {
  constructor() { this.reset(); }
  reset() { this.step = 1; this.buf = []; this.held = 0; this.stepT = 0; this.baseSemi = 0; this.result = null; }
  push(voice, dt) {
    const C = CONFIG.calibration;
    this.stepT += dt;
    if (this.step === 3) return this.result;
    if (voice.voiced && !voice.inGrace) {
      const s = voice.semiAbs;
      if (this.step === 2 && s - this.baseSemi < 1.5) { this.held = Math.max(0, this.held - dt); return null; }
      this.buf.push(s);
      if (this.buf.length > 4 && spread(this.buf.slice(-20)) > 2.5) { this.buf = this.buf.slice(-4); this.held = this.buf.length * dt; }
      this.held += dt;
      if (this.held >= C.manualStepTime) {
        const m = median(this.buf.slice(-30));
        if (this.step === 1) { this.baseSemi = m; this.step = 2; }
        else {
          const hi = clamp(m - this.baseSemi, 3, 14);
          this.result = { baselineHz: semiToHz(this.baseSemi), fullAt: clamp(hi * 0.9, 3.5, 10), hoverHigh: clamp(hi * 0.26, 1.1, 2.6) };
          this.step = 3;
        }
        this.buf = []; this.held = 0; this.stepT = 0;
      }
    } else if (!voice.voiced) {
      this.held = Math.max(0, this.held - dt * 2);
    }
    return this.result;
  }
  progress() { return clamp(this.held / CONFIG.calibration.manualStepTime, 0, 1); }
  timedOut() { return this.stepT > CONFIG.calibration.stepTimeout; }
}

function spread(a) { let lo = Infinity, hi = -Infinity; for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo; }
export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
