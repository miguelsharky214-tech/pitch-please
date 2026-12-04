// Bootstrap: wiring of DOM, input, audio and the game loop.
import { Store } from './storage.js';
import { UI } from './ui.js';
import { Sprites } from './sprites.js';
import { AudioEngine } from './audio.js';
import { Music } from './music.js';
import { Microphone } from './microphone.js';
import { Game } from './game.js';
import { setDims } from './obstacles.js';
import { shareResult } from './sharing.js';

Store.load();
const ui = new UI();
const sprites = new Sprites();
const audio = new AudioEngine();
const mic = new Microphone();
const params = new URLSearchParams(location.search);
const debug = params.get('debug') === '1';

// Music is created lazily (AudioContext needs a user gesture); calls before that are remembered.
const music = {
  real: null, state: 'off', voiceSafe: false, score: 0,
  ensure() {
    if (!this.real && audio.ctx) {
      this.real = new Music(audio.ctx, audio.musicBus, audio.noise);
      this.real.voiceSafe = this.voiceSafe; this.real.setIntensity(this.score);
      if (this.state !== 'off') this.real.play(this.state);
    }
    return this.real;
  },
  play(s) { this.state = s; this.ensure()?.play(s); },
  setIntensity(sc) { this.score = sc; this.real?.setIntensity(sc); },
  interrupt(t) { this.real?.interrupt(t); },
  gameOverPhrase() { this.real?.gameOverPhrase(); },
};
Object.defineProperty(music, 'voiceSafe', {
  get() { return this._vs || false; },
  set(v) { this._vs = v; if (this.real) this.real.voiceSafe = v; },
});
const origInit = audio.init.bind(audio);
audio.init = () => { const c = origInit(); music.ensure(); return c; };

const canvas = document.getElementById('game');
let game;

async function boot() {
  await sprites.load('./');
  if (sprites.atlas) setDims(sprites.anims);
  game = new Game({ canvas, ui, sprites, audio, music, mic, debug });
  window.__game = game; // handy for tests/debugging
  applySettings();
  game.updateMenuBest();
  music.play('menu');
  requestAnimationFrame(loop);
  // backgrounds need their images; rebuild tiles once everything is in
  sprites.jobs?.then(() => game.resize());
  document.fonts?.load("700 40px 'Fredoka'").then(() => { game.renderer.meterCache = null; });
  if (debug) import('./debug.js').then((m) => m.attachDebug(game)).catch((e) => console.warn(e));
}

function loop(ts) { game.frame(ts); requestAnimationFrame(loop); }

function applySettings() {
  const s = Store.data.settings;
  audio.setMusic(s.music); audio.setSfx(s.sfx);
  ui.setToggle('btnMusic', s.music, 'Music');
  ui.setToggle('btnSfx', s.sfx, 'Effects');
  ui.setToggle('btnSound', s.music || s.sfx);
  ui.setSensitivity(s.sensitivity);
}

// ---------------------------------------------------------------- buttons
ui.on('btnPlay', () => game.playVoice());
ui.on('btnTouch', () => game.playTouch());
ui.on('btnCalibrate', () => game.openCalibration('menu'));
ui.on('btnSound', () => {
  const s = Store.data.settings;
  const on = !(s.music || s.sfx);
  s.music = on; s.sfx = on; Store.save(); audio.init(); applySettings();
});
ui.on('btnPause', () => game.pause());
ui.on('btnResume', () => game.resume());
ui.on('btnRestart', () => game.restart());
ui.on('btnRecal', () => game.openCalibration('pause'));
ui.on('btnMusic', () => { const s = Store.data.settings; s.music = !s.music; Store.save(); applySettings(); });
ui.on('btnSfx', () => { const s = Store.data.settings; s.sfx = !s.sfx; Store.save(); applySettings(); });
// Switch input mode (pause menu, game-over screen, touch start prompt). A switch starts a fresh run.
const switchMode = () => {
  if (game.mode === 'voice') { game.mic.stop(); game.playTouch(); } // mic off → touch mode, mic released
  else game.playVoice();
};
ui.on('btnMic', switchMode);
ui.on('btnSwitchMode', switchMode);
ui.on('promptMic', () => game.playVoice());
ui.on('btnHome', () => game.goHome());
ui.on('btnAgain', () => game.restart());
ui.on('btnGoHome', () => game.goHome());
ui.on('btnShare', () => { audio.init(); audio.click(); shareResult(game.lastResult, sprites, ui); });
ui.on('btnMicRetry', () => game.playVoice());
ui.on('btnMicTouch', () => game.playTouch());
ui.on('promptTouch', () => game.playTouch());
ui.on('calSkip', () => {
  if (game.calFrom === 'pause') { game.closeCalibration(); }
  else { game.mic.stop(); game.goHome(); }
});
document.querySelectorAll('[data-sens]').forEach((b) => {
  b.addEventListener('pointerdown', (e) => e.stopPropagation());
  b.addEventListener('click', () => {
    Store.data.settings.sensitivity = b.dataset.sens; Store.save();
    game.mapper.setSensitivity(b.dataset.sens); ui.setSensitivity(b.dataset.sens);
  });
});

// ---------------------------------------------------------------- touch input
const pointers = new Set();
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  audio.init();
  if (game.mode !== 'touch' || !(game.state === 'ready' || game.state === 'playing')) return;
  pointers.add(e.pointerId);
  game.hold.ascend = pointers.size;
  if (game.state === 'ready') game.takeoff();
});
const up = (e) => { pointers.delete(e.pointerId); if (game) game.hold.ascend = pointers.size; };
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
canvas.addEventListener('pointerleave', up);
const hb = document.getElementById('btnHover');
hb.addEventListener('pointerdown', (e) => {
  e.preventDefault(); e.stopPropagation();
  game.hold.hover = true; hb.classList.add('active');
  if (game.state === 'ready' && game.mode === 'touch') game.takeoff();
});
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) hb.addEventListener(ev, () => { game.hold.hover = false; hb.classList.remove('active'); });
document.addEventListener('contextmenu', (e) => e.preventDefault());
// Any user gesture (re)starts audio: browsers may create or leave the AudioContext suspended,
// and some (Safari, some Windows device switches) interrupt it later.
const wake = () => { audio.init(); music.ensure(); };
document.addEventListener('pointerdown', wake, true);
document.addEventListener('keydown', wake, true);
document.addEventListener('touchend', wake, true);

// ---------------------------------------------------------------- keyboard
window.addEventListener('keydown', (e) => {
  if (!game) return;
  const k = e.code;
  if (k === 'Space' || k === 'ArrowUp') {
    e.preventDefault();
    if (game.state === 'menu' && !e.repeat) { game.playTouch(); return; }
    if (game.mode === 'touch') { game.hold.keyAscend = true; if (game.state === 'ready') game.takeoff(); }
  } else if (k === 'ArrowRight') {
    e.preventDefault();
    if (game.mode === 'touch') { game.hold.keyHover = true; if (game.state === 'ready') game.takeoff(); }
  } else if (k === 'Escape' || k === 'KeyP') {
    if (game.state === 'paused') game.resume(); else game.pause();
  } else if (k === 'Enter' && !e.repeat) {
    if (game.state === 'gameover') game.restart();
    else if (game.state === 'menu') game.playVoice();
    else if (game.state === 'paused') game.resume();
  }
});
window.addEventListener('keyup', (e) => {
  if (!game) return;
  if (e.code === 'Space' || e.code === 'ArrowUp') game.hold.keyAscend = false;
  if (e.code === 'ArrowRight') game.hold.keyHover = false;
});

// ---------------------------------------------------------------- lifecycle
let rz = 0;
const tooFlat = window.matchMedia('(orientation: landscape) and (max-height: 500px) and (pointer: coarse)');
const onResize = () => {
  cancelAnimationFrame(rz);
  rz = requestAnimationFrame(() => {
    if (!game) return;
    game.resize();
    if (tooFlat.matches) game.pause('Turn your phone upright to keep flying.');
  });
};
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', onResize);
window.visualViewport?.addEventListener('resize', onResize);
document.addEventListener('visibilitychange', () => {
  if (!game) return;
  if (document.hidden) { game.pause('Paused while you were away.'); audio.suspend(); }
  else audio.resume();
});
window.addEventListener('pagehide', () => mic.stop());
mic.onLost = () => {
  if (game && game.mode === 'voice' && ['ready', 'playing', 'paused', 'calibrate'].includes(game.state)) game.showMicError();
};
window.addEventListener('blur', () => { if (game) { pointers.clear(); game.hold.ascend = 0; game.hold.keyAscend = false; game.hold.keyHover = false; } });

boot();
