// Canvas rendering of the playfield and HUD.
import { CONFIG, PALETTE } from './config.js';
import { gateGeometry, DIMS } from './obstacles.js';

const FONT = "'Fredoka', 'Baloo 2', 'Arial Rounded MT Bold', system-ui, sans-serif";

export class Renderer {
  constructor(canvas, sprites) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.sp = sprites;
    this.meterCache = null;
  }

  resize(L) {
    this.L = L;
    this.cv.width = Math.round(L.vw * L.dpr);
    this.cv.height = Math.round(L.vh * L.dpr);
    this.meterCache = null;
  }

  begin() {
    const c = this.ctx;
    c.setTransform(this.L.dpr, 0, 0, this.L.dpr, 0, 0);
    c.imageSmoothingEnabled = true;
    return c;
  }

  // ------------------------------------------------------------ gates
  drawGate(g, t, shake) {
    const c = this.ctx, L = this.L, sp = this.sp;
    const geo = gateGeometry(g, t, L);
    const wob = Math.sin(t * 3 + g.wob) * 0.025;
    // ropes up to the sky
    if (geo.ropes) {
      const r = geo.ropes;
      for (const x of r.xs) drawRope(c, x + Math.sin(t * 3 + g.wob) * 1.5, r.y0, r.y1, r.w);
    }
    for (const p of geo.pieces) {
      if (p.s === 'hay_hanging') {
        const a = sp.anims.hay_hanging;
        if (!a?.img) { fallbackRect(c, p.x - 40, p.by - 60, 80, 60); continue; }
        const w = a.w * p.scale, h = a.h * p.scale;
        c.save();
        c.translate(p.x, p.by + a.pad * p.scale - h);
        if (p.n === 0) c.rotate(wob * 0.6);
        c.drawImage(a.img, 0, 0, a.w, a.h, -w / 2, 0, w, h);
        c.restore();
      } else if (p.s === 'hay_ground') {
        const a = sp.anims.hay_ground;
        if (!a?.img) { fallbackRect(c, p.x - 45, p.top, 90, 70); continue; }
        const frac = p.crop ? CONFIG.geometry.hayGroundBodyFrac : 1;
        const f = g.type === 'moving' ? Math.floor(t * 5 + g.wob) % 4 : 0;
        sp.drawTopCrop(c, 'hay_ground', f, p.x, p.top, p.scale, frac);
      } else if (p.s === 'windmill') {
        sp.draw(c, 'windmill', Math.floor(t * 9), p.x, p.base, p.scale);
      } else if (p.s === 'scarecrow') {
        sp.draw(c, 'scarecrow', Math.floor(t * 4 + g.wob), p.x, p.base, p.scale, Math.sin(t * 5 + g.wob) * 0.04);
      }
    }
    if (geo.swing) {
      const s = geo.swing, a = sp.anims.hay_hanging;
      // rope continues from the column to the pivot
      if (a?.img) {
        c.save(); c.translate(s.pivotX, s.pivotY); c.rotate(s.ang);
        const w = a.w * s.scale, h = a.h * s.scale;
        c.drawImage(a.img, 0, 0, a.w, a.h, -w / 2, -a.pad * s.scale, w, h);
        c.restore();
      }
    }
    if (g.hitFlash > 0) {
      c.globalAlpha = g.hitFlash; c.fillStyle = '#FFFFFF';
      for (const s of geo.shapes) if (s.k === 'r') c.fillRect(s.x0, Math.max(-5, s.y0), s.x1 - s.x0, Math.min(L.vh, s.y1) - Math.max(-5, s.y0));
      c.globalAlpha = 1;
    }
    return geo;
  }

  drawShapes(geo) {
    const c = this.ctx;
    c.strokeStyle = '#FF00FF'; c.lineWidth = 2; c.fillStyle = 'rgba(255,0,255,0.18)';
    for (const s of geo.shapes) {
      c.beginPath();
      if (s.k === 'r') c.rect(s.x0, Math.max(-5, s.y0), s.x1 - s.x0, Math.min(this.L.vh + 5, s.y1) - Math.max(-5, s.y0));
      else c.arc(s.x, s.y, s.r, 0, 7);
      c.fill(); c.stroke();
    }
  }

  drawNote(n, t, L) {
    if (n.taken) return;
    const x = L.chickenX + n.x * L.playW, y = n.y * L.Hp + Math.sin(t * 3 + n.bob) * 4;
    if (x < -40 || x > L.vw + 40) return;
    const size = L.playW * (n.gold ? 0.11 : 0.085);
    const name = n.gold ? 'note_double' : 'note_single';
    const a = this.sp.anims[name];
    if (a?.img) this.sp.draw(this.ctx, name, Math.floor(t * 8 + n.bob), x, y, size / (a.w - 8));
    else { this.ctx.fillStyle = PALETTE.gold; this.ctx.beginPath(); this.ctx.arc(x, y, size / 3, 0, 7); this.ctx.fill(); }
  }

  // ------------------------------------------------------------ comic text
  drawComic(list) {
    const c = this.ctx;
    for (const m of list) {
      const k = m.t / m.life;
      const pop = k < 0.15 ? 0.4 + (k / 0.15) * 0.75 : k < 0.25 ? 1.15 - (k - 0.15) * 1.5 : 1;
      const alpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      c.save();
      c.globalAlpha = Math.max(0, alpha);
      c.translate(m.x, m.y - k * 18);
      c.rotate(m.rot);
      c.scale(pop, pop);
      c.font = `700 ${m.size}px ${FONT}`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineJoin = 'round';
      c.lineWidth = m.size * 0.24; c.strokeStyle = PALETTE.outline;
      c.strokeText(m.text, 0, m.size * 0.08);
      c.strokeText(m.text, 0, 0);
      c.fillStyle = m.color || PALETTE.ivory;
      c.fillText(m.text, 0, 0);
      c.restore();
    }
  }

  // ------------------------------------------------------------ HUD
  drawScore(score, pulse, top) {
    const c = this.ctx, L = this.L;
    const size = Math.round(Math.min(L.playW * 0.17, L.vh * 0.085));
    const txt = String(score).padStart(2, '0');
    c.save();
    c.translate(L.vw / 2, top + size * 0.62);
    const s = 1 + pulse * 0.25;
    c.scale(s, s); c.rotate(-pulse * 0.08);
    c.font = `700 ${size}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.lineWidth = size * 0.22; c.strokeStyle = PALETTE.outline;
    c.strokeText(txt, 0, size * 0.07);
    c.strokeText(txt, 0, 0);
    c.fillStyle = PALETTE.ivory; c.fillText(txt, 0, 0);
    if (pulse > 0.05) { // burst lines like the concept art
      c.strokeStyle = PALETTE.yellow; c.lineWidth = 4; c.lineCap = 'round'; c.globalAlpha = pulse;
      const w = c.measureText(txt).width / 2 + size * 0.25;
      for (const sgn of [-1, 1]) for (let i = -1; i <= 1; i++) {
        c.beginPath(); c.moveTo(sgn * w, i * size * 0.28); c.lineTo(sgn * (w + size * 0.22), i * size * 0.38); c.stroke();
      }
    }
    c.restore();
  }

  drawNoteCounter(n, pulse, top) {
    const c = this.ctx, L = this.L;
    const x0 = L.playX0 + 14 + L.sal;
    const h = 40;
    c.save();
    c.fillStyle = 'rgba(255,248,231,0.92)'; c.strokeStyle = PALETTE.outline; c.lineWidth = 3;
    roundRect(c, x0, top + 4, 92, h, h / 2); c.fill(); c.stroke();
    const a = this.sp.anims.note_single;
    if (a?.img) this.sp.draw(c, 'note_single', 0, x0 + 22, top + 4 + h / 2, (30 / a.h) * (1 + pulse * 0.4));
    c.font = `700 22px ${FONT}`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = PALETTE.outline;
    c.fillText('×' + n, x0 + 40, top + 4 + h / 2 + 1);
    c.restore();
  }

  /** Bottom voice meter: DROP | HOVER | FLY. pos 0..1, or null for silence. */
  drawMeter(m) {
    const c = this.ctx, L = this.L;
    const w = Math.min(L.playW - 24, 420), h = Math.min(78, Math.max(60, L.vh * 0.085));
    const x = (L.vw - w) / 2, y = L.vh - L.sab - h - Math.max(8, L.vh * 0.018);
    if (!this.meterCache || this.meterCache.w !== w) this.meterCache = buildMeter(w, h, L.dpr);
    c.drawImage(this.meterCache.c, x, y, w, h);
    const mc = this.meterCache;
    // mic icon pulse
    const micX = x + mc.micX, micY = y + h * 0.5;
    if (m.mode === 'voice') {
      c.strokeStyle = PALETTE.outline; c.lineWidth = 2.5; c.lineCap = 'round';
      const k = m.level;
      for (const sgn of [-1, 1]) for (let i = 0; i < 2; i++) {
        c.globalAlpha = Math.min(1, k * 1.6) * (i ? 0.6 : 1);
        c.beginPath(); c.arc(micX, micY - h * 0.08, h * (0.3 + i * 0.12), sgn > 0 ? -0.6 : Math.PI - 0.6 + 0, sgn > 0 ? 0.6 : Math.PI + 0.6); c.stroke();
      }
      c.globalAlpha = 1;
    } else {
      c.strokeStyle = PALETTE.danger; c.lineWidth = 4; c.lineCap = 'round';
      c.beginPath(); c.moveTo(micX - h * 0.22, micY - h * 0.3); c.lineTo(micX + h * 0.22, micY + h * 0.26); c.stroke();
    }
    // bar highlight + indicator
    const bx = x + mc.barX, bw = mc.barW, by = y + mc.barY, bh = mc.barH;
    // highlight current zone
    const z = m.zone;
    const zr = z === 'fly' ? [0.6, 1] : z === 'hover' ? [0.3, 0.6] : [0, 0.3];
    c.strokeStyle = z === 'fly' ? '#FF5A6A' : z === 'hover' ? '#FFB300' : '#2BB673';
    c.lineWidth = 3; c.globalAlpha = m.active ? 1 : 0.35;
    roundRect(c, bx + zr[0] * bw - 3, by - 4, (zr[1] - zr[0]) * bw + 6, bh + 8, 8); c.stroke();
    c.globalAlpha = 1;
    if (m.pos != null) {
      const px = bx + m.pos * bw;
      c.fillStyle = PALETTE.yellow; c.strokeStyle = PALETTE.outline; c.lineWidth = 3; c.lineJoin = 'round';
      c.beginPath(); c.moveTo(px - 10, by - 16); c.lineTo(px + 10, by - 16); c.lineTo(px, by + 2); c.closePath(); c.fill(); c.stroke();
      if (m.zone === 'fly' && m.strength > 0.5) { // excitement lines
        c.lineWidth = 2;
        for (let i = -1; i <= 1; i++) { c.beginPath(); c.moveTo(px + i * 7, by - 20); c.lineTo(px + i * 10, by - 27); c.stroke(); }
      }
    }
    // labels with active one emphasised
    c.font = `700 ${Math.round(h * 0.25)}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    const ly = y + h * 0.86;
    const labels = [['DROP', 0.15, 'silent'], ['HOVER', 0.45, 'hover'], ['FLY', 0.8, 'fly']];
    for (const [t, p, zz] of labels) {
      const on = m.zone === zz || (zz === 'silent' && m.zone === 'low');
      c.fillStyle = on ? PALETTE.outline : 'rgba(53,23,53,0.45)';
      c.fillText(t, bx + p * bw, ly);
    }
    c.fillStyle = 'rgba(53,23,53,0.4)';
    c.fillText('|', bx + 0.3 * bw, ly); c.fillText('|', bx + 0.6 * bw, ly);
  }
}

function buildMeter(w, h, dpr) {
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const c = cv.getContext('2d'); c.scale(dpr, dpr);
  c.fillStyle = PALETTE.ivory; c.strokeStyle = PALETTE.outline; c.lineWidth = 4;
  roundRect(c, 2, 2, w - 4, h - 4, h * 0.42); c.fill(); c.stroke();
  // mic icon
  const micX = h * 0.62, micY = h * 0.5;
  c.fillStyle = '#8C1D40'; c.lineWidth = 3;
  roundRect(c, micX - h * 0.1, micY - h * 0.32, h * 0.2, h * 0.36, h * 0.1); c.fill(); c.stroke();
  c.beginPath(); c.arc(micX, micY - h * 0.08, h * 0.17, 0.15, Math.PI - 0.15); c.stroke();
  c.beginPath(); c.moveTo(micX, micY + h * 0.1); c.lineTo(micX, micY + h * 0.24); c.moveTo(micX - h * 0.1, micY + h * 0.25); c.lineTo(micX + h * 0.1, micY + h * 0.25); c.stroke();
  // segmented bar
  const barX = h * 1.18, barW = w - barX - h * 0.35, barY = h * 0.2, barH = h * 0.3;
  c.fillStyle = PALETTE.outline; roundRect(c, barX - 3, barY - 3, barW + 6, barH + 6, barH / 2 + 3); c.fill();
  const segs = 12, gap = 2;
  const cols = ['#4DE3A8', '#5BE590', '#6EE77A', '#8BE85C', '#B5E84A', '#DDE83E', '#FFE23A', '#FFC93A', '#FFAD3A', '#FF933F', '#FF7A4A', '#FF5A6A'];
  const sw = (barW - gap * (segs - 1)) / segs;
  c.save(); roundRect(c, barX, barY, barW, barH, barH / 2); c.clip();
  for (let i = 0; i < segs; i++) {
    c.fillStyle = cols[i]; c.fillRect(barX + i * (sw + gap), barY, sw, barH);
    c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(barX + i * (sw + gap), barY, sw, barH * 0.35);
  }
  c.restore();
  return { c: cv, w, micX, barX, barW, barY, barH };
}

function drawRope(c, x, y0, y1, w) {
  if (y1 <= y0) return;
  c.lineCap = 'butt';
  c.strokeStyle = PALETTE.outline; c.lineWidth = w + 4;
  c.beginPath(); c.moveTo(x, y0); c.lineTo(x, y1); c.stroke();
  c.strokeStyle = '#E8413F'; c.lineWidth = w;
  c.beginPath(); c.moveTo(x, y0); c.lineTo(x, y1); c.stroke();
  // twist
  c.strokeStyle = '#B5262F'; c.lineWidth = Math.max(1.5, w * 0.22);
  c.beginPath();
  const step = w * 0.9;
  for (let y = y1; y > y0; y -= step) { c.moveTo(x - w / 2, y); c.lineTo(x + w / 2, y - step * 0.6); }
  c.stroke();
  c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = Math.max(1, w * 0.18);
  c.beginPath(); c.moveTo(x - w * 0.22, y0); c.lineTo(x - w * 0.22, y1); c.stroke();
}

function fallbackRect(c, x, y, w, h) {
  c.fillStyle = '#F2C230'; c.strokeStyle = PALETTE.outline; c.lineWidth = 3;
  roundRect(c, x, y, w, h, 10); c.fill(); c.stroke();
}

export function roundRect(c, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
export { FONT, DIMS };
