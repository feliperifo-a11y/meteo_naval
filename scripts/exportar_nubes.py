#!/usr/bin/env python3
"""Nubosidad del WRF propio (Mac mini M6) → data/nubes_mia/: un PNG por dominio y plazo + indice.json

Hermano de exportar_viento.py: usa la misma malla regular que el viento (lee data/viento_mia/indice.json para tomar
lat0, dlat, nlat, lon0, dlon y nlon de cada dominio) y los mismos plazos, así la página los superpone sin desajustes.

Fracción de nubes de WRF (CLDFRA, 0 a 1) agrupada por altura sobre el terreno, como el diagnóstico estándar:
  - baja: superficie a 2000 m   → canal rojo
  - media: 2000 a 6000 m        → canal verde
  - alta: sobre 6000 m          → canal azul
En cada columna se toma el máximo de la capa (superposición máxima). Cada valor va en un byte (fracción × 255) y el
alfa marca dónde hay dato (255) o no (0). Además se guarda la altura de la base de la nube (primer nivel con
CLDFRA ≥ 0,5) en un segundo PNG: base_<dominio>_<fecha>.png, en decenas de metros en rojo y verde (hasta 655 km, de
sobra) y alfa 255 donde hay base bajo 4000 m.

Uso, después de exportar_viento.py y antes de publicar:
    python3 scripts/exportar_nubes.py --wrf /ruta/a/los/wrfout --repo /ruta/a/meteo_naval
Requiere netCDF4, numpy y Pillow.
"""
import argparse
import glob
import json
import os
from datetime import datetime, timezone

import netCDF4 as N
import numpy as np
from PIL import Image

G = 9.81
CAPAS = (("baja", 0, 2000), ("media", 2000, 6000), ("alta", 6000, 1e9))
UMBRAL_BASE = 0.5
BASE_MAX_M = 4000


def leer_tiempos(nc):
    t = nc.variables["Times"][:]
    return [datetime.strptime(b"".join(x).decode(), "%Y-%m-%d_%H:%M:%S").replace(tzinfo=timezone.utc) for x in t]


def a_malla(lat, lon, campo, g):
    """Promedia una variable 2D del WRF sobre la malla regular g (misma del viento) y rellena huecos de una celda."""
    i = np.rint((lat - g["lat0"]) / g["dlat"]).astype(int)
    j = np.rint((lon - g["lon0"]) / g["dlon"]).astype(int)
    ok = (i >= 0) & (i < g["nlat"]) & (j >= 0) & (j < g["nlon"]) & np.isfinite(campo)
    s = np.zeros((g["nlat"], g["nlon"])); n = np.zeros_like(s)
    np.add.at(s, (i[ok], j[ok]), campo[ok]); np.add.at(n, (i[ok], j[ok]), 1)
    out = np.where(n > 0, s / np.maximum(n, 1), np.nan)
    for _ in range(2):                                        # la malla de 12 km deja celdas sin punto: se rellenan
        hueco = np.isnan(out)
        if not hueco.any():
            break
        # Vecinos sin envolver: fuera del dominio se usa NaN, no la fila o columna del borde opuesto (np.roll envolvía).
        p = np.pad(out, 1, constant_values=np.nan)
        pila = np.stack([p[1 + di:1 + di + out.shape[0], 1 + dj:1 + dj + out.shape[1]]
                         for di in (-1, 0, 1) for dj in (-1, 0, 1) if di or dj])
        prom = np.nanmean(np.where(np.isfinite(pila), pila, np.nan), axis=0) if np.isfinite(pila).any() else out
        out = np.where(hueco, prom, out)
    return out


def png_rgba(canales, valido, ruta):
    h, w = valido.shape
    img = np.zeros((h, w, 4), np.uint8)
    for k, c in enumerate(canales):
        img[..., k] = np.clip(np.rint(np.nan_to_num(c) * 255), 0, 255)
    img[..., 3] = np.where(valido, 255, 0)
    Image.fromarray(img).save(ruta, optimize=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--wrf", required=True, help="carpeta con los wrfout_d0?_* de la corrida")
    ap.add_argument("--repo", required=True, help="raíz del repositorio meteo_naval")
    ap.add_argument("--viento", default="viento_mia", help="carpeta de data/ con el viento (da malla y plazos)")
    ap.add_argument("--salida", default="nubes_mia", help="carpeta de data/ donde dejar la nubosidad")
    a = ap.parse_args()
    ind_v = json.load(open(os.path.join(a.repo, "data", a.viento, "indice.json"), encoding="utf-8"))
    mallas, plazos = {}, set()
    for c in ind_v["campos"]:
        mallas[c["dominio"]] = {k: c[k] for k in ("lat0", "dlat", "nlat", "lon0", "dlon", "nlon", "resolucion")}
        plazos.add(c["valido"])
    sal = os.path.join(a.repo, "data", a.salida)
    os.makedirs(sal, exist_ok=True)
    for f in glob.glob(os.path.join(sal, "*.png")):
        os.remove(f)
    campos = []
    for ruta in sorted(glob.glob(os.path.join(a.wrf, "wrfout_d0*"))):
        dom = os.path.basename(ruta).split("_")[1]
        if dom not in mallas:
            continue
        g = mallas[dom]
        with N.Dataset(ruta) as nc:
            lat, lon = nc.variables["XLAT"][0], nc.variables["XLONG"][0]
            hgt = nc.variables["HGT"][0]
            for k, t in enumerate(leer_tiempos(nc)):
                valido = t.strftime("%Y-%m-%dT%H:%M:%SZ")
                if valido not in plazos:
                    continue
                cf = np.asarray(nc.variables["CLDFRA"][k])                          # (nivel, y, x)
                z = (np.asarray(nc.variables["PH"][k]) + np.asarray(nc.variables["PHB"][k])) / G
                zm = 0.5 * (z[1:] + z[:-1]) - hgt                                    # altura sobre el terreno
                capas = [np.where((zm >= lo) & (zm < hi), cf, 0).max(axis=0) for _, lo, hi in CAPAS]
                con = cf >= UMBRAL_BASE
                hay = con.any(axis=0)
                base = np.where(hay, np.take_along_axis(zm, con.argmax(axis=0)[None], 0)[0], np.nan)
                base = np.where(base <= BASE_MAX_M, base, np.nan)
                mm = [a_malla(lat, lon, c, g) for c in capas]
                mb = a_malla(lat, lon, base, g)
                ok = np.isfinite(mm[0])
                nombre = f"{dom}_{t:%Y%m%d_%H%M%S}.png"
                png_rgba(mm, ok, os.path.join(sal, nombre))
                d = np.clip(np.rint(np.nan_to_num(mb) / 10), 0, 65535).astype(np.uint16)
                img = np.zeros(d.shape + (4,), np.uint8)
                img[..., 0], img[..., 1], img[..., 3] = d >> 8, d & 255, np.where(np.isfinite(mb), 255, 0)
                Image.fromarray(img).save(os.path.join(sal, "base_" + nombre), optimize=True)
                campos.append({"archivo": nombre, "base": "base_" + nombre, "dominio": dom, "valido": valido, **g})
    if not campos:
        raise SystemExit("exportar_nubes: no encontré wrfout con los plazos del viento")
    json.dump({"fuente": ind_v.get("fuente", "WRF propio").replace("viento a 10 m", "nubosidad (CLDFRA)"),
               "ciclo": ind_v.get("ciclo"), "dominio": ind_v.get("dominio", "chile"), "generado": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
               "capas": {"rojo": "baja (0–2000 m)", "verde": "media (2000–6000 m)", "azul": "alta (> 6000 m)"},
               "base": {"unidad": "m", "escala": 10, "umbral_cldfra": UMBRAL_BASE, "max_m": BASE_MAX_M},
               "campos": sorted(campos, key=lambda c: (c["valido"], c["dominio"]))},
              open(os.path.join(sal, "indice.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"exportar_nubes: {len(campos)} campos en {sal}")


if __name__ == "__main__":
    main()
