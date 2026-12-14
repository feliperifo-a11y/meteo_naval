#!/usr/bin/env python3
"""Paso 1: arma una muestra de entrenamiento por cada carta de 2026 (entrada GFS + frentes del analista).

Entrada (x): el mismo campo que usó el analista. La carta de las 18 UTC se dibuja sobre el GFS de las 12 UTC a 6 horas
(así lo indica el pie de cada carta), de modo que para cada carta se baja el GFS 0,25° de la corrida 6 horas anterior,
plazo f006, desde el archivo público de NOAA en AWS (sin cuenta). Solo se bajan los 27 campos que usa FrontFinder
(descarga parcial con el índice .idx), en el orden de su entrenamiento:
  para 1000, 925, 850, 700, 500 y 300 hPa: θe, u, v, q · luego u y v a 10 m y el geopotencial de superficie.
Etiqueta (y): los frentes extraídos por color de la carta (etiquetas_2026/frentes_2026.json), llevados a la grilla de
0,25° y engrosados un punto (≈ 28 km), como en el entrenamiento original de FrontFinder. Clases 1 CF, 2 WF, 3 SF, 4 OF.
Máscara (m): 1 donde la carta tiene área dibujada. Fuera de ella no se sabe si hay frentes y no cuenta en la pérdida.

Uso:  python preparar.py            (todas las cartas; retoma donde quedó)
      python preparar.py --max 5    (prueba con pocas)
"""
import argparse
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path

import numpy as np
import requests
from scipy.ndimage import binary_dilation

sys.path.insert(0, str(Path(__file__).resolve().parent))
from comun import (CLASE, LATS, LAT0, LON0, MUESTRAS, NIVELES, NX, NY, PASO, cargar_etiquetas, hora_valida,  # noqa: E402
                   mascara_cobertura, theta_e)

GFS = "https://noaa-gfs-bdp-pds.s3.amazonaws.com"
CAB = {"User-Agent": "MeteoIA/1.0 (aprendizaje de frentes; uso no comercial)"}
S = requests.Session()
S.headers.update(CAB)
# Recorte de la grilla global GFS 0,25° (721 × 1440, de 90° N a 90° S y de 0° a 359,75° E)
F0 = int(round((90 - LAT0) / PASO))
C0 = int(round((LON0 % 360) / PASO))


def campos():
    lista = []
    for lev in NIVELES:
        for var in ("TMP", "SPFH", "UGRD", "VGRD", "RH"):
            lista.append((var, f"{lev} mb"))
    return lista + [("UGRD", "10 m above ground"), ("VGRD", "10 m above ground"), ("HGT", "surface")]


def get(url, **kw):
    for i in range(4):
        try:
            r = S.get(url, timeout=90, **kw)
            r.raise_for_status()
            return r
        except Exception:
            if i == 3:
                raise
            time.sleep(3 * (i + 1))


def decodificar(datos):
    import eccodes
    h = eccodes.codes_new_from_message(datos)
    try:
        ni, nj = eccodes.codes_get(h, "Ni"), eccodes.codes_get(h, "Nj")
        v = eccodes.codes_get_values(h).reshape(nj, ni)
    finally:
        eccodes.codes_release(h)
    return v[F0:F0 + NY, C0:C0 + NX].astype(np.float32)


def bajar_gfs(t_valido):
    run = t_valido - timedelta(hours=6)
    d, h = run.strftime("%Y%m%d"), run.strftime("%H")
    url = f"{GFS}/gfs.{d}/{h}/atmos/gfs.t{h}z.pgrb2.0p25.f006"
    lineas = get(url + ".idx").text.strip().splitlines()
    pos = {}
    for i, l in enumerate(lineas):
        p = l.split(":")
        clave = (p[3], p[4])
        if clave not in pos:
            fin = int(lineas[i + 1].split(":")[1]) - 1 if i + 1 < len(lineas) else ""
            pos[clave] = (int(p[1]), fin)
    out = {}
    for var, niv in campos():
        if (var, niv) not in pos:
            continue
        a, b = pos[(var, niv)]
        out[(var, niv)] = decodificar(get(url, headers={"Range": f"bytes={a}-{b}"}).content)
    return out, f"GFS {d} {h}Z f006"


def q_desde_rh(rh, t, p_hpa):
    es = 6.112 * np.exp(17.67 * (t - 273.15) / (t - 29.65))
    e = np.clip(rh, 0, 100) / 100.0 * es
    return 0.622 * e / (p_hpa - 0.378 * e)


def apilar(c):
    canales = []
    for lev in NIVELES:
        t = c[("TMP", f"{lev} mb")]
        q = c.get(("SPFH", f"{lev} mb"))
        if q is None:
            q = q_desde_rh(c[("RH", f"{lev} mb")], t, float(lev))
        canales += [theta_e(t, q, float(lev)), c[("UGRD", f"{lev} mb")], c[("VGRD", f"{lev} mb")], q]
    canales += [c[("UGRD", "10 m above ground")], c[("VGRD", "10 m above ground")], c[("HGT", "surface")] * 9.80665]
    x = np.stack(canales, -1)
    if not np.isfinite(x).all():
        raise RuntimeError("valores no finitos")
    return x


def etiqueta(v):
    y = np.zeros((NY, NX), np.uint8)
    for nombre in ("SF", "WF", "OF", "CF"):          # el frío al final: en un punto triple queda frío
        if nombre not in v["clases"]:
            continue
        ll = np.asarray(v["clases"][nombre]["latlon"], float)
        i = np.rint((LAT0 - ll[:, 0]) / PASO).astype(int)
        j = np.rint((ll[:, 1] - LON0) / PASO).astype(int)
        ok = (i >= 0) & (i < NY) & (j >= 0) & (j < NX)
        m = np.zeros((NY, NX), bool)
        m[i[ok], j[ok]] = True
        m = binary_dilation(m, iterations=1)
        y[m] = CLASE[nombre]
    return y


def una(item, cobertura):
    k, v = item
    t = hora_valida(v)
    destino = MUESTRAS / f"{t:%Y%m%d%H}.npz"
    if destino.exists():
        return "ya estaba"
    try:
        c, origen = bajar_gfs(t)
        x = apilar(c)
    except Exception as e:
        return f"{t:%Y-%m-%d %H}Z sin GFS: {e!r}"[:160]
    y = etiqueta(v)
    tmp = destino.with_suffix(".part.npz")
    np.savez_compressed(tmp, x=x.astype(np.float16), y=y, m=cobertura.astype(np.uint8),
                        carta=k, valida=t.strftime("%Y-%m-%dT%HZ"), origen=origen)
    tmp.replace(destino)
    return "ok"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max", type=int)
    a = ap.parse_args()
    MUESTRAS.mkdir(parents=True, exist_ok=True)
    et = sorted(cargar_etiquetas().items(), key=lambda kv: hora_valida(kv[1]))
    if a.max:
        et = et[:a.max]
    cob = mascara_cobertura()
    print(f"{len(et)} cartas · grilla {NY} × {NX} · cobertura de la carta {cob.mean():.0%}", flush=True)
    n = {"ok": 0, "ya estaba": 0, "error": 0}
    with ThreadPoolExecutor(4) as ex:
        for i, r in enumerate(ex.map(lambda it: una(it, cob), et), 1):
            if r in n:
                n[r] += 1
            else:
                n["error"] += 1
                print("  ", r, flush=True)
            if i % 25 == 0 or i == len(et):
                print(f"{i}/{len(et)} · nuevas {n['ok']} · ya estaban {n['ya estaba']} · errores {n['error']}", flush=True)
    print("Muestras en", MUESTRAS)


if __name__ == "__main__":
    main()
