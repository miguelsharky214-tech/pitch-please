// Nugget — visual state machine with sprite + procedural animation.
import { CONFIG } from './config.js';

export class Nugget {
  constructor(sprites) {
    this.sp = sprites;
    this.reset();
  }
  reset() {
    this.state = 'idle';
    this.stateT = 0;
    this.animT = 0;
    this.frame = 0;
    this.rot = 0;
    this.sx = 1; this.sy = 1;
    this.flip = false;
    this.lookT = 2 + Math.random() * 3;
    this.victoryT = 0;
    this.nearT = 0;
    this.featherT = 0;
    this.pending = null; this.pendingT = 0;
  }

  /** Request a visual state; flicker-proof (small minimum hold). */
  want(state) {
    if (state === this.state) { this.pending = null; return; }
    const hard = state === 'crash' || state === 'dizzy' || state === 'ground' || state === 'tumble';
    if (hard || this.stateT > 0.14) { this.set(state); return; }
    this.pending = state;
  }
  set(state) { this.state = state; this.stateT = 0; this.pending = null; }

  update(dt, ctx) {
    this.stateT += dt; this.animT += dt;
    if (this.pending && this.stateT > 0.14) this.set(this.pending);
    if (this.victoryT > 0) this.victoryT -= dt;
    if (this.nearT > 0) this.nearT -= dt;
    const s = this.state;
    // target rotation
    let tr = 0;
    if (s === 'fall') tr = Math.min(0.5, 0.15 + (ctx.vy || 0) * 0.9);
    else if (s === 'ascend') tr = -0.16;
    else if (s === 'high') tr = -0.26;
    else if (s === 'hover') tr = Math.sin(this.animT * 1.7) * 0.04;
    else if (s === 'idle') tr = Math.sin(this.animT * 0.9) * 0.12;
    if (s === 'tumble') this.rot += dt * 9;
    else if (s !== 'crash' && s !== 'ground' && s !== 'dizzy') this.rot += (tr - this.rot) * Math.min(1, dt * 10);
    else this.rot *= Math.max(0, 1 - dt * 12);

    // squash & stretch + breathing
    let tsx = 1, tsy = 1;
    if (s === 'hover' || s === 'idle') { const b = Math.sin(this.animT * 3.2) * 0.03; tsx = 1 + b; tsy = 1 - b; }
    if (s === 'ascend') { tsx = 0.95; tsy = 1.06; }
    if (s === 'high') { tsx = 0.92; tsy = 1.1; }
    if (s === 'fall') { tsx = 1.05; tsy = 0.95; }
    if (this.nearT > 0) { tsx = 1.15; tsy = 0.88; }
    if (this.victoryT > 0) { const k = Math.sin(this.victoryT * 22); tsx = 1 + k * 0.08; tsy = 1 - k * 0.08; }
    const k = Math.min(1, dt * 14);
    this.sx += (tsx - this.sx) * k; this.sy += (tsy - this.sy) * k;

    if (s === 'idle') {
      this.lookT -= dt;
      if (this.lookT < 0) { this.flip = !this.flip; this.lookT = this.flip ? 0.9 + Math.random() * 0.6 : 2.5 + Math.random() * 3; }
    } else this.flip = false;
  }

  anim() {
    const A = CONFIG.anim;
    switch (this.state) {
      case 'idle': return ['chicken_hover', 5];
      case 'hover': return ['chicken_hover', A.hoverFps];
      case 'ascendLow': return ['chicken_hover', A.ascendFps];
      case 'ascend': return ['chicken_scream', A.ascendFps];
      case 'high': return ['chicken_scream', A.highFps];
      case 'fall': case 'tumble': return ['chicken_fall', A.fallFps];
      case 'crash': return ['chicken_crash', 0];
      case 'ground': return ['chicken_crash', -1];
      case 'dizzy': return ['chicken_dizzy', 3];
      default: return ['chicken_hover', 8];
    }
  }

  /** Draw at (x,y) = body centre; width in px. groundY for crash poses. */
  draw(ctx, x, y, widthPx, groundY) {
    const [name, fps] = this.anim();
    const a = this.sp.anims[name];
    const base = this.sp.anims.chicken_hover;
    const scale = base ? widthPx / (base.w - 2 * base.pad) : 1;
    let f = fps > 0 ? Math.floor(this.animT * fps) : fps === 0 ? 0 : 1;
    if (name === 'chicken_dizzy') f = this.stateT < 0.9 ? 0 : 1;
    let jx = 0;
    if (this.state === 'high') jx = Math.sin(this.animT * 70) * widthPx * 0.012; // cheek vibration
    const vic = this.victoryT > 0 ? Math.sin(this.victoryT * 18) * 0.25 : 0;
    let dy = 0;
    if (this.victoryT > 0) dy = -Math.abs(Math.sin(this.victoryT * 9)) * widthPx * 0.25;
    if (!a || !a.img) { fallbackChicken(ctx, x, y, widthPx, this.rot); return; }
    if (a.anchor === 'bottom') {
      this.sp.draw(ctx, name, f, x, groundY ?? y, scale, 0, this.sx, this.sy);
    } else {
      this.sp.draw(ctx, name, f, x + jx, y + dy, scale, this.rot + vic, this.sx, this.sy, 1, this.flip);
    }
  }
}

function fallbackChicken(ctx, x, y, w, rot) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.fillStyle = '#FFD52A'; ctx.strokeStyle = '#351735'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, w * 0.45, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#FF414D'; ctx.beginPath(); ctx.arc(-w * 0.05, -w * 0.45, w * 0.14, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(w * 0.18, -w * 0.12, w * 0.12, 0, 7); ctx.fill(); ctx.stroke();
  ctx.restore();
}
