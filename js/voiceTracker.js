// Turns raw detector frames into a clean, game-ready voice signal:
// adaptive noise gate · confidence filter · octave-error correction ·
// median filter · short EMA · on/off debouncing with dropout tolerance.
// Pure module (testable in Node).

import { CONFIG } from './config.js';

const LOG2 = Math.log2;
const toSemi = (f) => 12 * LOG2(f / 440) + 69; // absolute MIDI-style semitones

export class VoiceTracker {
  constructor(cfg = CONFIG.voice) {
    this.cfg = cfg;
    this.grace = CONFIG.physics.voiceGrace;
    this.reset();
  }

  reset() {
    this.noiseFloor = 0.002;
    this.hist = [];            // recent accepted absolute semitones
    this.smoothed = null;
    this.onCount = 0;
    this.lastVoicedT = -10;
    this.voiced = false;
    this.octCandidate = 0; this.octCount = 0;
    this.selfNoiseUntil = 0; this.blockOnset = false;
    this.out = { voiced: false, semiAbs: 0, freq: 0, rawFreq: 0, confidence: 0, rms: 0,
                 noiseFloor: 0, gate: 0, candidate: false };
  }

  /** Mark that the game itself is making a sound (raises the gate briefly). */
  selfNoise(t, dur = 0.18) {
    // Our own sound may sustain an existing hum but can never START one:
    // if the player is silent when the effect begins, voicing is blocked
    // for the effect's duration (protects against speaker → mic feedback).
    if (t >= this.selfNoiseUntil) this.blockOnset = !this.voiced;
    this.selfNoiseUntil = Math.max(this.selfNoiseUntil, t + dur);
  }

  /**
   * @param {{freq:number, confidence:number, rms:number}} fr  detector frame
   * @param {number} t  time in seconds
   */
  push(fr, t) {
    const c = this.cfg, o = this.out;
    let gate = Math.max(c.minRms, this.noiseFloor * c.gateRatio);
    if (t < this.selfNoiseUntil) gate *= c.selfNoiseGate;

    let candidate = fr.freq > 0 && fr.rms > gate && fr.confidence >= c.minConfidence;
    if (candidate && t < this.selfNoiseUntil && this.blockOnset) candidate = false;

    // Adaptive noise floor: learn from frames that are not voice.
    if (!candidate) {
      if (fr.rms < this.noiseFloor) this.noiseFloor += (fr.rms - this.noiseFloor) * 0.2;
      else this.noiseFloor += (fr.rms - this.noiseFloor) * c.noiseAdapt;
      this.noiseFloor = Math.min(this.noiseFloor, 0.08);
    }

    if (candidate) {
      let s = toSemi(fr.freq);
      // ---- octave error correction ----
      if (this.hist.length >= 2) {
        const ref = median(this.hist);
        const diff = s - ref;
        const near12 = Math.abs(Math.abs(diff) - 12) < c.octaveTolerance;
        const near24 = Math.abs(Math.abs(diff) - 24) < c.octaveTolerance;
        if (near12 || near24) {
          const jump = Math.round(diff / 12) * 12;
          if (this.octCandidate === jump) this.octCount++; else { this.octCandidate = jump; this.octCount = 1; }
          if (this.octCount < c.octaveConfirmFrames) s -= jump;  // fold back
          else { this.hist.length = 0; this.smoothed = null; } // genuine jump
        } else { this.octCandidate = 0; this.octCount = 0; }
      }
      this.hist.push(s);
      if (this.hist.length > c.medianSize) this.hist.shift();
      const med = median(this.hist);
      this.smoothed = this.smoothed == null || !this.voiced ? med
        : this.smoothed + (med - this.smoothed) * c.smoothing;
      this.onCount++;
      if (this.onCount >= c.onFrames) { this.voiced = true; this.lastVoicedT = t; }
    } else {
      this.onCount = 0;
      if (this.voiced && t - this.lastVoicedT > this.grace) {
        this.voiced = false;
        this.hist.length = 0;
      }
    }

    o.voiced = this.voiced;
    o.candidate = candidate;
    o.semiAbs = this.smoothed ?? 0;
    o.freq = this.smoothed != null ? 440 * Math.pow(2, (this.smoothed - 69) / 12) : 0;
    o.rawFreq = fr.freq; o.confidence = fr.confidence; o.rms = fr.rms;
    o.noiseFloor = this.noiseFloor; o.gate = gate;
    o.inGrace = this.voiced && !candidate;
    return o;
  }
}

const scratch = [];
export function median(a) {
  scratch.length = 0;
  for (let i = 0; i < a.length; i++) scratch.push(a[i]);
  scratch.sort((x, y) => x - y);
  const m = scratch.length >> 1;
  return scratch.length % 2 ? scratch[m] : (scratch[m - 1] + scratch[m]) / 2;
}

export const hzToSemi = toSemi;
export const semiToHz = (s) => 440 * Math.pow(2, (s - 69) / 12);
