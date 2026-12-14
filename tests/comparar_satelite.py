#!/usr/bin/env python3
"""Lámina de comparación (solo para pruebas): capa actual de Directemar vs. capa propia GOES-19, sobre la costa.
Uso: python tests/comparar_satelite.py prueba   → prueba/comparacion_ir.jpg y prueba/comparacion_vis.jpg"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

RAIZ = Path(__file__).resolve().parent.parent
BASE = Path(sys.argv[1] if len(sys.argv) > 1 else "prueba")
LAND = json.loads((RAIZ / "data/geo/land.json").read_text())


def dec6(s):
    pts, i, la, lo = [], 0, 0, 0
    while i < len(s):
        for k in range(2):
            r = sh = 0
            while True:
                b = ord(s[i]) - 63; i += 1; r |= (b & 31) << sh; sh += 5
                if b < 32: break
            d = ~(r >> 1) if r & 1 else r >> 1
            if k == 0: la += d
            else: lo += d
        pts.append((la / 1e6, lo / 1e6))
    return pts


def panel(png, meta, titulo, ancho=900):
    m = json.loads(Path(meta).read_text())
    (S, O), (N, E) = m["limites"]
    im = Image.open(png).convert("RGBA")
    W, H = im.size
    fondo = Image.new("RGBA", im.size, (24, 44, 66, 255)); fondo.alpha_composite(im)
    d = ImageDraw.Draw(fondo)
    ym = lambda la: np.log(np.tan(np.pi / 4 + np.radians(la) / 2))
    y0, y1 = ym(S), ym(N)
    xy = lambda la, lo: ((lo - O) / (E - O) * W, (y1 - ym(la)) / (y1 - y0) * H)
    for c in LAND:
        for poly in c["p"]:
            for r in poly:
                p = dec6(r)
                if any(S - 5 < a < N + 5 and O - 5 < b < E + 5 for a, b in p):
                    d.line([xy(a, b) for a, b in p], fill=(250, 200, 60, 255), width=2)
    for lo in range(-130, -39, 10):
        d.line([xy(N, lo), xy(S, lo)], fill=(255, 255, 255, 70), width=1)
    for la in range(-70, 1, 10):
        d.line([xy(la, O), xy(la, E)], fill=(255, 255, 255, 70), width=1)
    fondo = fondo.convert("RGB").resize((ancho, int(ancho * H / W)), Image.LANCZOS)
    cab = Image.new("RGB", (ancho, 64), (12, 22, 34)); dc = ImageDraw.Draw(cab)
    try: f = ImageFont.truetype("DejaVuSans-Bold.ttf", 22); f2 = ImageFont.truetype("DejaVuSans.ttf", 17)
    except Exception: f = f2 = ImageFont.load_default()
    dc.text((14, 6), titulo, fill=(255, 255, 255), font=f)
    dc.text((14, 36), f"{m.get('satelite', '')} · imagen {m.get('hora')} UTC", fill=(190, 210, 230), font=f2)
    out = Image.new("RGB", (ancho, fondo.height + 64)); out.paste(cab, (0, 0)); out.paste(fondo, (0, 64))
    return out


for tipo, png, js in (("ir", "satelite_ir.png", "satelite.json"), ("vis", "satelite_vis.png", "satelite_vis.json")):
    try:
        a = panel(BASE / "directemar" / png, BASE / "directemar" / js, "Actual · Directemar")
        b = panel(BASE / "goes" / png, BASE / "goes" / js, "Propia · GOES-19 (NOAA)")
    except Exception as e:
        print(tipo, "sin comparación:", e); continue
    lam = Image.new("RGB", (a.width + b.width + 12, max(a.height, b.height)), (0, 0, 0))
    lam.paste(a, (0, 0)); lam.paste(b, (a.width + 12, 0))
    lam.save(BASE / f"comparacion_{tipo}.jpg", quality=86)
    print("Lámina", tipo, lam.size)
