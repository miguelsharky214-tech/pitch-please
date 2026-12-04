// YIN fundamental-frequency detector (de Cheveigné & Kawahara, 2002).
// Pure module: no DOM, no Web Audio — runs in browsers, workers and Node tests.

export class PitchDetector {
  /**
   * @param {object} o
   * @param {number} o.sampleRate  input sample rate
   * @param {number} o.bufferSize  input buffer length (e.g. 2048)
   * @param {number} [o.minHz=65]  @param {number} [o.maxHz=1000]
   * @param {number} [o.threshold=0.15] YIN absolute threshold
   */
  constructor({ sampleRate, bufferSize, minHz = 65, maxHz = 1000, threshold = 0.15 }) {
    this.inRate = sampleRate;
    // Decimate high sample rates by 2: halves the cost, 1 kHz max pitch is far below Nyquist.
    this.decim = sampleRate > 32000 ? 2 : 1;
    this.rate = sampleRate / this.decim;
    this.n = Math.floor(bufferSize / this.decim);
    this.tauMin = Math.max(2, Math.floor(this.rate / maxHz));
    this.tauMax = Math.min(Math.ceil(this.rate / minHz) + 2, Math.floor(this.n / 2));
    this.w = this.n - this.tauMax;
    this.minHz = minHz; this.maxHz = maxHz;
    this.threshold = threshold;
    this.x = new Float32Array(this.n);
    this.d = new Float32Array(this.tauMax + 1);
    this.result = { freq: 0, confidence: 0, rms: 0, cmnd: 1 };
  }

  /** Analyse one block. Returns a reused result object {freq, confidence, rms}. */
  detect(buf) {
    const { x, d, n, decim, w, tauMin, tauMax } = this;
    const r = this.result;

    // RMS of raw input + DC removal + decimation with a small low-pass.
    let sum = 0, sq = 0;
    for (let i = 0; i < buf.length; i++) { sum += buf[i]; sq += buf[i] * buf[i]; }
    const mean = sum / buf.length;
    r.rms = Math.sqrt(Math.max(0, sq / buf.length - mean * mean));
    if (decim === 2) {
      const L = buf.length;
      for (let i = 0; i < n; i++) {
        const j = i * 2;
        const a = buf[j > 0 ? j - 1 : 0], b = buf[j], c = buf[j + 1 < L ? j + 1 : j], e = buf[j + 2 < L ? j + 2 : j];
        x[i] = (a + 3 * b + 3 * c + e) * 0.125 - mean;
      }
    } else {
      for (let i = 0; i < n; i++) x[i] = buf[i] - mean;
    }

    if (r.rms < 1e-5) { r.freq = 0; r.confidence = 0; r.cmnd = 1; return r; }

    // Difference function d(tau) — the O(W·tauMax) hot loop.
    d[0] = 0;
    for (let tau = 1; tau <= tauMax; tau++) {
      let s = 0;
      for (let j = 0; j < w; j++) { const v = x[j] - x[j + tau]; s += v * v; }
      d[tau] = s;
    }
    // Cumulative mean normalised difference.
    let run = 0;
    d[0] = 1;
    for (let tau = 1; tau <= tauMax; tau++) {
      run += d[tau];
      d[tau] = run > 0 ? (d[tau] * tau) / run : 1;
    }

    // Absolute threshold: first dip below threshold, then walk to its minimum.
    let tau = -1;
    for (let t = tauMin; t < tauMax; t++) {
      if (d[t] < this.threshold) {
        while (t + 1 < tauMax && d[t + 1] < d[t]) t++;
        tau = t; break;
      }
    }
    if (tau < 0) { // no clear dip: take global minimum (low confidence)
      let best = 1e9;
      for (let t = tauMin; t < tauMax; t++) if (d[t] < best) { best = d[t]; tau = t; }
    }

    // Refine: bright vowels ("Eeee") put strong upper harmonics on top of the
    // fundamental, which carves narrow secondary dips a few samples away from the
    // true period. Take the deepest dip within ±6 % of the first candidate.
    if (tau > 0) {
      const lo = Math.max(tauMin, Math.floor(tau * 0.94)), hi = Math.min(tauMax - 1, Math.ceil(tau * 1.06));
      for (let t = lo; t <= hi; t++) if (d[t] < d[tau]) tau = t;
    }

    // Parabolic interpolation for sub-sample accuracy.
    let betterTau = tau;
    if (tau > 1 && tau < tauMax) {
      const s0 = d[tau - 1], s1 = d[tau], s2 = d[tau + 1];
      const den = 2 * (2 * s1 - s2 - s0);
      if (den !== 0) betterTau = tau + (s2 - s0) / den;
    }
    const f = this.rate / betterTau;
    r.cmnd = d[tau];
    r.confidence = Math.max(0, Math.min(1, 1 - d[tau]));
    r.freq = f >= this.minHz * 0.97 && f <= this.maxHz * 1.03 ? f : 0;
    if (!r.freq) r.confidence = 0;
    return r;
  }
}

export const semitones = (f, base) => 12 * Math.log2(f / base);
