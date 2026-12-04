// Score cards + Web Share with fallbacks.
import { CONFIG, PALETTE } from './config.js';
import { FONT, roundRect } from './renderer.js';

export function gameUrl() {
  // Use the live URL when served from it; otherwise the configured public URL.
  const here = location.origin + location.pathname.replace(/index\.html$/, '');
  return /^https:/.test(here) && !/localhost|127\.0\.0\.1/.test(here) ? here : CONFIG.gameUrl;
}

export function challengeText(r) {
  const how = r.mode === 'voice' ? 'using only my voice' : 'in touch mode';
  return `PITCH PLEASE! I passed ${r.score} obstacle${r.score === 1 ? '' : 's'} ${how}. Can you beat me? ${gameUrl()}`;
}

export function makeCard(r, sp) {
  const W = 1080, H = 1350;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const g = c.createLinearGradient(0, 0, 0, H * 0.7);
  g.addColorStop(0, PALETTE.skyTop); g.addColorStop(1, PALETTE.skyBottom);
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  const cl = sp.images.clouds || [];
  [[60, 300, 0.9], [640, 230, 0.7], [700, 560, 0.55]].forEach(([x, y, s], i) => { const k = cl[i]; if (k?.img) c.drawImage(k.img, x, y, k.w * s * 1.3, k.h * s * 1.3); });
  const strip = (im, y, h) => { if (!im?.img) return; const w = im.w * h / im.h; for (let x = -40; x < W; x += w) c.drawImage(im.img, x, y, w, h); };
  strip(sp.images.hills, H * 0.66, 190);
  strip(sp.images.farmland, H * 0.72, 230);
  c.fillStyle = '#7ccc3c'; c.fillRect(0, H * 0.72 + 228, W, H);
  strip(sp.images.fence, H * 0.83, 200);

  const stroked = (txt, x, y, size, fill, rot = 0, lw = 0.2) => {
    c.save(); c.translate(x, y); c.rotate(rot);
    c.font = `700 ${size}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.lineWidth = size * lw; c.strokeStyle = PALETTE.outline;
    c.strokeText(txt, 0, size * 0.07); c.strokeText(txt, 0, 0);
    c.fillStyle = fill; c.fillText(txt, 0, 0); c.restore();
  };
  stroked('PITCH', W / 2, 120, 130, PALETTE.ivory, -0.04);
  stroked('PLEASE!', W / 2, 250, 150, PALETTE.yellow, 0.03);
  c.font = `700 40px ${FONT}`;
  c.fillStyle = PALETTE.outline; roundRect(c, W / 2 - 200, 335, 400, 62, 31); c.fill();
  c.fillStyle = PALETTE.ivory; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('Hum. Fly. Panic.', W / 2, 367);

  // Nugget
  const anim = r.score >= 10 ? 'chicken_scream' : 'chicken_dizzy';
  const a = sp.anims[anim];
  if (a?.img) {
    const s = 360 / (sp.anims.chicken_hover.w - 8);
    if (a.anchor === 'bottom') sp.draw(c, anim, 1, 290, 800, s); else sp.draw(c, anim, 0, 300, 600, s, -0.2);
  }
  stroked(r.score >= 10 ? 'EEEEE!' : 'BONK!', 300, r.score >= 10 ? 430 : 500, 70, PALETTE.ivory, -0.25);

  // score bubble
  c.fillStyle = PALETTE.ivory; c.strokeStyle = PALETTE.outline; c.lineWidth = 10;
  roundRect(c, 560, 430, 460, 340, 50); c.fill(); c.stroke();
  stroked(String(r.score), 790, 560, 190, PALETTE.yellow, 0, 0.14);
  c.fillStyle = PALETTE.outline; c.font = `700 40px ${FONT}`;
  c.fillText(r.score === 1 ? 'OBSTACLE' : 'OBSTACLES', 790, 690);
  c.font = `600 30px ${FONT}`; c.fillText(r.mode === 'voice' ? 'with only my voice' : 'in touch mode', 790, 735);

  // rank pill
  c.font = `700 46px ${FONT}`;
  const rw = c.measureText(r.rank).width + 80;
  c.fillStyle = PALETTE.danger; roundRect(c, W / 2 - rw / 2, 820, rw, 84, 42); c.fill();
  c.lineWidth = 8; c.strokeStyle = PALETTE.outline; c.stroke();
  c.fillStyle = PALETTE.ivory; c.fillText(r.rank, W / 2, 864);

  stroked('Can you beat me?', W / 2, 1010, 84, PALETTE.ivory, -0.02);
  c.fillStyle = 'rgba(53,23,53,0.88)'; roundRect(c, 90, 1210, W - 180, 86, 43); c.fill();
  c.fillStyle = PALETTE.ivory; c.font = `600 34px ${FONT}`;
  c.fillText(gameUrl().replace(/^https?:\/\//, ''), W / 2, 1254);
  return cv;
}

export async function shareResult(r, sp, ui) {
  const cv = makeCard(r, sp);
  const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
  const text = challengeText(r);
  const file = blob ? new File([blob], `pitch-please-${r.score}.png`, { type: 'image/png' }) : null;
  try {
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], text, title: 'PITCH PLEASE!' });
      return;
    }
    if (navigator.share && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
      await navigator.share({ title: 'PITCH PLEASE!', text, url: gameUrl() });
      return;
    }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  // fallback sheet
  const url = blob ? URL.createObjectURL(blob) : cv.toDataURL();
  ui.el.shareImg.src = url;
  ui.el.shStatus.textContent = '';
  ui.screen('shareSheet', true);
  const status = (t) => { ui.el.shStatus.textContent = t; };
  const copy = async (t, ok) => { try { await navigator.clipboard.writeText(t); status(ok); } catch (e) { status('Copy failed — long-press to copy: ' + t); } };
  document.getElementById('shCopyText').onclick = () => copy(text, 'Challenge copied!');
  document.getElementById('shCopyLink').onclick = () => copy(gameUrl(), 'Link copied!');
  document.getElementById('shDownload').onclick = () => {
    const a = document.createElement('a'); a.href = url; a.download = `pitch-please-${r.score}.png`; document.body.appendChild(a); a.click(); a.remove();
    status('Score card downloaded.');
  };
  document.getElementById('shClose').onclick = () => ui.screen('shareSheet', false);
}
