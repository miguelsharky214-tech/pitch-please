// Web Audio engine + original procedural cartoon sound effects.
import { CONFIG } from './config.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.musicOn = true; this.sfxOn = true;
    this.voiceMode = false;
    this.last = {};
    this.onSfx = null; // (duration) => void  — lets the voice tracker ignore our own sounds
  }

  /** Must be called from a user gesture. Safe to call repeatedly. */
  init() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC({ latencyHint: 'interactive' });
      const c = this.ctx;
      this.master = c.createGain(); this.master.gain.value = CONFIG.audio.master;
      // gentle limiter so stacked effects never clip
      this.comp = c.createDynamicsCompressor();
      this.comp.threshold.value = -10; this.comp.ratio.value = 6;
      this.master.connect(this.comp).connect(c.destination);
      this.musicBus = c.createGain(); this.musicBus.connect(this.master);
      this.sfxBus = c.createGain(); this.sfxBus.connect(this.master);
      this.noise = makeNoise(c);
      this.applyVolumes(0);
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); // suspended or 'interrupted'
    return this.ctx;
  }
  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  setVoiceMode(on) { this.voiceMode = on; this.applyVolumes(); }
  setMusic(on) { this.musicOn = on; this.applyVolumes(); }
  setSfx(on) { this.sfxOn = on; this.applyVolumes(); }
  applyVolumes(ramp = 0.25) {
    if (!this.ctx) return;
    const A = CONFIG.audio, t = this.ctx.currentTime;
    const m = this.musicOn ? A.music * (this.voiceMode ? A.voiceModeMusic : 1) : 0;
    const s = this.sfxOn ? A.sfx * (this.voiceMode ? A.voiceModeSfx : 1) : 0;
    this.musicBus.gain.setTargetAtTime(m, t, ramp / 3 + 0.001);
    this.sfxBus.gain.setTargetAtTime(s, t, 0.02);
  }
  suspend() { this.ctx?.suspend().catch(() => {}); }
  resume() { this.ctx?.resume().catch(() => {}); }

  // ----------------------------------------------------------- helpers
  ok(name, minGap = 0.06) {
    if (!this.ctx || !this.sfxOn) return false;
    const t = this.ctx.currentTime;
    if (this.last[name] && t - this.last[name] < minGap) return false;
    this.last[name] = t;
    return true;
  }
  notify(d) { this.onSfx?.(d); }
  osc(type, f0, t, dur, gain, { f1, curve = 'exp', dest, vib, vibDepth = 0, attack = 0.005 } = {}) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1) curve === 'lin' ? o.frequency.linearRampToValueAtTime(f1, t + dur) : o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (vib) {
      const l = c.createOscillator(); l.frequency.value = vib;
      const lg = c.createGain(); lg.gain.value = vibDepth;
      l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + dur + 0.02);
    }
    o.connect(g).connect(dest || this.sfxBus);
    o.start(t); o.stop(t + dur + 0.03);
    return { o, g };
  }
  noiseHit(t, dur, gain, { type = 'bandpass', f = 1200, q = 1, f1, dest } = {}) {
    const c = this.ctx;
    const s = c.createBufferSource(); s.buffer = this.noise;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
    if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl).connect(g).connect(dest || this.sfxBus);
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.02);
  }
  /** A cartoon "bwak": buzzy source through a vowel-ish formant. */
  bwak(t, pitch, dur = 0.09, gain = 0.25) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(pitch * 1.25, t);
    o.frequency.exponentialRampToValueAtTime(pitch * 0.8, t + dur);
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1300; f.Q.value = 3;
    const f2 = c.createBiquadFilter(); f2.type = 'peaking'; f2.frequency.value = 650; f2.gain.value = 10;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(f2).connect(g).connect(this.sfxBus);
    o.start(t); o.stop(t + dur + 0.02);
  }
  r(a, b) { return a + Math.random() * (b - a); }

  // ----------------------------------------------------------- effects
  cluck() {
    if (!this.ok('cluck', 0.3)) return; const t = this.now + 0.01;
    const p = this.r(480, 620);
    this.bwak(t, p, 0.07); this.bwak(t + 0.1, p * 1.1, 0.06, 0.2); this.bwak(t + 0.19, p * 1.35, 0.12, 0.26);
    this.notify(0.35);
  }
  boing() {
    if (!this.ok('boing', 0.4)) return; const t = this.now + 0.01;
    this.osc('sine', this.r(150, 190), t, 0.42, 0.3, { f1: this.r(480, 560), vib: 16, vibDepth: 40 });
    this.osc('triangle', 90, t, 0.12, 0.2, { f1: 60 });
    this.notify(0.45);
  }
  flutter() {
    if (!this.ok('flutter', 0.9)) return; const t = this.now;
    for (let i = 0; i < 4; i++) this.noiseHit(t + i * 0.035, 0.03, 0.06, { f: this.r(2200, 3200), q: 1.2 });
    this.notify(0.15);
  }
  squeak() {
    if (!this.ok('squeak', 1.2)) return; const t = this.now;
    this.osc('triangle', this.r(850, 1000), t, 0.14, 0.16, { f1: this.r(1500, 1800), vib: 30, vibDepth: 60 });
    this.notify(0.18);
  }
  plink(streak = 0) {
    if (!this.ok('plink', 0.04)) return; const t = this.now;
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    const f = 523.25 * Math.pow(2, scale[Math.min(streak, scale.length - 1)] / 12);
    this.osc('sine', f, t, 0.28, 0.22);
    this.osc('sine', f * 4, t, 0.08, 0.05);
    this.osc('triangle', f * 2, t + 0.05, 0.18, 0.07);
    this.notify(0.25);
  }
  chirp() {
    if (!this.ok('chirp', 0.8)) return; const t = this.now;
    this.osc('sine', 2100, t, 0.07, 0.12, { f1: 2900 });
    this.osc('sine', 2300, t + 0.09, 0.08, 0.1, { f1: 3100 });
    this.notify(0.2);
  }
  slide() {
    if (!this.ok('slide', 2.5)) return; const t = this.now;
    if (this.voiceMode) {
      // Voice mode: an unpitched falling "whoosh" instead of a whistle, so a long
      // tonal sweep never overlaps the moment the player starts singing again.
      this.noiseHit(t, 0.6, 0.22, { type: 'bandpass', f: 2600, q: 2.5, f1: 350 });
      this.noiseHit(t + 0.05, 0.5, 0.12, { type: 'bandpass', f: 1800, q: 4, f1: 260 });
      return;
    }
    this.osc('sine', this.r(1300, 1500), t, 0.65, 0.12, { f1: 420, vib: 7, vibDepth: 25, attack: 0.04 });
    this.notify(0.7);
  }
  collide() {
    if (!this.ok('collide', 0.3)) return; const t = this.now;
    // rubber chicken squeak
    const c = this.ctx; const o = c.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(700, t); o.frequency.linearRampToValueAtTime(1250, t + 0.12); o.frequency.linearRampToValueAtTime(520, t + 0.38);
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 2.5;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
    g.gain.setValueAtTime(0.3, t + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    o.connect(f).connect(g).connect(this.sfxBus); o.start(t); o.stop(t + 0.45);
    // soft impact
    this.osc('sine', 140, t, 0.22, 0.4, { f1: 45 });
    this.noiseHit(t, 0.15, 0.25, { type: 'lowpass', f: 900 });
    this.notify(0.5);
  }
  splat() {
    if (!this.ok('splat', 0.4)) return; const t = this.now;
    this.noiseHit(t, 0.25, 0.4, { type: 'lowpass', f: 1800, f1: 200 });
    this.osc('sine', 110, t, 0.25, 0.4, { f1: 40 });
    this.notify(0.3);
  }
  gameOver() {
    if (!this.ok('gameover', 1)) return; const t = this.now + 0.05;
    this.bwak(t, 520, 0.16, 0.22); this.bwak(t + 0.24, 430, 0.16, 0.2); this.bwak(t + 0.5, 330, 0.34, 0.22);
  }
  rooster() {
    if (!this.ok('rooster', 2)) return; const t = this.now + 0.05;
    const c = this.ctx; const o = c.createOscillator(); o.type = 'sawtooth';
    const pts = [[0, 420], [0.12, 560], [0.22, 520], [0.32, 640], [0.48, 600], [0.62, 820], [1.1, 700]];
    for (const [dt, f] of pts) o.frequency.linearRampToValueAtTime(f, t + dt);
    const fl = c.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = 1600; fl.Q.value = 2;
    const fl2 = c.createBiquadFilter(); fl2.type = 'peaking'; fl2.frequency.value = 800; fl2.gain.value = 9;
    const l = c.createOscillator(); l.frequency.value = 9; const lg = c.createGain(); lg.gain.value = 18; l.connect(lg).connect(o.frequency);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    for (const [a, b, v] of [[0, 0.1, 0.28], [0.12, 0.2, 0.06], [0.22, 0.3, 0.3], [0.32, 0.46, 0.08], [0.48, 1.1, 0.3]]) {
      g.gain.linearRampToValueAtTime(v, t + a + 0.02); g.gain.linearRampToValueAtTime(v * 0.9, t + b);
    }
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    o.connect(fl).connect(fl2).connect(g).connect(this.sfxBus); l.start(t); o.start(t); o.stop(t + 1.25); l.stop(t + 1.25);
  }
  eggPop() {
    if (!this.ok('pop', 0.15)) return; const t = this.now;
    this.osc('sine', 380, t, 0.09, 0.3, { f1: 1300 });
    this.noiseHit(t, 0.03, 0.2, { type: 'highpass', f: 3000 });
  }
  jingle() {
    if (!this.ok('jingle', 1)) return; const t = this.now;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => { this.osc('sine', f, t + i * 0.07, 0.25, 0.16); this.osc('sine', f * 4, t + i * 0.07, 0.06, 0.03); });
    this.notify(0.55);
  }
  /** Every obstacle passed: a short bright "pop-ding". */
  score(n = 0) {
    if (!this.ok('score', 0.08)) return; const t = this.now;
    const up = (n % 5) * 0.04;
    this.osc('triangle', 660 * (1 + up), t, 0.07, 0.16);
    this.osc('sine', 990 * (1 + up), t + 0.05, 0.12, 0.13);
    this.noiseHit(t, 0.03, 0.08, { type: 'highpass', f: 4000 });
    this.notify(0.18);
  }
  click() { if (!this.ok('click', 0.05)) return; this.osc('triangle', 900, this.now, 0.05, 0.12, { f1: 600 }); }
  fanfare() {
    if (!this.ok('fanfare', 2)) return; const t = this.now + 0.05;
    const n = [[523.25, 0, 0.12], [659.25, 0.13, 0.12], [783.99, 0.26, 0.12], [1046.5, 0.4, 0.45]];
    for (const [f, d, l] of n) { this.osc('square', f, t + d, l, 0.07); this.osc('sawtooth', f / 2, t + d, l, 0.05); }
  }
}

function makeNoise(c) {
  const len = c.sampleRate * 2;
  const b = c.createBuffer(1, len, c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
