// Game controller: state machine, fixed-timestep simulation, events.
import { CONFIG, COMIC } from './config.js';
import { FlightBody, CMD, voiceToCmd } from './physics.js';
import { ObstacleField, gateGeometry, clearance, setDims } from './obstacles.js';
import { paramsFor, levelIndex } from './difficulty.js';
import { VoiceTracker } from './voiceTracker.js';
import { VoiceMapper, AutoCalibrator, ManualCalibrator } from './calibration.js';
import { Nugget } from './player.js';
import { Particles } from './particles.js';
import { Background } from './background.js';
import { Renderer } from './renderer.js';
import { Store } from './storage.js';
import { rankFor, checkUnlock, gameOverMessage } from './achievements.js';
import { RNG } from './rng.js';

export class Game {
  constructor({ canvas, ui, sprites, audio, music, mic, debug }) {
    Object.assign(this, { canvas, ui, sp: sprites, audio, music, mic, debugMode: !!debug });
    this.renderer = new Renderer(canvas, sprites);
    this.bg = new Background(sprites);
    this.particles = new Particles(); this.particles.sprites = sprites;
    this.nugget = new Nugget(sprites);
    this.body = new FlightBody();
    const seedParam = Number(new URLSearchParams(location.search).get('seed'));
    this.rng = new RNG(seedParam || (Date.now() & 0xffffffff));
    this.fixedSeed = seedParam || 0;
    this.field = new ObstacleField(this.rng);
    this.tracker = new VoiceTracker();
    this.mapper = new VoiceMapper();
    this.autoCal = new AutoCalibrator();
    this.manualCal = new ManualCalibrator();
    this.state = 'menu';
    this.mode = 'voice';
    this.sessionCalibrated = false;
    this.hold = { ascend: 0, hover: false, keyAscend: false, keyHover: false };
    this.comics = []; this.comicCool = 0; this.comicTypeCool = {};
    this.time = 0; this.acc = 0; this.last = 0;
    this.scorePulse = 0; this.notePulse = 0; this.shake = 0;
    this.quality = 1; this.frameTimes = []; this.qualityChecked = false;
    this.voice = this.tracker.out; this.mapped = this.mapper.out;
    this.invincible = false; this.showShapes = false;
    this.score = 0; this.notes = 0;
    this.mapper.setSensitivity(Store.data.settings.sensitivity);
    const cal = Store.data.calibration;
    if (cal) { this.mapper.setBaselineHz(cal.baselineHz); if (cal.manual) this.mapper.setCustom(cal); }
    audio.onSfx = (d) => this.tracker.selfNoise(this.time, d + 0.05);
    if (sprites.atlas) setDims(sprites.anims);
    this.resize();
  }

  // ------------------------------------------------------------ layout
  resize() {
    const C = CONFIG.layout;
    const vw = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const vh = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, this.quality < 1 ? C.lowPerfDpr : C.maxDpr);
    const playW = Math.min(vw, Math.max(vh * C.maxPlayAspect, 340)); // never narrower than a small phone
    const probe = getComputedStyle(document.documentElement);
    const sat = parseFloat(probe.getPropertyValue('--sat-px')) || safeArea('top');
    const sab = safeArea('bottom'), sal = safeArea('left');
    const floorY = Math.round(vh * (1 - C.groundFrac) - sab * 0.5);
    const L = {
      vw, vh, dpr, playW, playX0: (vw - playW) / 2, floorY, Hp: floorY,
      chickenX: (vw - playW) / 2 + playW * CONFIG.chicken.xFrac,
      chickenW: playW * CONFIG.chicken.widthU, sat, sab, sal,
    };
    L.r = L.chickenW * CONFIG.chicken.hitRadiusOfWidth;
    this.L = L;
    this.renderer.resize(L);
    this.bg.resize(L);
    this.bg.quality = this.quality;
  }

  // ------------------------------------------------------------ flow
  /** PLAY pressed in voice mode (default). */
  async playVoice() {
    this.audio.init();
    this.audio.cluck();
    this.mode = 'voice';
    this.startRun('voice');
    this.ui.prompt('Allow the microphone…', null, 'Nugget needs to hear you.', true);
    const ok = await this.mic.start(this.audio.ctx);
    if (this.state !== 'ready' || this.mode !== 'voice') return; // player switched to touch meanwhile
    if (!ok) { this.showMicError(); return; }
    this.tracker.reset();
    this.audio.setVoiceMode(true); this.music.voiceSafe = true;
    this.ui.prompt('Say “Bawk”!', this.sessionCalibrated ? null : 0, '', false);
    this.readyT = 0;
  }

  playTouch() {
    this.audio.init();
    if (this.mode === 'voice') this.mic.stop();
    this.mode = 'touch';
    this.audio.setVoiceMode(false); this.music.voiceSafe = false;
    this.audio.cluck();
    this.startRun('touch');
    this.ui.prompt('Tap & hold to fly!', null, 'Release to fall.', false, true);
  }

  restart() {
    this.audio.init();
    this.audio.eggPop();
    if (this.mode === 'voice' && this.mic.state !== 'on') { this.playVoice(); return; }
    this.startRun(this.mode);
    if (this.mode === 'voice') this.ui.prompt('Say “Bawk”!', null, '', false);
    else this.ui.prompt('Tap & hold to fly!', null, '', false, true);
  }

  startRun(mode) {
    this.mode = mode;
    this.ui.only(null);
    this.ui.hud(true, mode === 'touch');
    this.state = 'ready';
    this.readyT = 0;
    if (!this.fixedSeed) this.rng.seed((Math.random() * 2 ** 31) | 0); else this.rng.seed(this.fixedSeed);
    this.score = 0; this.notes = 0; this.streak = 0; this.maxStreak = 0; this.nearMisses = 0;
    this.runT = 0; this.speed = paramsFor(0).speed; this.passedBest = false;
    this.prevBest = this.best();
    this.body.reset(CONFIG.chicken.startV);
    this.nugget.reset(); this.nugget.set('hover');
    this.particles.clear(); this.comics.length = 0;
    this.field.start(CONFIG.chicken.startV, this.speed);
    this.autoCal.reset();
    this.hold.ascend = 0; this.hold.hover = false;
    this.deathT = 0; this.silentFor = 0; this.hoverFor = 0; this.lastZone = 'silent';
    this.music.play('game'); this.music.setIntensity(0);
    this.audio.setVoiceMode(mode === 'voice'); this.music.voiceSafe = mode === 'voice';
    this.resumeGrace = 0;
  }

  takeoff() {
    this.state = 'playing';
    this.ui.prompt(null);
    this.audio.boing();
    this.comic(this.mode === 'voice' ? 'Let\'s fly!' : 'Wheee!', 0.6, 'go', true);
  }

  best() { return this.mode === 'voice' ? Store.data.stats.bestVoice : Store.data.stats.bestTouch; }

  goHome() {
    this.state = 'menu';
    this.mic.stop();           // release the microphone when leaving the game
    this.audio.setVoiceMode(false); this.music.voiceSafe = false;
    this.music.play('menu');
    this.ui.only('menu'); this.ui.hud(false); this.ui.prompt(null);
    this.nugget.reset();
    this.updateMenuBest();
  }
  updateMenuBest() {
    const s = Store.data.stats;
    this.ui.el.menuBest.textContent = s.bestVoice || s.bestTouch ? `Best — Voice: ${s.bestVoice}  ·  Touch: ${s.bestTouch}` : '';
  }

  pause(reason = '') {
    if (this.state !== 'playing' && this.state !== 'ready') return;
    this.prevState = this.state;
    this.state = 'paused';
    this.ui.el.pauseReason.textContent = reason;
    this.ui.modeButton(this.ui.el.btnMic, this.mode, 'Switch to microphone', 'Switch to touch');
    this.ui.only('pause');
    this.hold.ascend = 0; this.hold.hover = false;
  }
  resume() {
    if (this.state !== 'paused') return;
    this.ui.only(null);
    this.state = this.prevState || 'playing';
    if (this.state === 'playing') { this.resumeGrace = 0.9; this.comic('Go!', 0.5, 'go', true); }
    this.audio.resume();
  }

  showMicError() {
    const st = this.mic.state;
    this.ui.el.micErrText.textContent = st === 'denied'
      ? 'Microphone permission was blocked. Allow it in your browser settings, or fly with your finger.'
      : st === 'lost' ? 'The microphone disconnected.' : 'No microphone found (or this page is not on HTTPS). You can still fly with your finger.';
    this.state = 'micerror';
    this.ui.prompt(null); this.ui.hud(false);
    this.ui.only('micError');
  }

  // manual calibration (menu → Calibrate, pause → Recalibrate)
  async openCalibration(from) {
    this.audio.init();
    this.calFrom = from;
    this.ui.only('manualCal');
    this.ui.setSensitivity(this.mapper.sensName);
    this.ui.manual(1, 'Say a comfortable “Baaawk”.', 0, 'Waiting for the microphone…');
    const ok = await this.mic.start(this.audio.ctx);
    if (!ok) { this.showMicError(); return; }
    this.mode = 'voice';
    this.audio.setVoiceMode(true); this.music.voiceSafe = true;
    this.tracker.reset(); this.manualCal.reset();
    this.prevStateCal = this.state;
    this.state = 'calibrate';
    this.calDoneT = 0;
  }
  closeCalibration() {
    this.ui.only(null);
    if (this.calFrom === 'pause') { this.state = 'paused'; this.prevState = this.prevStateCal === 'paused' ? this.prevState : 'playing'; this.ui.only('pause'); }
    else this.playVoice();
  }

  // ------------------------------------------------------------ loop
  frame(ts) {
    const now = ts / 1000;
    let dt = this.last ? now - this.last : 1 / 60;
    this.last = now;
    if (dt > 0.1) dt = 0.1;
    this.perf(dt);
    this.time += dt;

    this.readVoice(dt);
    this.updateFrame(dt);
    if (this.state === 'playing' || this.state === 'ready' || this.state === 'dying') {
      this.acc += dt;
      const S = CONFIG.physics.simDt;
      let n = 0;
      const live = (st) => st === 'playing' || st === 'ready' || st === 'dying';
      while (this.acc >= S && n++ < 12 && live(this.state)) { this.sim(S); this.acc -= S; }
      if (!live(this.state)) this.acc = 0;
    }
    this.render();
    this.debugHook?.(dt);
  }

  readVoice(dt) {
    if (this.mode !== 'voice' || !['ready', 'playing', 'calibrate', 'paused'].includes(this.state)) { this.voice.voiced = false; this.mapped.zone = 'silent'; return; }
    const fr = this.mic.read();
    if (fr) this.voice = this.tracker.push(fr, this.time);
    else if (this.mic.simulate?.dropout) this.voice = this.tracker.push({ freq: 0, confidence: 0, rms: 0 }, this.time);
    this.mapped = this.mapper.map(this.voice);
  }

  /** Per-frame (variable dt) updates: UI prompts, calibration, effects. */
  updateFrame(dt) {
    const st = this.state;
    if (st === 'ready' && this.mode === 'voice' && this.mic.state === 'on') {
      this.readyT += dt;
      if (!this.sessionCalibrated) {
        const hz = this.autoCal.push(this.voice, dt);
        const hint = this.readyT > CONFIG.calibration.autoHintAfter ? 'Try one long “Baaaawk”.' : '“Bawk bawk bawk” at a comfortable pitch.';
        this.ui.prompt(this.voice.voiced ? 'Keep going… bawk bawk!' : 'Say “Bawk”!', this.autoCal.progress(), hint, this.readyT > CONFIG.calibration.autoHintAfter);
        if (hz) {
          this.mapper.setBaselineHz(hz);
          Store.data.calibration = { ...(Store.data.calibration?.manual ? Store.data.calibration : {}), baselineHz: hz, manual: !!Store.data.calibration?.manual };
          Store.save();
          this.sessionCalibrated = true;
          this.takeoff();
          this.comic('Perfect!', 0.6, 'go', true);
        }
      } else if (this.voice.voiced) this.takeoff();
      else this.ui.prompt('Say “Bawk”!', null, this.readyT > 4 ? 'Say “Bawk” to start flying.' : '', this.readyT > 4);
    }
    if (st === 'calibrate') this.updateManualCal(dt);

    // comic text life
    for (let i = this.comics.length - 1; i >= 0; i--) {
      const m = this.comics[i]; m.t += dt; if (m.t >= m.life) this.comics.splice(i, 1);
    }
    this.comicCool -= dt;
    this.scorePulse = Math.max(0, this.scorePulse - dt * 2.5);
    this.notePulse = Math.max(0, this.notePulse - dt * 3);
    this.shake = Math.max(0, this.shake - dt * 3);

    // visuals in menu / calibration
    const speedPx = st === 'playing' ? this.speed * this.L.playW : st === 'dying' ? 0 : this.L.playW * 0.12;
    if (st !== 'paused') {
      this.bg.update(dt, speedPx, st === 'menu' ? 0 : this.score);
      this.particles.update(dt, st === 'playing' ? speedPx * dt : 0);
    }
    if (st === 'menu' || st === 'calibrate' || st === 'micerror') {
      const z = st === 'calibrate' ? this.mapped.zone : 'idle';
      this.nugget.want(st === 'menu' || st === 'micerror' ? 'idle' : z === 'fly' ? 'ascend' : this.voice.voiced ? 'hover' : 'idle');
      this.nugget.update(dt, { vy: 0 });
    }
    if (st === 'gameover') {
      if (this.celebrate) {
        if (this.nugget.state !== 'hover') this.nugget.set('hover');
        if (this.nugget.victoryT < 0.05) { this.nugget.victoryT = 0.9; if (Math.random() < 0.5) this.particles.spawn('note', this.L.vw / 2, this.L.floorY - this.L.chickenW * 1.4, { vx: (Math.random() - 0.5) * 100, vy: -90, g: 40, life: 1.2, size: 20 }); }
      }
      this.nugget.update(dt, { vy: 0 });
    }
  }

  updateManualCal(dt) {
    const mc = this.manualCal;
    const res = mc.push(this.voice, dt);
    const hints = {
      1: this.voice.voiced ? 'Nice — keep bawking…' : 'A long “Baaawk” or “bawk bawk bawk” works best.',
      2: this.voice.voiced ? 'Higher… keep going!' : 'Like a startled chicken: “BAWK?!”',
    };
    if (mc.step === 1) this.ui.manual(1, 'Say a comfortable “Baaawk”.', mc.progress(), mc.timedOut() ? 'A little louder, closer to the mic.' : hints[1]);
    else if (mc.step === 2) this.ui.manual(2, 'Now a higher “BAWK!”', mc.progress(), mc.timedOut() ? 'A few notes higher than your first “Bawk”.' : hints[2]);
    if (res && !this.calSaved) {
      this.calSaved = true;
      this.mapper.setBaselineHz(res.baselineHz);
      this.mapper.setCustom(res);
      Store.data.calibration = { ...res, manual: true }; Store.save();
      this.sessionCalibrated = true;
      this.ui.manual(3, "Perfect. Let's fly!", 1, '');
      this.audio.jingle();
      this.calDoneT = 0;
    }
    if (mc.step === 3) {
      this.calDoneT += dt;
      if (this.calDoneT > 1.1) { this.calSaved = false; this.closeCalibration(); }
    } else this.calSaved = false;
  }

  // ------------------------------------------------------------ simulation
  command() {
    if (this.resumeGrace > 0) return [CMD.HOVER, 0];
    if (this.mode === 'touch') {
      if (this.hold.ascend > 0 || this.hold.keyAscend) return [CMD.FLY, 0.74];
      if (this.hold.hover || this.hold.keyHover) return [CMD.HOVER, 0];
      return [CMD.FALL, 0];
    }
    return [voiceToCmd(this.mapped), this.mapped.strength];
  }

  sim(dt) {
    const L = this.L, st = this.state;
    if (st === 'ready') {
      // hover-locked practice: Nugget waits for the player
      const bob = Math.sin(this.time * 2.2) * 0.004;
      this.body.y += (CONFIG.chicken.startV + bob - this.body.y) * Math.min(1, dt * 4);
      this.body.vy = 0;
      const z = this.mode === 'voice' ? this.mapped.zone : 'hover';
      this.nugget.want(this.voice.voiced && z === 'fly' && this.sessionCalibrated ? 'ascend' : 'hover');
      this.nugget.update(dt, { vy: 0 });
      return;
    }
    if (st === 'dying') { this.simDeath(dt); return; }
    if (st !== 'playing') return;

    this.runT += dt;
    if (this.resumeGrace > 0) this.resumeGrace -= dt;
    const target = paramsFor(this.score).speed;
    this.speed += (target - this.speed) * Math.min(1, dt * 0.5);
    const du = this.resumeGrace > 0 ? 0 : this.speed * dt;
    this.field.advance(du);
    this.field.fill((L.vw - L.chickenX) / L.playW + 0.6);

    const [cmd, strength] = this.command();
    const rV = L.r / L.Hp;
    const hitCeil = this.body.step(cmd, strength, dt, (L.sat + 58 + L.r * 0.6) / L.Hp); // stay below the HUD
    if (hitCeil && this.comicCool < 0) this.comic('Ow!', 0.4, 'ceil');
    this.reactToInput(cmd, strength, dt);

    const cx = L.chickenX, cy = this.body.y * L.Hp;
    // ---- ground ----
    const practice = this.field.gates.length && this.field.gates[0].x > 0.55;
    if (cy + L.r >= L.floorY) {
      if (practice || this.invincible) {
        this.body.y = (L.floorY - L.r) / L.Hp; this.body.vy = -0.42;
        this.audio.boing();
        this.comic(this.mode === 'voice' ? 'Say Bawk!' : 'Hold to fly!', 0.5, 'practice', true);
        this.particles.burst('puff', cx, L.floorY, 3, () => ({ vx: (Math.random() - 0.5) * 60, vy: -20, life: 0.5, size: 10 }));
      } else { this.die('ground'); return; }
    }

    // ---- gates ----
    const rU = L.r / L.playW;
    for (const g of this.field.gates) {
      if (g.x > g.w / 2 + rU + 0.6) break;
      if (!g.scored && g.x + g.w / 2 < -rU) this.passGate(g);
      if (Math.abs(g.x) < g.w / 2 + rU + 0.45) {
        const geo = gateGeometry(g, this.runT, L);
        const d = clearance(geo, cx, cy, L.r);
        if (Math.abs(g.x) < g.w / 2 + rU) g.nearMin = Math.min(g.nearMin, d);
        if (d < 0 && !this.invincible) { g.hitFlash = 0.6; this.die('gate', g); return; }
      }
      if (g.hitFlash > 0) g.hitFlash -= dt;
    }

    // ---- notes ----
    const pickR = L.r + L.playW * 0.04;
    for (const n of this.field.notes) {
      if (n.taken || n.x > 0.3) continue;
      if (n.x < -0.2) { if (!n.missed) { n.missed = true; this.streak = 0; } continue; }
      const nx = cx + n.x * L.playW, ny = n.y * L.Hp;
      if ((nx - cx) ** 2 + (ny - cy) ** 2 < pickR * pickR) this.collect(n, nx, ny);
    }

    this.nugget.update(dt, { vy: this.body.vy });
    this.music.setIntensity(this.score);
  }

  reactToInput(cmd, strength, dt) {
    const n = this.nugget;
    if (cmd === CMD.FALL) {
      this.silentFor += dt; this.hoverFor = 0;
      n.want(this.silentFor > 0.25 && this.body.vy > 0.12 ? 'fall' : 'hover');
      if (this.silentFor > 0.75 && this.body.vy > 0.3) {
        this.comic(COMIC.fall[0], 0.5, 'fall');
        this.audio.slide(); // safe in voice mode: our own sounds can never START a hum (tracker.blockOnset)
      }
    } else if (cmd === CMD.HOVER || cmd === CMD.LOW) {
      if (this.lastZone === 'fall' && this.silentFor > 0.6) this.audio.flutter();
      this.silentFor = 0; this.hoverFor += dt;
      n.want('hover');
      if (this.hoverFor > 1.3) this.comic(COMIC.low[0], 0.35, 'low');
      if (this.hoverFor > 2.5 && Math.random() < dt * 0.4) this.audio.flutter();
    } else {
      if (this.silentFor > 0.35) this.audio.boing();
      this.silentFor = 0; this.hoverFor = 0;
      if (strength > 0.8) {
        if (n.state !== 'high') { this.comic(COMIC.high[0], 1, 'high'); this.audio.squeak(); }
        n.want('high');
        if (Math.random() < dt * 6) this.particles.feathers(this.L.chickenX - this.L.chickenW * 0.3, this.body.y * this.L.Hp, 1, 0.4);
      } else if (strength > 0.3) { n.want('ascend'); this.comic(COMIC.ascend[0], 0.6 + strength * 0.4, 'ascend'); }
      else n.want('ascendLow');
    }
    this.lastZone = cmd;
  }

  passGate(g) {
    g.scored = true;
    this.score++;
    this.scorePulse = 1;
    if (this.score % 10 !== 0) this.audio.score(this.score);
    const L = this.L;
    // near miss
    if (g.nearMin < L.r * CONFIG.world.nearMissPx && g.nearMin >= 0) {
      this.nearMisses++;
      this.nugget.nearT = 0.35;
      this.comic(COMIC.near[0], 0.8, 'near', true);
      this.audio.chirp();
      this.particles.spawn('sweat', L.chickenX + L.chickenW * 0.3, this.body.y * L.Hp - L.chickenW * 0.4, { vx: 40, vy: -60, g: 300, life: 0.7, size: 7 });
    }
    const un = checkUnlock(this.score);
    if (un && un.fresh) this.ui.toast(un.title);
    if (this.score % 10 === 0) this.milestone();
    if (!this.passedBest && this.prevBest > 0 && this.score > this.prevBest) {
      this.passedBest = true;
      this.comic(COMIC.legend[0], 1, 'legend', true);
      this.particles.confetti(L.vw / 2, L.sat + 40, 30);
    }
    const prevLevel = levelIndex(this.score - 1), lv = levelIndex(this.score);
    if (lv !== prevLevel) this.ui.toast(CONFIG.levels[lv].name, 'LEVEL ' + (lv + 1));
  }

  milestone() {
    const L = this.L;
    this.nugget.victoryT = 0.9;
    this.audio.jingle();
    this.particles.confetti(L.chickenX, this.body.y * L.Hp, 26, 0.8);
    for (let i = 0; i < 4; i++) this.particles.spawn('note', L.chickenX, this.body.y * L.Hp, { vx: (Math.random() - 0.3) * 120, vy: -80 - Math.random() * 80, g: 60, life: 1.1, size: 22 });
    this.comic(this.score + '!', 1, 'milestone', true, '#FFD52A');
  }

  collect(n, x, y) {
    n.taken = true;
    const v = n.gold ? 3 : 1;
    this.notes += v; this.streak++; this.maxStreak = Math.max(this.maxStreak, this.streak);
    this.notePulse = 1;
    this.audio.plink(this.streak - 1);
    this.particles.sparkles(x, y, n.gold ? 14 : 8);
    this.particles.spawn('ring', x, y, { life: 0.35, size: 26, color: '#FFD52A' });
  }

  die(kind) {
    const L = this.L;
    this.state = 'dying';
    this.deathKind = kind;
    this.deathT = 0;
    this.freeze = CONFIG.anim.impactFreeze;
    this.shake = 1;
    this.nugget.set('crash');
    this.body.vy = kind === 'ground' ? 0 : -0.35;
    this.deathX = L.chickenX;
    this.audio.collide();
    if (kind === 'ground') this.audio.splat();
    this.music.interrupt(1.0);
    const cy = this.body.y * L.Hp;
    this.particles.feathers(L.chickenX, cy, 16, 1.2);
    this.particles.straw(L.chickenX + L.chickenW * 0.4, cy, 8);
    this.comic(COMIC.bonk[0], 1, 'bonk', true, '#FFF8E7', true);
    this.ui.hud(false);
    this.hold.ascend = 0;
    if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) {}
  }

  simDeath(dt) {
    const L = this.L;
    this.deathT += dt;
    for (const g of this.field.gates) if (g.hitFlash > 0) g.hitFlash = Math.max(0, g.hitFlash - dt * 2.5); // white flash fades out
    if (this.freeze > 0) { this.freeze -= dt; return; }
    const n = this.nugget;
    const groundV = (L.floorY - L.chickenW * 0.05) / L.Hp;
    if (n.state === 'crash' && this.deathKind !== 'ground') n.set('tumble');
    if (n.state === 'tumble' || (n.state === 'crash' && this.deathKind === 'ground')) {
      this.body.vy += 2.4 * dt;
      this.body.y += this.body.vy * dt;
      this.deathX -= L.playW * 0.12 * dt;
      if (this.body.y >= groundV) {
        this.body.y = groundV;
        if (n.state === 'tumble') { this.audio.splat(); this.particles.burst('puff', this.deathX, L.floorY, 4, () => ({ vx: (Math.random() - 0.5) * 90, vy: -30, life: 0.5, size: 12 })); }
        n.set('ground'); this.shake = 0.6;
      }
    } else if (n.state === 'ground' && n.stateT > 0.45) n.set('dizzy');
    n.update(dt, { vy: this.body.vy });
    if (this.deathT > 0.85 && this.state === 'dying') this.gameOver();
  }

  gameOver() {
    this.state = 'gameover';
    const s = Store.data.stats;
    s.gamesPlayed++; s.totalNotes += this.notes; s.nearMisses += this.nearMisses;
    s.bestNoteStreak = Math.max(s.bestNoteStreak, this.maxStreak);
    const key = this.mode === 'voice' ? 'bestVoice' : 'bestTouch';
    const newBest = this.score > s[key];
    if (newBest) s[key] = this.score;
    Store.save();
    const d = { score: this.score, best: s[key], notes: this.notes, mode: this.mode, rank: rankFor(this.score), newBest, message: gameOverMessage(this.score) };
    Store.save();
    this.lastResult = d;
    this.ui.gameOver(d);
    this.ui.only('gameover');
    this.audio.setVoiceMode(false); this.music.voiceSafe = false;
    this.music.play('menu');
    if (newBest && this.score > 0) {
      this.audio.rooster(); setTimeout(() => this.audio.fanfare(), 1200);
      this.particles.confetti(this.L.vw / 2, this.L.vh * 0.35, 60, 1.4);
      this.celebrate = true;
    } else { this.audio.gameOver(); this.music.gameOverPhrase(); this.celebrate = false; }
  }

  // ------------------------------------------------------------ effects
  comic(text, intensity = 0.5, type = 'x', force = false, color, big = false) {
    const A = CONFIG.anim;
    if (!force) {
      if (this.comicCool > 0) return;
      if ((this.comicTypeCool[type] || -9) > this.time - A.comicTypeCooldown) return;
    }
    this.comicCool = A.comicCooldown;
    this.comicTypeCool[type] = this.time;
    if (this.comics.length >= 3) this.comics.shift();
    const L = this.L;
    const size = Math.round(L.playW * (0.075 + intensity * 0.05) * (big ? 1.35 : 1));
    const y = Math.max(L.sat + 110, this.body.y * L.Hp - L.chickenW * 0.9);
    this.comics.push({ text, t: 0, life: big ? 1.1 : 0.95, x: L.chickenX + L.chickenW * 0.75, y, rot: -0.22 + Math.random() * 0.1, size, color });
  }

  perf(dt) {
    if (this.qualityChecked || this.state !== 'playing') return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length >= 180) {
      const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
      this.qualityChecked = true;
      if (avg > 0.024) { // < ~42 fps: reduce rendering cost
        this.quality = 0.5;
        this.particles.scale = 0.5;
        this.resize();
      }
    }
  }

  // ------------------------------------------------------------ render
  render() {
    const c = this.renderer.begin();
    const L = this.L, st = this.state;
    const sh = this.shake > 0 ? this.shake * 6 : 0;
    if (sh) c.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);
    this.bg.drawBack(c);
    this.bg.tint(c, 0.75);

    const inRun = ['ready', 'playing', 'dying', 'paused', 'gameover'].includes(st);
    if (inRun) {
      for (const g of this.field.gates) {
        const gx = L.chickenX + g.x * L.playW;
        if (gx < -L.playW * 0.5 || gx > L.vw + L.playW * 0.5) continue;
        const geo = this.renderer.drawGate(g, this.runT, sh);
        if (this.showShapes) this.renderer.drawShapes(geo);
      }
      for (const n of this.field.notes) this.renderer.drawNote(n, this.time, L);
    }

    // Nugget
    if (inRun) {
      const dying = st === 'dying' || st === 'gameover';
      let x = dying ? this.deathX : L.chickenX;
      let y = this.body.y * L.Hp;
      if (st === 'gameover' && this.celebrate) { x = L.vw / 2; y = L.floorY - L.chickenW * 0.9; }
      this.nugget.draw(c, x, y, L.chickenW * (dying && !this.celebrate ? 1.15 : 1), L.floorY + L.chickenW * 0.08);
      if (this.showShapes) {
        c.strokeStyle = '#00FFAA'; c.lineWidth = 2; c.beginPath(); c.arc(L.chickenX, this.body.y * L.Hp, L.r, 0, 7); c.stroke();
      }
    } else {
      // menu / calibration showcase chicken
      const sp = document.querySelector('#menu .menu-spacer');
      let mx = L.vw / 2, my = L.vh * 0.42, mw = Math.min(L.playW * 0.36, L.vh * 0.17);
      if (st === 'menu' && sp) { const r = sp.getBoundingClientRect(); if (r.height > 40) { my = r.top + r.height / 2; mw = Math.min(mw, r.height * 0.85); } }
      if (st === 'calibrate') { my = L.vh * 0.2; }
      my += Math.sin(this.time * 2) * 6;
      this.nugget.draw(c, mx, my, mw, my + mw * 0.6);
    }

    this.particles.draw(c);
    this.bg.drawFront(c);
    this.bg.tint(c, 0.35);
    if (inRun) this.renderer.drawComic(this.comics);

    // HUD
    if (st === 'ready' || st === 'playing' || st === 'paused') {
      const top = L.sat + 10;
      this.renderer.drawScore(this.score, this.scorePulse, top);
      this.renderer.drawNoteCounter(this.notes, this.notePulse, top);
    }
    if (st === 'ready' || st === 'playing' || st === 'paused') this.renderer.drawMeter(this.meterState());
  }

  meterState() {
    if (this.mode === 'touch') {
      const up = this.hold.ascend > 0 || this.hold.keyAscend, hv = this.hold.hover || this.hold.keyHover;
      return { mode: 'touch', zone: up ? 'fly' : hv ? 'hover' : 'silent', pos: up ? 0.85 : hv ? 0.45 : 0.1, active: true, strength: up ? 0.74 : 0, level: 0 };
    }
    const v = this.voice, m = this.mapped;
    const level = v.voiced ? Math.min(1, v.rms / Math.max(0.01, v.gate * 3)) : 0;
    return { mode: 'voice', zone: v.voiced ? m.zone : 'silent', pos: v.voiced ? this.mapper.meterPos(m.rel) : 0.06, active: v.voiced, strength: m.strength, level };
  }
}

function safeArea(side) {
  const d = document.createElement('div');
  d.style.cssText = `position:fixed;${side}:0;height:0;width:0;padding-${side}:env(safe-area-inset-${side});visibility:hidden`;
  document.body.appendChild(d);
  const v = parseFloat(getComputedStyle(d)[`padding${side[0].toUpperCase()}${side.slice(1)}`]) || 0;
  d.remove();
  return v;
}
