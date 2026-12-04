// Voice engine tests with synthetic audio.  Run:  node tests/voice-engine.test.mjs
import { PitchDetector } from '../js/pitchDetector.js';
import { VoiceTracker } from '../js/voiceTracker.js';
import { VoiceMapper, AutoCalibrator } from '../js/calibration.js';
import { report, check } from './harness.mjs';

const N = 2048;
const cents = (a, b) => 1200 * Math.log2(a / b);

function synth(sr, seconds, fn) {
  const n = Math.floor(sr * seconds), out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = fn(i / sr, i);
  return out;
}
const sine = (f, a) => (t) => a * Math.sin(2 * Math.PI * f * t);
function voice(f, a, { missingFundamental = false, noise = 0.02, vibrato = 0.004 } = {}) {
  // glottal-like harmonic series with slight vibrato and breath noise
  let ph = 0, lastT = 0;
  return (t) => {
    const fi = f * (1 + vibrato * Math.sin(2 * Math.PI * 5.5 * t));
    ph += 2 * Math.PI * fi * (t - lastT); lastT = t;
    let s = 0;
    for (let h = missingFundamental ? 2 : 1; h <= 8; h++) s += Math.sin(h * ph) / h;
    return a * (s * 0.6 + noise * (Math.random() * 2 - 1));
  };
}
/** Run the detector over a signal like the game does (≈60 Hz polling). */
function frames(sig, sr, cb) {
  const det = new PitchDetector({ sampleRate: sr, bufferSize: N });
  const hop = Math.round(sr / 60);
  for (let s = 0, k = 0; s + N <= sig.length; s += hop, k++) cb(det.detect(sig.subarray(s, s + N)), k / 60);
}

// ------------------------------------------------------------ 1. accuracy
for (const sr of [44100, 48000]) {
  for (const f of [100, 150, 200, 250, 300, 400, 500]) {
    for (const [name, gen] of [['sine', sine(f, 0.2)], ['voice', voice(f, 0.2)]]) {
      const errs = [];
      frames(synth(sr, 0.6, gen), sr, (r) => { if (r.freq) errs.push(Math.abs(cents(r.freq, f))); });
      const med = errs.sort((a, b) => a - b)[errs.length >> 1] ?? 9999;
      check(`detect ${f} Hz ${name} @${sr}`, errs.length > 10 && med < 25, `median error ${med.toFixed(1)} cents over ${errs.length} frames`);
    }
  }
}
// extended range edges
for (const f of [70, 800, 950]) {
  const errs = [];
  frames(synth(48000, 0.5, voice(f, 0.2)), 48000, (r) => { if (r.freq) errs.push(Math.abs(cents(r.freq, f))); });
  const med = errs.sort((a, b) => a - b)[errs.length >> 1] ?? 9999;
  check(`range edge ${f} Hz`, med < 30, `median ${med.toFixed(1)} cents`);
}

// ------------------------------------------------------------ 2. loudness independence
{
  const results = [];
  for (const amp of [0.02, 0.08, 0.3, 0.8]) {
    const tr = new VoiceTracker(); const mp = new VoiceMapper(); mp.setBaselineHz(200);
    const zones = [], str = [];
    frames(synth(48000, 1.0, voice(260, amp)), 48000, (r, t) => {
      const v = tr.push(r, t); const m = mp.map(v);
      if (t > 0.2) { zones.push(m.zone); str.push(m.strength); }
    });
    const avg = str.reduce((a, b) => a + b, 0) / str.length;
    results.push({ amp, avg, fly: zones.filter((z) => z === 'fly').length / zones.length });
  }
  const spread = Math.max(...results.map((r) => r.avg)) - Math.min(...results.map((r) => r.avg));
  check('louder input at same pitch does not change control', spread < 0.03 && results.every((r) => r.fly > 0.95),
    results.map((r) => `amp ${r.amp}: strength ${r.avg.toFixed(3)}`).join(' | '));
}

// ------------------------------------------------------------ 3. noise rejection
for (const amp of [0.003, 0.02, 0.08, 0.25]) {
  const tr = new VoiceTracker(); let voiced = 0, total = 0;
  frames(synth(48000, 2.0, () => amp * (Math.random() * 2 - 1)), 48000, (r, t) => { const v = tr.push(r, t); total++; if (v.voiced) voiced++; });
  check(`white noise rejected (amp ${amp})`, voiced / total < 0.02, `${voiced}/${total} frames voiced`);
}
{ // brown-ish rumble
  let y = 0; const tr = new VoiceTracker(); let voiced = 0, total = 0;
  frames(synth(48000, 2.0, () => (y = y * 0.995 + (Math.random() * 2 - 1) * 0.02)), 48000, (r, t) => { const v = tr.push(r, t); total++; if (v.voiced) voiced++; });
  check('low-frequency rumble rejected', voiced / total < 0.03, `${voiced}/${total}`);
}
{ // hum present over background noise is still detected
  const tr = new VoiceTracker(); let ok = 0, total = 0;
  const n = (t) => 0.02 * (Math.random() * 2 - 1);
  const hum = voice(180, 0.15, { noise: 0 });
  const sig = synth(48000, 2.0, (t) => n(t) + (t > 1 ? hum(t) : 0));
  frames(sig, 48000, (r, t) => { const v = tr.push(r, t); if (t > 1.15) { total++; if (v.voiced && Math.abs(cents(v.freq, 180)) < 40) ok++; } });
  check('hum detected over steady background noise (adaptive gate)', ok / total > 0.9, `${ok}/${total}`);
}

// ------------------------------------------------------------ 4. octave errors
{
  const errs = [];
  frames(synth(48000, 0.6, voice(160, 0.2, { missingFundamental: true })), 48000, (r) => { if (r.freq) errs.push(r.freq); });
  const med = errs.sort((a, b) => a - b)[errs.length >> 1];
  check('missing-fundamental voice resolves to true pitch', Math.abs(cents(med, 160)) < 30, `median ${med?.toFixed(1)} Hz`);
}
{
  const tr = new VoiceTracker(); let t = 0;
  for (let i = 0; i < 20; i++) tr.push({ freq: 200, confidence: 0.95, rms: 0.05 }, (t += 1 / 60));
  let worst = 0;
  for (let i = 0; i < 3; i++) { const v = tr.push({ freq: 400, confidence: 0.9, rms: 0.05 }, (t += 1 / 60)); worst = Math.max(worst, Math.abs(cents(v.freq, 200))); }
  check('isolated octave-up errors are folded back', worst < 50, `max deviation ${worst.toFixed(0)} cents`);
  for (let i = 0; i < 3; i++) { const v = tr.push({ freq: 100, confidence: 0.9, rms: 0.05 }, (t += 1 / 60)); worst = Math.max(worst, Math.abs(cents(v.freq, 200))); }
  check('isolated octave-down errors are folded back', worst < 50, `max deviation ${worst.toFixed(0)} cents`);
  let last;
  for (let i = 0; i < 12; i++) last = tr.push({ freq: 400, confidence: 0.95, rms: 0.05 }, (t += 1 / 60));
  check('a sustained real octave jump is accepted', Math.abs(cents(last.freq, 400)) < 50, `${last.freq.toFixed(1)} Hz`);
}

// ------------------------------------------------------------ 5. silence, dropouts, latency
{
  const tr = new VoiceTracker(); let t = 0;
  for (let i = 0; i < 30; i++) tr.push({ freq: 220, confidence: 0.95, rms: 0.05 }, (t += 1 / 60));
  let v;
  for (let i = 0; i < 6; i++) v = tr.push({ freq: 0, confidence: 0, rms: 0.001 }, (t += 1 / 60)); // 100 ms
  check('100 ms vocal dropout tolerated (grace)', v.voiced === true);
  for (let i = 0; i < 18; i++) v = tr.push({ freq: 0, confidence: 0, rms: 0.001 }, (t += 1 / 60)); // +200 ms
  check('≈400 ms silence → falls', v.voiced === false);
}
{
  // onset latency: silence then hum, measured in signal time (window centre delay included)
  const tr = new VoiceTracker(); let onset = null;
  const hum = voice(200, 0.15);
  const sig = synth(48000, 1.2, (t) => { const h = hum(t); return t > 0.5 ? h : 0.001 * (Math.random() - 0.5); });
  frames(sig, 48000, (r, t) => { const v = tr.push(r, t); const tEnd = t + 2048 / 48000; if (onset == null && v.voiced) onset = tEnd - 0.5; });
  check('voice onset → control latency ≤ 100 ms', onset != null && onset <= 0.1, `${(onset * 1000).toFixed(0)} ms (incl. analysis window)`);
}
{
  // step from hover pitch to fly pitch: time until FLY zone
  const tr = new VoiceTracker(); const mp = new VoiceMapper(); mp.setBaselineHz(200); let flyAt = null;
  const lo = voice(200, 0.15), hi = voice(200 * Math.pow(2, 6 / 12), 0.15);
  const sig = synth(48000, 1.2, (t) => { const a = lo(t), b = hi(t); return t > 0.6 ? b : a; });
  frames(sig, 48000, (r, t) => { const m = mp.map(tr.push(r, t)); const tEnd = t + 2048 / 48000; if (tEnd > 0.6 && flyAt == null && m.zone === 'fly') flyAt = tEnd - 0.6; });
  check('pitch rise → FLY latency ≤ 100 ms', flyAt != null && flyAt <= 0.1, `${(flyAt * 1000).toFixed(0)} ms`);
}

// ------------------------------------------------------------ 6. mapping, hysteresis, baselines
{
  const mp = new VoiceMapper(); mp.setBaselineHz(200);
  const z = (semi) => mp.map({ voiced: true, semiAbs: mp.baselineSemi + semi }).zone;
  check('mapping: baseline → hover', z(0) === 'hover');
  check('mapping: +1.5 st → hover', z(1.5) === 'hover');
  check('mapping: +4 st → fly', z(4) === 'fly');
  check('mapping: −4 st → gentle descent', z(-4) === 'low');
  check('mapping: silence → silent', mp.map({ voiced: false }).zone === 'silent');
  mp.map({ voiced: true, semiAbs: mp.baselineSemi });
  let flips = 0, prev = 'hover';
  for (let i = 0; i < 200; i++) { const zz = z(2.0 + 0.3 * Math.sin(i)); if (zz !== prev) flips++; prev = zz; }
  check('hysteresis: wobble around boundary does not flicker', flips <= 1, `${flips} zone changes`);
  const s7 = mp.map({ voiced: true, semiAbs: mp.baselineSemi + 7 }).strength, s12 = mp.map({ voiced: true, semiAbs: mp.baselineSemi + 12 }).strength;
  check('mapping: ≥ +7 st = maximum ascent', s7 === 1 && s12 === 1);
  // different voices: child (300 Hz) and adult (110 Hz) both hover at their own baseline
  for (const base of [110, 300]) {
    const m2 = new VoiceMapper(); m2.setBaselineHz(base);
    const tr = new VoiceTracker(); const zs = [];
    frames(synth(48000, 0.6, voice(base, 0.15)), 48000, (r, t) => { const m = m2.map(tr.push(r, t)); if (t > 0.15) zs.push(m.zone); });
    check(`baseline ${base} Hz voice hovers at own baseline`, zs.filter((x) => x === 'hover').length / zs.length > 0.95);
  }
}

// ------------------------------------------------------------ 7. vowels ("Aaah", "Eeee", "Ooo") and spoken syllables
function vowel(f0, formants, amp = 0.15) {
  const H = Math.floor(3500 / f0);
  const w = [];
  for (let h = 1; h <= H; h++) {
    let g = 0;
    for (const [F, B] of formants) g += 1 / (1 + ((h * f0 - F) / B) ** 2);
    w.push((g / h) * 1.0);
  }
  const norm = Math.max(...w);
  let ph = 0, lastT = 0;
  return (t) => {
    ph += 2 * Math.PI * f0 * (1 + 0.004 * Math.sin(2 * Math.PI * 5 * t)) * (t - lastT); lastT = t;
    let s = 0; for (let h = 1; h <= H; h++) s += (w[h - 1] / norm) * Math.sin(h * ph);
    return amp * s * 0.5;
  };
}
const VOWELS = { 'Aaah': [[730, 90], [1090, 110], [2440, 160]], 'Eeee': [[270, 60], [2290, 120], [3010, 200]], 'Oooo': [[300, 60], [870, 90], [2240, 160]] };
for (const [name, fm] of Object.entries(VOWELS)) {
  for (const f0 of [110, 220, 330]) {
    const errs = [];
    frames(synth(48000, 0.6, vowel(f0, fm)), 48000, (r) => { if (r.freq) errs.push(Math.abs(cents(r.freq, f0))); });
    const med = errs.sort((a, b) => a - b)[errs.length >> 1] ?? 9999;
    check(`vowel “${name}” at ${f0} Hz tracked by pitch`, errs.length > 25 && med < 25, `median ${med.toFixed(1)} cents, ${errs.length}/34 frames`);
  }
}
{
  // Saying "Aaah" then "Eeee" at the SAME pitch must not change control: only pitch matters.
  const tr = new VoiceTracker(); const mp = new VoiceMapper(); mp.setBaselineHz(180);
  const a = vowel(180, VOWELS.Aaah), e = vowel(180, VOWELS.Eeee); const zones = [];
  frames(synth(48000, 1.6, (t) => { const x = a(t), y = e(t); return t < 0.8 ? x : y; }), 48000, (r, t) => { const m = mp.map(tr.push(r, t)); if (t > 0.15 && Math.abs(t - 0.8) > 0.1) zones.push(m.zone); });
  check('changing vowel at the same pitch keeps hovering', zones.every((z) => z === 'hover'), `${zones.filter((z) => z !== 'hover').length} non-hover frames`);
}
{
  // "Aah, aah, aah": 300 ms syllables with 120 ms breaths in between stay voiced (grace).
  const tr = new VoiceTracker(); let on = 0, total = 0; const a = vowel(200, VOWELS.Aaah);
  frames(synth(48000, 2.2, (t) => { const x = a(t); return (t % 0.42) < 0.3 ? x : 0.0005 * (Math.random() - 0.5); }), 48000, (r, t) => { const v = tr.push(r, t); if (t > 0.3) { total++; if (v.voiced) on++; } });
  check('repeated short syllables (“aah, aah, aah”) keep Nugget flying', on / total > 0.9, `${on}/${total} frames voiced`);
}

// ------------------------------------------------------------ 8. our own sound effects leaking into the mic
{
  const sweep = (f0, f1, dur, vib = 0, vibHz = 0) => { let ph = 0, last = 0; return (t) => { if (t > dur) return 0; const f = f0 * Math.pow(f1 / f0, t / dur) + vib * Math.sin(2 * Math.PI * vibHz * t); ph += 2 * Math.PI * f * (t - last); last = t; return Math.sin(ph) * (1 - t / dur * 0.5); }; };
  const plinkSig = (f, dur) => (t) => (t > dur ? 0 : Math.exp(-t * 16) * (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(2 * Math.PI * 4 * f * t)));
  const SFX = {
    'slide whistle': [sweep(1400, 420, 0.65, 25, 7), 0.7],
    'boing': [sweep(170, 520, 0.42, 40, 16), 0.45],
    'squeak': [sweep(900, 1650, 0.14, 60, 30), 0.18],
    'plink': [plinkSig(523, 0.28), 0.25],
    'score ding': [plinkSig(990, 0.12), 0.18],
  };
  for (const [name, [sig, dur]] of Object.entries(SFX)) {
    for (const amp of [0.05, 0.3]) {
      const tr = new VoiceTracker(); let voiced = 0;
      frames(synth(48000, 1.2, (t) => (t >= 0.2 ? amp * sig(t - 0.2) : 0) + 0.001 * (Math.random() - 0.5)), 48000, (r, t) => {
        if (Math.abs(t - 0.2) < 0.009) tr.selfNoise(t, dur + 0.05);
        if (tr.push(r, t).voiced) voiced++;
      });
      check(`own "${name}" (amp ${amp}) cannot make a silent chicken fly`, voiced === 0, `${voiced} voiced frames`);
    }
  }
  // …but a real "Aaah" that starts during an effect is still picked up quickly.
  // (In voice mode the long falling whistle is replaced by an unpitched whoosh.)
  for (const name of ['plink', 'score ding', 'boing']) {
    const [sig, dur] = SFX[name];
    const tr = new VoiceTracker(); let at = null; const a = vowel(160, VOWELS.Aaah);
    frames(synth(48000, 1.4, (t) => { const v = a(t), w = sig(t - 0.2); return (t >= 0.2 ? 0.05 * w : 0) + (t >= 0.3 ? v : 0); }), 48000, (r, t) => {
      if (Math.abs(t - 0.2) < 0.009) tr.selfNoise(t, dur + 0.05);
      const v = tr.push(r, t); if (at == null && v.voiced && t > 0.3) at = t + 2048 / 48000 - 0.3;
    });
    check(`player "Aaah" starting during our ${name} is detected`, at != null && at < 0.3, at != null ? `${(at * 1000).toFixed(0)} ms after onset` : 'never');
  }
  { // the voice-mode falling whoosh is noise: it never counts as voice
    const tr = new VoiceTracker(); let voiced = 0;
    frames(synth(48000, 1.0, (t) => 0.2 * (Math.random() * 2 - 1) * Math.exp(-t * 3)), 48000, (r, t) => { if (t < 0.02) tr.selfNoise(t, 0.65); if (tr.push(r, t).voiced) voiced++; });
    check('voice-mode falling whoosh never counts as voice', voiced === 0, `${voiced} voiced frames`);
  }
}

// ------------------------------------------------------------ 9. "Bawk bawk bawk" (the word players are told to say)
function bawks(f0, perSec, voicedMs, amp = 0.15) {
  const aw = vowel(f0, [[570, 80], [840, 90], [2410, 160]], amp);
  const period = 1 / perSec;
  return (t) => {
    const x = aw(t);
    const ph = t % period, vd = voicedMs / 1000;
    if (ph < 0.02) return amp * 0.6 * (Math.random() * 2 - 1) * (1 - ph / 0.02);            // "B" burst
    if (ph < 0.02 + vd) { const k = Math.min(1, (ph - 0.02) / 0.02, (0.02 + vd - ph) / 0.03); return x * k; } // "aw"
    if (ph < 0.05 + vd) return amp * 0.4 * (Math.random() * 2 - 1);                           // "k" release
    return 0.0005 * (Math.random() - 0.5);
  };
}
for (const [rate, ms] of [[3, 200], [3.5, 170], [2.5, 220]]) {
  const tr = new VoiceTracker(); const mp = new VoiceMapper(); mp.setBaselineHz(170);
  let hov = 0, total = 0;
  frames(synth(48000, 3, bawks(170, rate, ms)), 48000, (r, t) => { const m = mp.map(tr.push(r, t)); if (t > 0.4) { total++; if (m.zone === 'hover') hov++; } });
  check(`“bawk bawk bawk” (${rate}/s, ${ms} ms each) keeps Nugget hovering`, hov / total > 0.9, `${hov}/${total} frames hover`);
}
{
  const tr = new VoiceTracker(); const mp = new VoiceMapper(); mp.setBaselineHz(170); let fly = 0, total = 0;
  frames(synth(48000, 3, bawks(170 * Math.pow(2, 6 / 12), 3, 200)), 48000, (r, t) => { const m = mp.map(tr.push(r, t)); if (t > 0.4) { total++; if (m.zone === 'fly') fly++; } });
  check('higher “BAWK! BAWK!” climbs', fly / total > 0.9, `${fly}/${total} frames fly`);
}
{
  const tr = new VoiceTracker(); const ac = new AutoCalibrator(); let hz = 0, at = 0;
  frames(synth(48000, 4, bawks(170, 3, 200)), 48000, (r, t) => { const v = tr.push(r, t); if (!hz) { hz = ac.push(v, 1 / 60); at = t; } });
  check('auto-calibration works from “bawk bawk bawk”', hz && Math.abs(cents(hz, 170)) < 40, hz ? `${hz.toFixed(1)} Hz after ${at.toFixed(2)} s` : 'no baseline');
}
{
  const tr = new VoiceTracker(); let landed = null; const b = bawks(170, 3, 200);
  frames(synth(48000, 2, (t) => (t < 1 ? b(t) : 0.0005 * (Math.random() - 0.5))), 48000, (r, t) => { const v = tr.push(r, t); if (t > 1 && landed == null && !v.voiced) landed = t - 1; });
  check('stopping the bawks → falls within ≈0.35 s', landed != null && landed < 0.35, `${(landed * 1000).toFixed(0)} ms`);
}

report('voice engine');
