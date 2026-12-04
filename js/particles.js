// Pooled particle system (no per-frame allocations).
import { PALETTE } from './config.js';

const CONFETTI = ['#FF414D', '#FFD52A', '#65D83A', '#22D3EE', '#FF7EB6', '#FFAA00'];

export class Particles {
  constructor(max = 180) {
    this.pool = Array.from({ length: max }, () => ({ on: false }));
    this.scale = 1; // density multiplier (auto-reduced on slow devices)
    this.sprites = null;
  }
  clear() { for (const p of this.pool) p.on = false; }

  spawn(type, x, y, o = {}) {
    let p = null;
    for (const q of this.pool) if (!q.on) { p = q; break; }
    if (!p) return null;
    p.on = true; p.type = type; p.x = x; p.y = y;
    p.vx = o.vx ?? 0; p.vy = o.vy ?? 0; p.g = o.g ?? 0;
    p.life = p.max = o.life ?? 1; p.size = o.size ?? 6;
    p.rot = o.rot ?? Math.random() * 6.28; p.vr = o.vr ?? 0;
    p.color = o.color ?? PALETTE.yellow; p.drag = o.drag ?? 0; p.sway = o.sway ?? 0; p.t = 0;
    p.scroll = o.scroll ?? 0;
    return p;
  }

  burst(type, x, y, n, f) {
    const count = Math.max(1, Math.round(n * this.scale));
    for (let i = 0; i < count; i++) this.spawn(type, x, y, f(i, count));
  }

  update(dt, scrollPx) {
    for (const p of this.pool) {
      if (!p.on) continue;
      p.t += dt; p.life -= dt;
      if (p.life <= 0) { p.on = false; continue; }
      p.vy += p.g * dt;
      if (p.drag) { const k = Math.max(0, 1 - p.drag * dt); p.vx *= k; p.vy *= k; }
      p.x += (p.vx + Math.sin(p.t * 4 + p.rot) * p.sway) * dt - scrollPx * p.scroll;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
  }

  draw(ctx) {
    for (const p of this.pool) {
      if (!p.on) continue;
      const a = Math.min(1, p.life / (p.max * 0.35));
      ctx.globalAlpha = a;
      switch (p.type) {
        case 'feather': drawFeather(ctx, p); break;
        case 'straw':
          ctx.strokeStyle = '#E8B21C'; ctx.lineWidth = 2; ctx.beginPath();
          ctx.moveTo(p.x - Math.cos(p.rot) * p.size, p.y - Math.sin(p.rot) * p.size);
          ctx.lineTo(p.x + Math.cos(p.rot) * p.size, p.y + Math.sin(p.rot) * p.size); ctx.stroke(); break;
        case 'sparkle': drawStar(ctx, p.x, p.y, p.size * (0.6 + 0.4 * Math.sin(p.t * 20)), p.rot, p.color); break;
        case 'confetti':
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, Math.cos(p.t * 9));
          ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); ctx.restore(); break;
        case 'sweat':
          ctx.fillStyle = '#9BE7FF'; ctx.strokeStyle = PALETTE.outline; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(p.x, p.y - p.size);
          ctx.quadraticCurveTo(p.x + p.size * 0.8, p.y + p.size * 0.3, p.x, p.y + p.size * 0.6);
          ctx.quadraticCurveTo(p.x - p.size * 0.8, p.y + p.size * 0.3, p.x, p.y - p.size); ctx.fill(); ctx.stroke(); break;
        case 'puff': {
          const k = 1 - p.life / p.max;
          ctx.fillStyle = '#FFF8E7'; ctx.strokeStyle = 'rgba(53,23,53,0.5)'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.5 + k), 0, 7); ctx.fill(); ctx.stroke(); break;
        }
        case 'note':
          if (this.sprites) this.sprites.draw(ctx, 'note_single', 0, p.x, p.y, p.size / 100, Math.sin(p.t * 6) * 0.3);
          break;
        case 'ring': {
          const k = 1 - p.life / p.max;
          ctx.strokeStyle = p.color; ctx.lineWidth = 4 * (1 - k) + 1;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.3 + k), 0, 7); ctx.stroke(); break;
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---------- presets ----------
  feathers(x, y, n = 10, power = 1) {
    this.burst('feather', x, y, n, () => {
      const a = Math.random() * 6.28, s = (60 + Math.random() * 160) * power;
      return { vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, g: 120, drag: 2.2, life: 1.2 + Math.random() * 0.9, size: 7 + Math.random() * 6, vr: (Math.random() - 0.5) * 8, sway: 30, color: Math.random() < 0.3 ? '#FFF29A' : PALETTE.yellow };
    });
  }
  sparkles(x, y, n = 8, color = '#FFD52A') {
    this.burst('sparkle', x, y, n, () => {
      const a = Math.random() * 6.28, s = 40 + Math.random() * 120;
      return { vx: Math.cos(a) * s, vy: Math.sin(a) * s, drag: 4, life: 0.45 + Math.random() * 0.3, size: 5 + Math.random() * 5, color };
    });
  }
  confetti(x, y, n = 40, spread = 1) {
    this.burst('confetti', x, y, n, () => {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2 * spread, s = 200 + Math.random() * 300;
      return { vx: Math.cos(a) * s, vy: Math.sin(a) * s, g: 420, drag: 1.4, life: 1.6 + Math.random(), size: 6 + Math.random() * 6, vr: (Math.random() - 0.5) * 10, color: CONFETTI[(Math.random() * CONFETTI.length) | 0] };
    });
  }
  straw(x, y, n = 6) {
    this.burst('straw', x, y, n, () => ({ vx: (Math.random() - 0.5) * 120, vy: -Math.random() * 80, g: 300, life: 0.8, size: 4 + Math.random() * 4, vr: (Math.random() - 0.5) * 10, scroll: 1 }));
  }
}

export function drawStar(ctx, x, y, r, rot, color) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.fillStyle = color; ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rr = i % 2 ? r * 0.35 : r;
    const a = (i / 8) * Math.PI * 2;
    ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill(); ctx.restore();
}

function drawFeather(ctx, p) {
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
  ctx.fillStyle = p.color; ctx.strokeStyle = PALETTE.outline; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.ellipse(0, 0, p.size, p.size * 0.42, 0, 0, 7); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-p.size, 0); ctx.lineTo(p.size * 0.7, 0); ctx.strokeStyle = 'rgba(53,23,53,0.4)'; ctx.stroke();
  ctx.restore();
}
