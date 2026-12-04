#!/usr/bin/env python3
"""
PITCH PLEASE! asset preparation utility.

Reads the original AI-generated sprite sheets from ./source and writes
clean, trimmed, anchor-normalised animation strips into ../../assets.

What it does (instead of blindly cutting equal rectangles):
  1. Removes near-invisible alpha noise (background contamination).
  2. Finds the real grid by scanning for empty gutters between sprites.
  3. Labels connected components inside every cell, keeps the sprite and
     (optionally) drops small detached "motion lines" that would jitter.
  4. Aligns every frame of an animation on a shared anchor
     (centroid or bottom-centre) so frames do not jump.
  5. Packs frames into a horizontal strip with transparent padding so
     neighbouring frames can never bleed in when scaled.
  6. Writes assets/atlas.json describing every animation.

Usage:  python3 tools/prepare-assets/prepare.py
Needs:  Pillow, numpy, scipy
"""
import json
import os

import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "source")
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "assets"))
CS = 0.66  # one shared scale for every Nugget animation -> no size popping
PAD = 4  # transparent padding around every frame (px, output scale)

atlas = {"animations": {}, "images": {}}


def load(name):
    im = np.array(Image.open(os.path.join(SRC, name)).convert("RGBA")).copy()
    a = im[:, :, 3]
    im[a < 14] = 0  # kill faint background noise
    return im


def runs(v, min_gap=12):
    out, s = [], None
    for i, x in enumerate(v):
        if x and s is None:
            s = i
        if not x and s is not None:
            out.append([s, i]); s = None
    if s is not None:
        out.append([s, len(v)])
    merged = []
    for r in out:  # merge runs separated by tiny gaps
        if merged and r[0] - merged[-1][1] < min_gap:
            merged[-1][1] = r[1]
        else:
            merged.append(r)
    return merged


def grid_cells(im):
    m = im[:, :, 3] > 20
    rows = [r for r in runs(m.any(1)) if r[1] - r[0] > 40]
    cols = [c for c in runs(m.any(0)) if c[1] - c[0] > 40]
    # Expand each band to the midpoint of the neighbouring gutter so that
    # thin detached sparkles belonging to the cell are not lost.
    def expand(b, size):
        res = []
        for i, (s, e) in enumerate(b):
            s2 = 0 if i == 0 else (b[i - 1][1] + s) // 2
            e2 = size if i == len(b) - 1 else (e + b[i + 1][0]) // 2
            res.append((s2, e2))
        return res
    return expand(rows, im.shape[0]), expand(cols, im.shape[1])


def isolate(cell, drop_small=0.0, keep_largest_only=False):
    """Return cell with only the wanted connected components."""
    a = cell[:, :, 3] > 20
    lab, n = ndimage.label(a, structure=np.ones((3, 3)))
    if n == 0:
        return cell
    areas = ndimage.sum(a, lab, range(1, n + 1))
    big = areas.max()
    keep = np.zeros(n + 1, bool)
    for i, ar in enumerate(areas, 1):
        if keep_largest_only:
            keep[i] = ar == big
        else:
            keep[i] = ar >= drop_small * big
    mask = keep[lab]
    mask = ndimage.binary_dilation(mask, iterations=3)  # keep AA edge
    out = cell.copy()
    out[~mask] = 0
    return out


def bbox(cell):
    a = cell[:, :, 3] > 10
    ys, xs = np.where(a)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def anchor_point(cell, mode):
    a = cell[:, :, 3] > 128
    ys, xs = np.where(a)
    x0, y0, x1, y1 = bbox(cell)
    if mode == "centroid":
        return xs.mean(), ys.mean()
    if mode == "bottom":
        return (x0 + x1) / 2.0, y1
    if mode == "top":
        return (x0 + x1) / 2.0, y0
    raise ValueError(mode)


def build_strip(name, cells, mode, target_h, fps, folder, note="", scale=None):
    """Align frames on a shared anchor, scale, pack into a strip."""
    anchors = [anchor_point(c, mode) for c in cells]
    boxes = [bbox(c) for c in cells]
    # extents relative to anchor
    left = max(ax - b[0] for (ax, ay), b in zip(anchors, boxes))
    right = max(b[2] - ax for (ax, ay), b in zip(anchors, boxes))
    up = max(ay - b[1] for (ax, ay), b in zip(anchors, boxes))
    down = max(b[3] - ay for (ax, ay), b in zip(anchors, boxes))
    fw, fh = int(np.ceil(left + right)), int(np.ceil(up + down))
    if scale is None:
        scale = target_h / fh
    ow, oh = int(round(fw * scale)) + PAD * 2, int(round(fh * scale)) + PAD * 2
    strip = Image.new("RGBA", (ow * len(cells), oh), (0, 0, 0, 0))
    for i, (c, (ax, ay)) in enumerate(zip(cells, anchors)):
        frame = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
        frame.paste(Image.fromarray(c), (int(round(left - ax)), int(round(up - ay))))
        frame = frame.resize((ow - PAD * 2, oh - PAD * 2), Image.LANCZOS)
        strip.paste(frame, (i * ow + PAD, PAD))
    rel = f"{folder}/{name}.png"
    strip.save(os.path.join(OUT, rel), optimize=True)
    atlas["animations"][name] = {
        "src": "assets/" + rel, "frames": len(cells), "w": ow, "h": oh,
        "pad": PAD,
        # anchor in output pixels (inside one frame)
        "ax": round(left * scale + PAD, 1), "ay": round(up * scale + PAD, 1),
        "fps": fps, "anchor": mode, "note": note, "scale": round(scale, 5),
    }
    return strip


def cells_of(im, row, cols=range(4), **kw):
    rws, cls = grid_cells(im)
    r = rws[row]
    out = []
    for ci in cols:
        c = cls[ci]
        out.append(isolate(im[r[0]:r[1], c[0]:c[1]], **kw))
    return out


def main():
    for d in ["chicken", "obstacles", "collectibles", "effects", "backgrounds"]:
        os.makedirs(os.path.join(OUT, d), exist_ok=True)

    # ---------------- Nugget (official main character) ----------------
    fl = load("flight.png")
    build_strip("chicken_hover", cells_of(fl, 0), "centroid", 0, 8, "chicken",
                "half-closed eyes, puckered humming mouth", scale=CS)
    build_strip("chicken_scream", cells_of(fl, 1), "centroid", 0, 12, "chicken",
                "enormous mouth - ascend / high pitch", scale=CS)
    build_strip("chicken_fall", cells_of(fl, 2), "centroid", 0, 12, "chicken",
                "panicked falling", scale=CS)
    crash = cells_of(fl, 3)
    build_strip("chicken_crash", crash[:2], "bottom", 0, 10, "chicken",
                "impact squash + flattened", scale=CS)
    build_strip("chicken_dizzy", crash[2:], "bottom", 0, 4, "chicken",
                "dizzy spiral eyes", scale=CS)

    # ---------------- Obstacles ----------------
    ob = load("obstacles.png")
    build_strip("hay_hanging", cells_of(ob, 0, drop_small=0.05), "centroid", 220, 6,
                "obstacles", "hanging bale with red ropes")
    build_strip("hay_ground", cells_of(ob, 1, drop_small=0.05), "bottom", 190, 6,
                "obstacles", "ground haystack")
    build_strip("windmill", cells_of(ob, 2, drop_small=0.05), "bottom", 260, 8,
                "obstacles", "red windmill (blades baked per frame)")
    build_strip("scarecrow", cells_of(ob, 3, drop_small=0.05), "bottom", 260, 5,
                "obstacles", "flailing scarecrow")

    # ---------------- Collectibles / effects ----------------
    ef = load("effects.png")
    build_strip("note_single", cells_of(ef, 0, drop_small=0.2), "centroid", 96, 8,
                "collectibles", "spinning golden note")
    build_strip("note_double", cells_of(ef, 1, drop_small=0.2), "centroid", 104, 8,
                "collectibles", "golden double note")
    fx = cells_of(ef, 2)
    build_strip("fx_sparkle", [fx[0], fx[3]], "centroid", 120, 12, "effects", "sparkle")
    build_strip("fx_burst", [fx[1]], "centroid", 150, 1, "effects", "star burst")
    build_strip("fx_ring", [fx[2]], "centroid", 150, 1, "effects", "star ring")
    fe = cells_of(ef, 3)
    build_strip("fx_poof", [fe[0]], "centroid", 120, 1, "effects", "dust poof")
    build_strip("fx_feather_boom", [fe[1]], "centroid", 190, 1, "effects", "feather explosion")
    build_strip("fx_feathers", [fe[2], fe[3]], "centroid", 150, 8, "effects", "floating feathers")

    # ---------------- Landscape layers ----------------
    ls = load("landscape.png")
    m = ls[:, :, 3] > 20
    bands = [r for r in runs(m.any(1), 20) if r[1] - r[0] > 60]
    names = ["clouds", "hills", "farmland", "fence"]
    widths = {"hills": 1200, "farmland": 1200, "fence": 1100}
    for name, (y0, y1) in zip(names, bands):
        band = ls[y0:y1]
        if name == "clouds":
            a = band[:, :, 3] > 20
            lab, n = ndimage.label(a, structure=np.ones((3, 3)))
            objs = ndimage.find_objects(lab)
            clouds = []
            for i, sl in enumerate(objs, 1):
                if (sl[0].stop - sl[0].start) < 30:
                    continue
                sub = band[sl].copy()
                sub[lab[sl] != i] = 0
                clouds.append(sub)
            clouds.sort(key=lambda c: -c.shape[1])
            meta = []
            for i, c in enumerate(clouds):
                img = Image.fromarray(c)
                sc = 0.75
                img = img.resize((int(img.width * sc), int(img.height * sc)), Image.LANCZOS)
                rel = f"backgrounds/cloud_{i}.png"
                img.save(os.path.join(OUT, rel), optimize=True)
                meta.append({"src": "assets/" + rel, "w": img.width, "h": img.height})
            atlas["images"]["clouds"] = meta
            continue
        x0, x1 = np.where(band[:, :, 3].max(0) > 20)[0][[0, -1]]
        band = band[:, x0:x1 + 1]
        img = Image.fromarray(band)
        tw = widths[name]
        img = img.resize((tw, int(img.height * tw / img.width)), Image.LANCZOS)
        rel = f"backgrounds/{name}.png"
        img.save(os.path.join(OUT, rel), optimize=True)
        atlas["images"][name] = {"src": "assets/" + rel, "w": img.width, "h": img.height,
                                 "tile": "mirror"}

    with open(os.path.join(OUT, "atlas.json"), "w") as f:
        json.dump(atlas, f, indent=1)
    print("wrote", len(atlas["animations"]), "animations,", len(atlas["images"]), "image groups")


if __name__ == "__main__":
    main()
