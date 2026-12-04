// "THE GREAT CHICKEN ESCAPE" — original procedural soundtrack (Web Audio).
// 8-bar loop in C major, 112 BPM, progression C–Am–F–G | C–F–G–C.
// Layers react to the game: menu / gameplay / voice-safe percussion / intensity.

const N = (name) => {
  const m = /^([A-G])(#?)(\d)$/.exec(name);
  const semis = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] ? 1 : 0);
  return 440 * Math.pow(2, (semis + (Number(m[3]) + 1) * 12 - 69) / 12);
};
const _ = null;

// 8th-note melody, 8 per bar.
const MELODY = [
  ['E5', _, 'G5', 'E5', 'C5', _, 'D5', 'E5'],
  ['A4', _, 'C5', 'A4', 'E5', _, 'D5', 'C5'],
  ['F5', _, 'A5', 'F5', 'C5', _, 'D5', 'F5'],
  ['G5', 'F5', 'E5', 'D5', 'B4', _, 'G4', _],
  ['C5', 'E5', 'G5', _, 'C6', _, 'G5', _],
  ['A5', _, 'F5', _, 'C5', 'D5', 'F5', 'A5'],
  ['G5', _, 'B4', 'D5', 'G5', 'F5', 'D5', 'B4'],
  ['C5', _, 'G4', _, 'C5', _, _, _],
].map((bar) => bar.map((n) => (n ? N(n) : null)));

const CHORDS = [
  ['C4', 'E4', 'G4'], ['A3', 'C4', 'E4'], ['F3', 'A3', 'C4'], ['G3', 'B3', 'D4'],
  ['C4', 'E4', 'G4'], ['F3', 'A3', 'C4'], ['G3', 'B3', 'D4'], ['C4', 'E4', 'G4'],
].map((c) => c.map(N));
const BASS = [['C2', 'G2'], ['A1', 'E2'], ['F1', 'C2'], ['G1', 'D2'], ['C2', 'G2'], ['F1', 'C2'], ['G1', 'D2'], ['C2', 'G1']].map((b) => b.map(N));
const GAME_OVER = ['G4', 'F4', 'E4', 'D4', 'C4'].map(N);

export class Music {
  /**
   * @param ctx AudioContext (or OfflineAudioContext for tests)
   * @param dest destination node
   * @param noise optional shared noise buffer
   */
  constructor(ctx, dest, noise) {
    this.ctx = ctx; this.dest = dest;
    this.noise = noise || makeNoise(ctx);
    this.state = 'off';      // off | menu | game
    this.voiceSafe = false;  // percussion only (no pitched content)
    this.intensity = 0;      // 0..3 (score 20+, 50+, 100+)
    this.bpm = 112;
    this.step = 0; this.nextTime = 0; this.timer = null;
    this.holdUntil = 0;
  }

  play(state) {
    if (state === this.state && this.timer) return;
    this.state = state;
    if (state === 'off') { this.stop(); return; }
    if (!this.timer) {
      this.step = 0;
      this.nextTime = Math.max(this.ctx.currentTime + 0.06, this.holdUntil);
      this.timer = setInterval(() => this.tick(), 25);
    }
  }
  stop() { clearInterval(this.timer); this.timer = null; }
  setIntensity(score) {
    this.intensity = score >= 100 ? 3 : score >= 50 ? 2 : score >= 20 ? 1 : 0;
    this.bpm = this.intensity >= 2 ? 122 : 112;
  }

  /** Brief comedic interruption (collision): silence for a moment. */
  interrupt(sec = 0.9) { this.holdUntil = this.ctx.currentTime + sec; if (this.nextTime < this.holdUntil) this.nextTime = this.holdUntil; }

  /** Descending "game over" phrase, then the loop resumes. */
  gameOverPhrase() {
    if (this.voiceSafe) return;
    const t = Math.max(this.ctx.currentTime + 0.15, this.holdUntil);
    GAME_OVER.forEach((f, i) => this.pluck(f, t + i * 0.16, i === 4 ? 0.6 : 0.14, 0.18));
    this.holdUntil = t + 1.4; if (this.nextTime < this.holdUntil) this.nextTime = this.holdUntil;
  }

  tick() {
    const ahead = this.ctx.currentTime + 0.12;
    while (this.nextTime < ahead) {
      this.scheduleStep(this.step, this.nextTime);
      this.nextTime += 60 / this.bpm / 4;
      this.step = (this.step + 1) % 128;
    }
  }

  /** Schedule one 16th-note step (exposed for offline rendering tests). */
  scheduleStep(step, t) {
    const bar = (step >> 4) % 8, s16 = step % 16;
    const game = this.state === 'game';
    const I = this.intensity;
    const vs = this.voiceSafe;

    // ---- percussion (noise-based: safe for pitch detection) ----
    if (s16 % 8 === 0) this.kick(t, vs);
    if (s16 % 8 === 4) this.snare(t, game ? 0.11 : 0.09);
    if (s16 % 2 === 0) this.hat(t, s16 % 4 === 2 ? 0.05 : 0.03);
    if (I >= 1 && s16 % 2 === 1) this.shaker(t, 0.025);
    if (I >= 1 && (s16 === 3 || s16 === 11 || s16 === 14)) this.block(t, 0.07);
    if (I >= 2 && s16 % 4 === 3) this.hat(t, 0.035);
    if (I >= 3 && s16 % 4 === 2) this.tambourine(t);

    if (vs) return; // voice-safe: nothing pitched below this line

    // ---- bass (oom) on beats 1 & 3 ----
    if (s16 === 0) this.bass(BASS[bar][0], t);
    if (s16 === 8) this.bass(BASS[bar][1], t);
    if (I >= 2 && (s16 === 6 || s16 === 14)) this.bass(BASS[bar][1] * 2, t, 0.1);
    // ---- pizzicato chord stabs (pah) on 2 & 4 ----
    if (s16 === 4 || s16 === 12) for (const f of CHORDS[bar]) this.pluck(f, t, 0.12, game ? 0.05 : 0.06);
    // ---- melody ----
    if (s16 % 2 === 0) {
      const f = MELODY[bar][s16 >> 1];
      const mv = game ? 0.07 : 0.13;
      if (f) { this.pluck(f, t, 0.13, mv); if (!game || I >= 3) this.marimba(f * 2, t, mv * 0.35); }
    }
    // ---- celebration brass (100+) ----
    if (I >= 3 && s16 === 0 && bar % 2 === 0) for (const f of CHORDS[bar]) this.brass(f, t);
    // comedic brass accent at the end of the phrase
    if (!game && bar === 7 && s16 === 8) { this.brass(N('G3'), t, 0.2); this.brass(N('C4'), t + 0.27, 0.35); }
  }

  // --------------------------------------------------------- instruments
  env(t, a, d, peak) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    return g;
  }
  pluck(f, t, d, v) { // banjo / pizzicato
    const c = this.ctx;
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
    const o2 = c.createOscillator(); o2.type = 'square'; o2.frequency.value = f * 1.003;
    const g2 = c.createGain(); g2.gain.value = 0.25;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(9000, f * 8), t); lp.frequency.exponentialRampToValueAtTime(Math.max(300, f * 1.5), t + d);
    const g = this.env(t, 0.004, d + 0.1, v);
    o.connect(lp); o2.connect(g2).connect(lp); lp.connect(g).connect(this.dest);
    o.start(t); o2.start(t); o.stop(t + d + 0.15); o2.stop(t + d + 0.15);
  }
  marimba(f, t, v) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f;
    const g = this.env(t, 0.003, 0.25, v);
    o.connect(g).connect(this.dest); o.start(t); o.stop(t + 0.3);
  }
  bass(f, t, v = 0.2) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
    const g = this.env(t, 0.006, 0.26, v);
    o.connect(g).connect(this.dest); o.start(t); o.stop(t + 0.3);
  }
  brass(f, t, d = 0.22) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f * 0.97, t); o.frequency.linearRampToValueAtTime(f, t + 0.05);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(500, t); lp.frequency.linearRampToValueAtTime(1800, t + 0.06);
    const g = this.env(t, 0.03, d, 0.05);
    o.connect(lp).connect(g).connect(this.dest); o.start(t); o.stop(t + d + 0.1);
  }
  noiseThrough(t, d, v, type, f, q = 0.8) {
    const c = this.ctx;
    const s = c.createBufferSource(); s.buffer = this.noise;
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    s.connect(fl).connect(g).connect(this.dest);
    s.start(t, (t * 7.31) % 1.5); s.stop(t + d + 0.02);
  }
  kick(t, voiceSafe) {
    if (voiceSafe) { this.noiseThrough(t, 0.09, 0.35, 'lowpass', 160, 0.5); return; } // unpitched thump
    const c = this.ctx;
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = this.env(t, 0.003, 0.14, 0.5);
    o.connect(g).connect(this.dest); o.start(t); o.stop(t + 0.18);
  }
  snare(t, v) { this.noiseThrough(t, 0.12, v * 2.4, 'bandpass', 1900, 0.7); }
  hat(t, v) { this.noiseThrough(t, 0.04, v * 2.2, 'highpass', 7500, 0.7); }
  shaker(t, v) { this.noiseThrough(t, 0.05, v * 2.4, 'bandpass', 5500, 0.9); }
  block(t, v) { this.noiseThrough(t, 0.04, v * 2.2, 'bandpass', 2600, 1.2); }
  tambourine(t) { this.noiseThrough(t, 0.09, 0.09, 'highpass', 9000, 0.6); }
}

function makeNoise(c) {
  const len = Math.floor(c.sampleRate * 2);
  const b = c.createBuffer(1, len, c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
