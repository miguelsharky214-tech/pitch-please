// Sprite atlas loading + anchored drawing. Missing images degrade gracefully.

export class Sprites {
  constructor() { this.anims = {}; this.images = {}; this.ready = false; }

  async load(base = './') {
    let atlas;
    try { atlas = await (await fetch(base + 'assets/atlas.json')).json(); }
    catch (e) { console.warn('atlas missing', e); this.ready = true; return this; }
    this.atlas = atlas;
    const jobs = [];
    for (const [name, a] of Object.entries(atlas.animations)) {
      this.anims[name] = { ...a, img: null };
      jobs.push(loadImg(base + a.src).then((img) => { this.anims[name].img = img; }).catch(() => {}));
    }
    for (const [name, v] of Object.entries(atlas.images)) {
      if (Array.isArray(v)) {
        this.images[name] = v.map((c) => ({ ...c, img: null }));
        this.images[name].forEach((c) => jobs.push(loadImg(base + c.src).then((img) => { c.img = img; }).catch(() => {})));
      } else {
        this.images[name] = { ...v, img: null };
        jobs.push(loadImg(base + v.src).then((img) => { this.images[name].img = img; }).catch(() => {}));
      }
    }
    this.jobs = Promise.all(jobs);
    return this;
  }

  /** Resolve when the critical images (chicken + obstacles) are in. */
  critical(names) {
    return Promise.all(names.map((n) => new Promise((res) => {
      const t0 = performance.now();
      const chk = () => (this.anims[n]?.img || performance.now() - t0 > 4000 ? res() : setTimeout(chk, 30));
      chk();
    })));
  }

  has(name) { return !!this.anims[name]?.img; }
  frameCount(name) { return this.anims[name]?.frames || 1; }

  /**
   * Draw frame `f` of `name` with its anchor at (x, y).
   * scale: output px per atlas px. sx/sy: squash & stretch multipliers.
   */
  draw(ctx, name, f, x, y, scale, rot = 0, sx = 1, sy = 1, alpha = 1, flip = false) {
    const a = this.anims[name];
    if (!a || !a.img) return false;
    const fi = ((f % a.frames) + a.frames) % a.frames;
    ctx.save();
    if (alpha !== 1) ctx.globalAlpha *= alpha;
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    ctx.scale(scale * sx * (flip ? -1 : 1), scale * sy);
    ctx.drawImage(a.img, fi * a.w, 0, a.w, a.h, -a.ax, -a.ay, a.w, a.h);
    ctx.restore();
    return true;
  }

  /** Draw the top `frac` of a frame with its top-left at the given top-centre. */
  drawTopCrop(ctx, name, f, cx, top, scale, frac) {
    const a = this.anims[name];
    if (!a || !a.img) return false;
    const fi = f % a.frames;
    const h = a.h * frac;
    ctx.drawImage(a.img, fi * a.w, 0, a.w, h, cx - (a.w * scale) / 2, top, a.w * scale, h * scale);
    return true;
  }
}

export function loadImg(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = src;
  });
}
