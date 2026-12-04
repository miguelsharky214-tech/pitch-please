// Microphone capture. Audio is analysed locally and never recorded,
// stored, transmitted, or routed to the speakers.
import { CONFIG } from './config.js';
import { PitchDetector } from './pitchDetector.js';

export class Microphone {
  constructor() {
    this.state = 'off';   // off | pending | on | denied | unavailable | lost
    this.stream = null; this.ctx = null;
    this.onLost = null;
    this.buf = null; this.detector = null;
    this.simulate = null; // debug: { freq, amp } or { silence: true }
  }

  get supported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia); }

  async start(ctx) {
    if (this.state === 'on' && this.stream && this.stream.active) return true;
    this.ctx = ctx;
    if (!this.supported || !window.isSecureContext) { this.state = 'unavailable'; return false; }
    this.state = 'pending';
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,   // keep game audio out of the pitch signal
          noiseSuppression: false,  // suppression can erase steady hums on some devices
          autoGainControl: false,   // stable loudness → stable adaptive noise floor
          channelCount: 1,
        },
        video: false,
      });
    } catch (e) {
      this.state = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'unavailable';
      return false;
    }
    this.connect();
    return true;
  }

  connect() {
    const c = this.ctx;
    this.source = c.createMediaStreamSource(this.stream);
    this.hp = c.createBiquadFilter(); this.hp.type = 'highpass'; this.hp.frequency.value = 55;
    this.analyser = c.createAnalyser();
    this.analyser.fftSize = CONFIG.voice.fftSize;
    this.analyser.smoothingTimeConstant = 0;
    // Some browsers only pull audio through nodes that reach the destination.
    // A zero-gain sink keeps the graph alive WITHOUT any microphone audio reaching the speakers.
    this.sink = c.createGain(); this.sink.gain.value = 0;
    this.source.connect(this.hp).connect(this.analyser).connect(this.sink).connect(c.destination);
    this.buf = new Float32Array(this.analyser.fftSize);
    this.detector = new PitchDetector({ sampleRate: c.sampleRate, bufferSize: this.analyser.fftSize, minHz: CONFIG.voice.minHz, maxHz: CONFIG.voice.maxHz, threshold: CONFIG.voice.yinThreshold });
    this.state = 'on';
    for (const tr of this.stream.getAudioTracks()) {
      tr.onended = () => this.lost();
      tr.onmute = () => { this.muted = true; };
      tr.onunmute = () => { this.muted = false; };
    }
  }

  lost() {
    if (this.state !== 'on') return;
    this.state = 'lost';
    this.onLost?.();
  }

  /** Analyse the latest block. Returns detector result (reused object). */
  read() {
    if (this.simulate) return this.simFrame();
    if (this.state !== 'on' || !this.analyser) return null;
    if (this.stream && !this.stream.active) { this.lost(); return null; }
    this.analyser.getFloatTimeDomainData(this.buf);
    return this.detector.detect(this.buf);
  }

  simFrame() {
    const s = this.simulate;
    this._sim = this._sim || { freq: 0, confidence: 0, rms: 0 };
    if (s.dropout) return null;
    if (s.silence) { this._sim.freq = 0; this._sim.confidence = 0.1; this._sim.rms = 0.001; }
    else { this._sim.freq = s.freq; this._sim.confidence = 0.97; this._sim.rms = s.amp ?? 0.05; }
    return this._sim;
  }

  stop() {
    try { this.source?.disconnect(); this.hp?.disconnect(); this.analyser?.disconnect(); this.sink?.disconnect(); } catch (e) {}
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null; this.analyser = null;
    if (this.state !== 'denied' && this.state !== 'unavailable') this.state = 'off';
  }
}
