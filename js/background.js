// Layered parallax countryside with time-of-day progression and ambient life.
import { ENVIRONMENTS, PALETTE } from './config.js';

const FACT = { clouds: 0.08, hills: 0.15, farm: 0.30, fence: 0.70 };

export class Background {
  constructor(sprites) {
    this.sp = sprites;
    this.scroll = 0;
    this.time = 0;
    this.envScore = 0;
    this.clouds = [];
    this.birds = [];
    this.butterflies = [];
    this.fireflies = [];
    this.stars = [];
    this.quality = 1;
    this.env = { ...ENVIRONMENTS[0] };
  }

  resize(L) {
    this.L = L;
    const { vw, vh, floorY, dpr } = L;
    const scaleH = Math.min(vh, vw * 2.2);
    const fenceH = Math.round(scaleH * 0.12);
    const farmH = Math.round(scaleH * 0.155);
    const hillsH = Math.round(scaleH * 0.13);
    this.fenceY = floorY + 4 - fenceH;
    this.farmY = this.fenceY + fenceH * 0.55 - farmH;
    this.hillsY = this.farmY + farmH * 0.5 - hillsH;
    this.horizonY = this.hillsY + hillsH * 0.6;
    this.tiles = {
      hills: makeMirrorTile(this.sp.images.hills, hillsH, dpr, '#49C99B'),
      farm: makeMirrorTile(this.sp.images.farmland, farmH, dpr, '#7ccc3c'),
      fence: makeMirrorTile(this.sp.images.fence, fenceH, dpr, null),
    };
    this.groundTile = makeGroundTile(vh - floorY, dpr);
    // clouds
    const cl = this.sp.images.clouds || [];
    this.clouds.length = 0;
    const n = Math.max(4, Math.round(vw / 140));
    for (let i = 0; i < n; i++) {
      const c = cl[i % Math.max(1, cl.length)];
      const s = (0.35 + Math.random() * 0.45) * Math.min(1.3, scaleH / 844);
      this.clouds.push({ c, x: Math.random() * (vw + 300) - 150, y: vh * (0.04 + Math.random() * 0.3), s, drift: 3 + Math.random() * 6 });
    }
    this.stars = Array.from({ length: 60 }, () => ({ x: Math.random() * vw, y: Math.random() * this.horizonY * 0.85, r: 0.6 + Math.random() * 1.4, p: Math.random() * 6 }));
    this.birds = Array.from({ length: 3 }, () => this.newBird(true));
    this.butterflies = Array.from({ length: 2 }, () => this.newButterfly(true));
    this.fireflies = Array.from({ length: 22 }, () => ({ x: Math.random() * vw, y: this.farmY + Math.random() * (floorY - this.farmY), p: Math.random() * 6, v: 0.5 + Math.random() }));
  }

  newBird(rand) {
    const { vw } = this.L;
    return { x: rand ? Math.random() * vw : vw + 40, y: this.horizonY * (0.25 + Math.random() * 0.45), s: 0.6 + Math.random() * 0.6, v: 14 + Math.random() * 18, p: Math.random() * 6 };
  }
  newButterfly(rand) {
    const { vw } = this.L;
    return { x: rand ? Math.random() * vw : vw + 20, y: this.farmY + Math.random() * 40, p: Math.random() * 6, hue: Math.random() < 0.5 ? '#FF7EB6' : '#FFFFFF' };
  }

  update(dt, speedPx, score) {
    this.time += dt;
    this.scroll += speedPx * dt;
    this.envScore += (score - this.envScore) * Math.min(1, dt * 0.8);
    this.computeEnv(this.envScore);
    const { vw } = this.L;
    for (const c of this.clouds) {
      c.x -= (speedPx * FACT.clouds + c.drift) * dt;
      const w = (c.c?.w || 200) * c.s;
      if (c.x < -w - 20) { c.x = vw + 20 + Math.random() * 120; c.y = this.L.vh * (0.04 + Math.random() * 0.3); }
    }
    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      b.x -= (b.v + speedPx * 0.12) * dt; b.p += dt * 9;
      if (b.x < -40) this.birds[i] = this.newBird(false);
    }
    for (let i = 0; i < this.butterflies.length; i++) {
      const b = this.butterflies[i];
      b.x -= (speedPx * 0.32 + 8) * dt; b.p += dt * 14;
      b.y += Math.sin(this.time * 2 + i) * 12 * dt;
      if (b.x < -30) this.butterflies[i] = this.newButterfly(false);
    }
  }

  computeEnv(s) {
    const E = ENVIRONMENTS;
    let i = 0;
    while (i + 1 < E.length && s >= E[i + 1].from) i++;
    const a = E[i], b = E[Math.min(i + 1, E.length - 1)];
    // Blend during the last 6 obstacles before the next environment.
    const k = b === a ? 0 : smooth(clamp((s - (b.from - 6)) / 6, 0, 1));
    const e = this.env;
    e.skyTop = lerpHex(a.skyTop, b.skyTop, k);
    e.skyBottom = lerpHex(a.skyBottom, b.skyBottom, k);
    e.tint = lerpHex(a.tint, b.tint, k);
    e.glow = a.glow + (b.glow - a.glow) * k;
    e.stars = a.stars + (b.stars - a.stars) * k;
    e.moon = (k > 0.5 ? b : a).sun === 'moon';
    e.fireflies = a.fireflies || (b.fireflies && k > 0.5);
    e.night = e.stars;
    e.name = (k > 0.5 ? b : a).name;
  }

  /** Sky, clouds, hills, farmland, fence. */
  drawBack(ctx) {
    const { vw, vh } = this.L;
    const e = this.env;
    const g = ctx.createLinearGradient(0, 0, 0, this.horizonY);
    g.addColorStop(0, e.skyTop); g.addColorStop(1, e.skyBottom);
    ctx.fillStyle = g; ctx.fillRect(0, 0, vw, vh);

    if (e.stars > 0.02) {
      ctx.fillStyle = '#FFF8E7';
      for (const s of this.stars) {
        ctx.globalAlpha = e.stars * (0.5 + 0.5 * Math.sin(this.time * 2 + s.p));
        ctx.fillRect(s.x, s.y, s.r, s.r);
      }
      ctx.globalAlpha = 1;
    }
    // sun / moon
    const sx = vw * 0.78, sy = vh * 0.11 + (e.moon ? 0 : e.glow * vh * 0.25);
    const R = Math.min(vw, vh) * 0.06 + 14;
    ctx.fillStyle = e.moon ? 'rgba(255,248,231,0.22)' : 'rgba(255,240,160,0.35)';
    ctx.beginPath(); ctx.arc(sx, sy, R * 1.6, 0, 7); ctx.fill();
    ctx.fillStyle = e.moon ? '#FFF6D8' : (e.glow > 0.12 ? '#FFC36B' : '#FFF3A6');
    ctx.strokeStyle = 'rgba(53,23,53,0.35)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(sx, sy, R, 0, 7); ctx.fill(); ctx.stroke();
    if (e.moon) { ctx.fillStyle = 'rgba(200,200,220,0.5)'; ctx.beginPath(); ctx.arc(sx - R * 0.3, sy - R * 0.2, R * 0.18, 0, 7); ctx.arc(sx + R * 0.25, sy + R * 0.3, R * 0.12, 0, 7); ctx.fill(); }

    if (e.glow > 0.01) {
      const hg = ctx.createLinearGradient(0, this.horizonY - vh * 0.25, 0, this.horizonY);
      hg.addColorStop(0, 'rgba(255,160,90,0)'); hg.addColorStop(1, `rgba(255,170,100,${e.glow})`);
      ctx.fillStyle = hg; ctx.fillRect(0, this.horizonY - vh * 0.25, vw, vh * 0.25);
    }

    // clouds
    ctx.globalAlpha = e.moon ? 0.55 : 0.95;
    for (const c of this.clouds) if (c.c?.img) ctx.drawImage(c.c.img, c.x, c.y, c.c.w * c.s, c.c.h * c.s);
    ctx.globalAlpha = 1;

    // distant birds
    ctx.strokeStyle = 'rgba(53,23,53,0.55)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    for (const b of this.birds) {
      const f = Math.sin(b.p) * 4 * b.s;
      ctx.beginPath();
      ctx.moveTo(b.x - 7 * b.s, b.y - f); ctx.quadraticCurveTo(b.x - 3 * b.s, b.y - 2, b.x, b.y);
      ctx.quadraticCurveTo(b.x + 3 * b.s, b.y - 2, b.x + 7 * b.s, b.y - f); ctx.stroke();
    }

    this.drawTile(ctx, this.tiles.hills, this.hillsY, FACT.hills);
    this.drawTile(ctx, this.tiles.farm, this.farmY, FACT.farm);

    // butterflies (daytime)
    if (!e.moon && this.quality > 0.5) for (const b of this.butterflies) {
      const f = Math.abs(Math.sin(b.p)) * 5 + 1;
      ctx.fillStyle = b.hue; ctx.strokeStyle = PALETTE.outline; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(b.x - 3, b.y, f, 4, -0.4, 0, 7); ctx.ellipse(b.x + 3, b.y, f, 4, 0.4, 0, 7); ctx.fill(); ctx.stroke();
    }
    this.drawTile(ctx, this.tiles.fence, this.fenceY, FACT.fence);
  }

  /** Ground strip + fireflies, drawn over obstacle bases. */
  drawFront(ctx) {
    const { vw, floorY } = this.L;
    const t = this.groundTile;
    if (t) {
      const off = -((this.scroll) % t.cw);
      for (let x = off; x < vw; x += t.cw) ctx.drawImage(t.c, x, floorY - t.lip, t.cw, t.ch);
    }
    if (this.env.fireflies && this.quality > 0.4) {
      for (const f of this.fireflies) {
        const x = (f.x - this.scroll * 0.4 + 10000 * this.L.vw) % (this.L.vw + 20) - 10;
        const y = f.y + Math.sin(this.time * f.v + f.p) * 10;
        const a = 0.5 + 0.5 * Math.sin(this.time * 3 * f.v + f.p);
        ctx.fillStyle = `rgba(255,240,120,${0.25 * a})`; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill();
        ctx.fillStyle = `rgba(255,250,190,${0.9 * a})`; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, 7); ctx.fill();
      }
    }
  }

  drawTile(ctx, tile, y, f) {
    if (!tile) return;
    const { vw } = this.L;
    const off = -((this.scroll * f) % tile.cw);
    for (let x = off; x < vw; x += tile.cw) ctx.drawImage(tile.c, Math.floor(x), Math.round(y), Math.ceil(tile.cw) + 1, tile.ch);
    if (tile.fill) { ctx.fillStyle = tile.fill; ctx.fillRect(0, Math.round(y + tile.ch) - 1, vw, this.L.vh); }
  }

  /** Multiply-tint for time of day. Call with strength < 1 for gameplay layers. */
  tint(ctx, strength = 1) {
    const e = this.env;
    if (e.tint === '#ffffff' || e.tint === '#FFFFFF') return;
    const c = strength === 1 ? e.tint : lerpHex('#FFFFFF', e.tint, strength);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = c; ctx.fillRect(0, 0, this.L.vw, this.L.vh);
    ctx.globalCompositeOperation = 'source-over';
  }
}

function makeMirrorTile(im, h, dpr, fill) {
  if (!im || !im.img) return null;
  const w = Math.round(im.w * h / im.h);
  const c = document.createElement('canvas');
  c.width = Math.round(w * 2 * dpr); c.height = Math.round(h * dpr);
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(im.img, 0, 0, w * dpr, h * dpr);
  x.save(); x.translate(w * 2 * dpr, 0); x.scale(-1, 1); x.drawImage(im.img, 0, 0, w * dpr, h * dpr); x.restore();
  return { c, cw: w * 2, ch: h, fill };
}

function makeGroundTile(h, dpr) {
  const lip = Math.round(Math.min(18, h * 0.18));
  const ch = h + lip, cw = 240;
  const c = document.createElement('canvas');
  c.width = cw * dpr; c.height = ch * dpr;
  const x = c.getContext('2d');
  x.scale(dpr, dpr);
  const g = x.createLinearGradient(0, lip, 0, ch);
  g.addColorStop(0, '#91DC39'); g.addColorStop(1, '#5DB02A');
  x.fillStyle = g; x.fillRect(0, lip, cw, ch);
  // tufts along the top edge (tileable), outlined only along the top
  const tuft = () => {
    x.beginPath(); x.moveTo(0, lip + 4);
    for (let i = 0; i < 24; i++) {
      const bx = (i / 24) * cw;
      const tall = (i % 3 === 0 ? 1 : 0.55) * lip;
      x.lineTo(bx + 2, lip + 4 - tall); x.lineTo(bx + 5, lip + 4); x.lineTo(bx + cw / 24, lip + 4);
    }
  };
  x.fillStyle = '#91DC39'; tuft(); x.lineTo(cw, ch); x.lineTo(0, ch); x.closePath(); x.fill();
  x.strokeStyle = '#3E8E2A'; x.lineWidth = 2; x.lineJoin = 'round'; tuft(); x.stroke();
  x.fillStyle = 'rgba(53,23,53,0.12)';
  for (let i = 0; i < 14; i++) { x.beginPath(); x.ellipse((i * 37) % cw, lip + 10 + ((i * 13) % Math.max(4, h - 14)), 6, 2, 0, 0, 7); x.fill(); }
  // tiny daisies
  for (let i = 0; i < 4; i++) {
    const fx = 30 + i * 60, fy = lip + 8 + (i % 2) * 6;
    x.fillStyle = '#FFF8E7';
    for (let k = 0; k < 5; k++) { x.beginPath(); x.arc(fx + Math.cos(k * 1.26) * 3, fy + Math.sin(k * 1.26) * 3, 2.2, 0, 7); x.fill(); }
    x.fillStyle = '#FFAA00'; x.beginPath(); x.arc(fx, fy, 1.8, 0, 7); x.fill();
  }
  return { c, cw, ch, lip };
}

const hexCache = {};
function hexRgb(h) {
  if (hexCache[h]) return hexCache[h];
  const n = parseInt(h.slice(1), 16);
  return (hexCache[h] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]);
}
export function lerpHex(a, b, k) {
  if (k <= 0) return a; if (k >= 1) return b;
  const A = hexRgb(a), B = hexRgb(b);
  const r = (i) => Math.round(A[i] + (B[i] - A[i]) * k).toString(16).padStart(2, '0');
  return '#' + r(0) + r(1) + r(2);
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => t * t * (3 - 2 * t);
