// DOM screens, prompts and toasts (kept minimal; the game itself is canvas).
const $ = (id) => document.getElementById(id);

export class UI {
  constructor() {
    this.el = {};
    for (const id of ['menu', 'pause', 'gameover', 'micError', 'manualCal', 'shareSheet', 'prompt', 'promptText', 'promptProg', 'promptHint', 'promptTouch', 'promptMic', 'btnSwitchMode',
      'btnPause', 'btnHover', 'toast', 'menuBest', 'btnSound', 'btnMusic', 'btnSfx', 'btnMic', 'pauseReason', 'goMsg', 'goScore', 'goRank', 'goBest', 'goNotes', 'goMode',
      'calStep', 'calText', 'calProg', 'calHint', 'micErrText', 'shareImg', 'shStatus']) this.el[id] = $(id);
    this.toastQ = []; this.toastBusy = false;
    this.lastPrompt = {};
  }

  on(id, fn) {
    const b = $(id);
    b.addEventListener('click', (e) => { e.preventDefault(); fn(e); });
    // keep game input from seeing UI taps
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  screen(name, on = true) { this.el[name].classList.toggle('show', on); }
  only(name) {
    for (const s of ['menu', 'pause', 'gameover', 'micError', 'manualCal', 'shareSheet']) this.screen(s, s === name);
  }
  hud(on, touch = false) {
    this.el.btnPause.classList.toggle('hidden', !on);
    this.el.btnHover.classList.toggle('hidden', !(on && touch));
  }

  prompt(text, prog = null, hint = '', touchBtn = false, micBtn = false) {
    const p = this.lastPrompt;
    if (text == null) { this.el.prompt.classList.add('hidden'); p.text = null; return; }
    this.el.prompt.classList.remove('hidden');
    if (p.text !== text) { this.el.promptText.textContent = text; p.text = text; }
    const pr = prog == null ? 'none' : Math.round(prog * 100) + '%';
    if (p.prog !== pr) { this.el.promptProg.parentElement.style.display = prog == null ? 'none' : ''; this.el.promptProg.style.width = prog == null ? '0' : pr; p.prog = pr; }
    if (p.hint !== hint) { this.el.promptHint.textContent = hint; p.hint = hint; }
    if (p.touch !== touchBtn) { this.el.promptTouch.classList.toggle('hidden', !touchBtn); p.touch = touchBtn; }
    if (p.mic !== micBtn) { this.el.promptMic.classList.toggle('hidden', !micBtn); p.mic = micBtn; }
  }

  toast(title, sub = 'ACHIEVEMENT') {
    this.toastQ.push([title, sub]);
    if (!this.toastBusy) this.nextToast();
  }
  nextToast() {
    const t = this.toastQ.shift();
    if (!t) { this.toastBusy = false; return; }
    this.toastBusy = true;
    const el = this.el.toast;
    el.innerHTML = '';
    const s = document.createElement('small'); s.textContent = t[1];
    el.append(s, document.createTextNode(t[0]));
    el.classList.add('show');
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => this.nextToast(), 300); }, 1900);
  }

  setToggle(id, on, label) {
    const b = this.el[id];
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (label) b.textContent = `${label}: ${on ? 'On' : 'Off'}`;
  }

  gameOver(d) {
    this.el.goMsg.textContent = d.message;
    this.el.goScore.textContent = d.score;
    this.el.goRank.textContent = d.newBest && d.score > 0 ? 'NEW BEST! ' + d.rank : d.rank;
    this.el.goRank.classList.toggle('new', !!(d.newBest && d.score > 0));
    this.el.goBest.textContent = d.best;
    this.el.goNotes.textContent = d.notes;
    this.el.goMode.textContent = d.mode === 'voice' ? 'VOICE' : 'TOUCH';
    this.modeButton(this.el.btnSwitchMode, d.mode, 'Use microphone', 'Use touch');
  }

  /** Label a "switch input" button for the mode the player is NOT in. */
  modeButton(b, mode, toMic, toTouch) {
    const ico = b.querySelector('.ico'), lbl = b.querySelector('.lbl');
    ico.className = 'ico ' + (mode === 'voice' ? 'ico-hand' : 'ico-mic');
    lbl.textContent = mode === 'voice' ? toTouch : toMic;
  }

  manual(step, text, prog, hint) {
    this.el.calStep.textContent = `STEP ${step} OF 3`;
    this.el.calText.textContent = text;
    this.el.calProg.style.width = Math.round(prog * 100) + '%';
    this.el.calHint.textContent = hint;
  }

  setSensitivity(name) {
    document.querySelectorAll('[data-sens]').forEach((b) => b.classList.toggle('sel', b.dataset.sens === name));
  }
}
