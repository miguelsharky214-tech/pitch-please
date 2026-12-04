#!/usr/bin/env python3
"""Lossy palette compression (libimagequant) for runtime PNGs. Keeps alpha."""
import glob, os, sys
from PIL import Image
import imagequant
ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'assets')
before = after = 0
for d in ['chicken', 'obstacles', 'collectibles', 'effects', 'backgrounds']:
    for p in glob.glob(os.path.join(ROOT, d, '*.png')):
        b = os.path.getsize(p); before += b
        im = Image.open(p).convert('RGBA')
        q = imagequant.quantize_pil_image(im, dithering_level=0.8, max_colors=256, min_quality=70, max_quality=95)
        q.save(p + '.tmp.png', optimize=True)
        a = os.path.getsize(p + '.tmp.png')
        if a < b: os.replace(p + '.tmp.png', p); after += a
        else: os.remove(p + '.tmp.png'); after += b
print(f'{before/1024:.0f} KB -> {after/1024:.0f} KB')
