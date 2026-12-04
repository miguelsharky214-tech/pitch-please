// Development-only debug panel (?debug=1). Never loaded in normal play.
import { levelIndex, paramsFor } from './difficulty.js';
import { ENVIRONMENTS } from './config.js';

export function attachDebug(game) {
  const el = document.createElement('div');
  el.id = 'debug';
  el.innerHTML = `
  <div><button data-a="min">debug ▾</button> <span id="dbgFps"></span></div>
  <div class="body">
    <pre id="dbgStats" style="margin:4px 0;white-space:pre-wrap"></pre>
    <label><input type="checkbox" id="dbgSim"> simulate pitch</label>
    <input type="range" id="dbgSemi" min="-8" max="14" step="0.1" value="0"><span id="dbgSemiV">0 st</span>
    <div>
      <button data-a="silence">sim silence</button><button data-a="drop">mic dropout 0.5s</button>
      <button data-a="loud">amp ×4</button>
    </div>
    <div><label><input type="checkbox" id="dbgInv"> invincible</label> <label><input type="checkbox" id="dbgShapes"> collisions</label></div>
    <div>jump to score: ${[5, 15, 30, 50, 75, 100, 150].map((s) => `<button data-score="${s}">${s}</button>`).join('')}</div>
    <div>background: <input type="range" id="dbgEnv" min="0" max="120" value="0"></div>
    <div>sfx: ${['cluck', 'boing', 'flutter', 'squeak', 'plink', 'chirp', 'slide', 'collide', 'splat', 'gameOver', 'rooster', 'eggPop', 'jingle', 'fanfare', 'score'].map((s) => `<button data-sfx="${s}">${s}</button>`).join('')}</div>
    <div>music: <button data-m="menu">menu</button><button data-m="game">game</button><button data-m="voice">voice-safe</button><button data-m="off">off</button>
      int: <button data-i="0">0</button><button data-i="20">1</button><button data-i="50">2</button><button data-i="100">3</button></div>
    <div><a href="tools/sprite-preview/" target="_blank" style="color:#9ff">sprite preview ↗</a> · seed <input id="dbgSeed" size="8"> <button data-a="seed">set</button></div>
  </div>`;
  document.getElementById('app').appendChild(el);
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  const $ = (id) => el.querySelector('#' + id);
  let fps = 60, envOverride = null, amp = 0.05;

  const sim = () => {
    if (!$('dbgSim').checked) { game.mic.simulate = null; return; }
    const semi = Number($('dbgSemi').value);
    game.mic.simulate = { freq: game.mapper.baselineHz * Math.pow(2, semi / 12), amp };
    if (game.mic.state !== 'on') game.mic.state = 'on';
  };
  $('dbgSim').onchange = sim; $('dbgSemi').oninput = () => { $('dbgSemiV').textContent = $('dbgSemi').value + ' st'; sim(); };
  $('dbgInv').onchange = (e) => { game.invincible = e.target.checked; };
  $('dbgShapes').onchange = (e) => { game.showShapes = e.target.checked; };
  $('dbgEnv').oninput = (e) => { envOverride = Number(e.target.value); };
  $('dbgSeed').value = game.fixedSeed || '';

  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    game.audio.init();
    if (b.dataset.a === 'min') el.classList.toggle('min');
    if (b.dataset.a === 'silence') { $('dbgSim').checked = true; game.mic.simulate = { silence: true }; }
    if (b.dataset.a === 'drop') { const prev = game.mic.simulate; game.mic.simulate = { dropout: true }; setTimeout(() => { game.mic.simulate = prev; }, 500); }
    if (b.dataset.a === 'loud') { amp = amp > 0.1 ? 0.05 : 0.2; sim(); b.textContent = amp > 0.1 ? 'amp ×1' : 'amp ×4'; }
    if (b.dataset.a === 'seed') { game.fixedSeed = Number($('dbgSeed').value) || 0; }
    if (b.dataset.score) jumpTo(Number(b.dataset.score));
    if (b.dataset.sfx) game.audio[b.dataset.sfx]();
    if (b.dataset.m) {
      if (b.dataset.m === 'voice') { game.music.voiceSafe = true; game.music.play('game'); }
      else { game.music.voiceSafe = false; game.music.play(b.dataset.m); }
    }
    if (b.dataset.i) game.music.setIntensity(Number(b.dataset.i));
  });

  function jumpTo(s) {
    if (game.state !== 'playing' && game.state !== 'ready') return;
    game.score = s;
    game.field.generated = Math.max(game.field.generated, s + 1);
    game.speed = paramsFor(s).speed;
    game.bg.envScore = s;
    if (game.state === 'ready') game.takeoff();
  }

  game.debugHook = (dt) => {
    fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
    if (envOverride != null) { game.bg.envScore = envOverride; }
    const v = game.voice, m = game.mapped;
    $('dbgFps').textContent = fps.toFixed(0) + ' fps';
    const lv = levelIndex(game.score);
    $('dbgStats').textContent =
`state ${game.state}  mode ${game.mode}
freq  ${v.rawFreq ? v.rawFreq.toFixed(1) : '-'} Hz (smoothed ${v.freq ? v.freq.toFixed(1) : '-'})
conf  ${(v.confidence || 0).toFixed(2)}  voiced ${v.voiced}${v.inGrace ? ' (grace)' : ''}
rms   ${(v.rms || 0).toFixed(4)}  floor ${(v.noiseFloor || 0).toFixed(4)}  gate ${(v.gate || 0).toFixed(4)}
base  ${game.mapper.baselineHz.toFixed(1)} Hz  sens ${game.mapper.sensName}
semi  ${v.voiced ? m.rel.toFixed(2) : '-'}  zone ${m.zone}  ctrl ${m.strength.toFixed(2)}
vy    ${game.body.vy.toFixed(3)} v/s  y ${game.body.y.toFixed(3)}
level ${lv + 1}  speed ${game.speed?.toFixed(3)} u/s  gates ${game.field.generated}
env   ${game.bg.env.name}  seed ${game.rng.initial}`;
  };
  window.__ENV = ENVIRONMENTS;
}
