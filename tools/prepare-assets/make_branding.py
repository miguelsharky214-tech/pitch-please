#!/usr/bin/env python3
"""Render og-image.png and app icons with headless Chrome.
Usage: serve the repo root on :8123, then  python3 tools/prepare-assets/make_branding.py"""
import asyncio, base64, io, os, sys
from playwright.async_api import async_playwright
from PIL import Image
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'assets', 'branding')
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME)
        pg = await b.new_page()
        await pg.goto('http://localhost:8123/tools/prepare-assets/branding.html')
        await pg.wait_for_function('window.__done', timeout=30000)
        for cid in ['og', 'icon']:
            data = await pg.evaluate(f"document.getElementById('{cid}').toDataURL('image/png')")
            im = Image.open(io.BytesIO(base64.b64decode(data.split(',')[1]))).convert('RGB')
            if cid == 'og':
                im.save(os.path.join(OUT, 'og-image.png'), optimize=True)
            else:
                for s in (512, 192, 180, 32):
                    im.resize((s, s), Image.LANCZOS).save(os.path.join(OUT, f'icon-{s}.png'), optimize=True)
        await b.close()
asyncio.run(main())
