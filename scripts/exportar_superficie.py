#!/usr/bin/env python3
"""Superficie del WRF propio (Mac mini M6) → data/nubes_mia/superficie/ (dentro de la carpeta que el sitio ya publica): un PNG por dominio y plazo + indice.json

Hermano de exportar_nubes.py: usa la misma malla regular y los mismos plazos que el viento (lee el indice.json del
viento), así la página ia.html puede leer los tres campos en el mismo punto. Alimenta el recuadro de condiciones que
aparece al pasar el cursor sobre el mapa en las vistas WRF MIA y WRF MIA Antártica.

Canales del PNG (un byte cada uno; el alfa marca dónde hay dato, 255, o no, 0):
  - rojo:  temperatura a 2 m (T2), °C = -60 + 0,5 × valor                        (-60 a 67,5 °C)
  - verde: presión reducida al nivel del mar, hPa = 900 + 0,6 × valor            (900 a 1053 hPa)
  - azul:  precipitación total (RAINC + RAINNC + RAINSH) acumulada desde el plazo publicado anterior,
           mm = (valor / 16)²                                                    (0 a 254 mm)
La reducción al nivel del mar es la hipsométrica con temperatura virtual media de la capa (T2 en superficie y
gradiente estándar de 6,5 K/km hasta el nivel del mar). Sobre terreno alto es una aproximación, como en cualquier
reducción; sobre el mar y la costa, donde se usa el producto, coincide con PSFC.

Uso, después de exportar_viento.py y exportar_nubes.py, y antes de publicar:
    python3 scripts/exportar_superficie.py --wrf /ruta/a/los/wrfout --repo /ruta/a/meteo_naval
    python3 scripts/exportar_superficie.py --wrf /ruta/antartica --repo /ruta/a/meteo_naval \\
        --viento nubes_mia/antartica/viento --salida nubes_mia/antartica/superficie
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

from exportar_nubes import a_malla, leer_tiempos

G, RD, GAMMA = 9.80665, 287.05, 0.0065
COD = {"t2": {"canal": "rojo", "offset": -60.0, "paso": 0.5, "unidad": "°C"},
       "slp": {"canal": "verde", "offset": 900.0, "paso": 0.6, "unidad": "hPa"},
       "precip": {"canal": "azul", "raiz": 16, "unidad": "mm"}}


def presion_nmm(psfc, t2, q2, hgt):
    """Presión reducida al nivel del mar (hPa) por la ecuación hipsométrica."""
    tv = t2 * (1 + 0.61 * np.maximum(q2, 0))                 # temperatura virtual en superficie (K)
    tv_media = tv + GAMMA * hgt / 2                          # media de la capa entre superficie y nivel del mar
    return psfc * np.exp(G * hgt / (RD * tv_media)) / 100


def lluvia(nc, k):
    tot = 0
    for v in ("RAINC", "RAINNC", "RAINSH"):
        if v in nc.variables:
            tot = tot + np.asarray(nc.variables[v][k], dtype=float)
    return tot


def codificar(t2c, slp, pp, valido, ruta):
    img = np.zeros(valido.shape + (4,), np.uint8)
    img[..., 0] = np.clip(np.rint((np.nan_to_num(t2c) - COD["t2"]["offset"]) / COD["t2"]["paso"]), 0, 255)
    img[..., 1] = np.clip(np.rint((np.nan_to_num(slp, nan=900) - COD["slp"]["offset"]) / COD["slp"]["paso"]), 0, 255)
    img[..., 2] = np.clip(np.rint(np.sqrt(np.maximum(np.nan_to_num(pp), 0)) * COD["precip"]["raiz"]), 0, 255)
    img[..., 3] = np.where(valido, 255, 0)
    Image.fromarray(img).save(ruta, optimize=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--wrf", required=True, help="carpeta con los wrfout_d0?_* de la corrida")
    ap.add_argument("--repo", required=True, help="raíz del repositorio meteo_naval")
    ap.add_argument("--viento", default="viento_mia", help="carpeta de data/ con el viento (da malla y plazos)")
    ap.add_argument("--salida", default="nubes_mia/superficie", help="carpeta de data/ donde dejar la superficie")
    a = ap.parse_args()
    ind_v = json.load(open(os.path.join(a.repo, "data", a.viento, "indice.json"), encoding="utf-8"))
    mallas, plazos = {}, set()
    for c in ind_v["campos"]:
        mallas[c["dominio"]] = {k: c[k] for k in ("lat0", "dlat", "nlat", "lon0", "dlon", "nlon", "resolucion")}
        plazos.add(c["valido"])
    orden = sorted(plazos)
    sal = os.path.join(a.repo, "data", a.salida)
    os.makedirs(sal, exist_ok=True)
    for f in glob.glob(os.path.join(sal, "*.png")):
        os.remove(f)
    # Un dominio puede venir en un wrfout único o en uno por hora: se juntan todos sus tiempos antes de restar
    # la lluvia acumulada entre plazos.
    archivos = {}
    for ruta in sorted(glob.glob(os.path.join(a.wrf, "wrfout_d0*"))):
        dom = os.path.basename(ruta).split("_")[1]
        if dom in mallas:
            archivos.setdefault(dom, []).append(ruta)
    campos, horas = [], set()
    for dom, rutas in archivos.items():
        g = mallas[dom]
        acum = {}                                            # valido → lluvia acumulada desde el inicio (malla WRF)
        for ruta in rutas:
            with N.Dataset(ruta) as nc:
                lat, lon = nc.variables["XLAT"][0], nc.variables["XLONG"][0]
                hgt = np.asarray(nc.variables["HGT"][0], dtype=float)
                for k, t in enumerate(leer_tiempos(nc)):
                    valido = t.strftime("%Y-%m-%dT%H:%M:%SZ")
                    if valido not in plazos:
                        continue
                    acum[valido] = lluvia(nc, k)
                    t2 = np.asarray(nc.variables["T2"][k], dtype=float)
                    q2 = np.asarray(nc.variables["Q2"][k], dtype=float) if "Q2" in nc.variables else np.zeros_like(t2)
                    slp = presion_nmm(np.asarray(nc.variables["PSFC"][k], dtype=float), t2, q2, hgt)
                    previo = orden[orden.index(valido) - 1] if orden.index(valido) > 0 else None
                    pp = acum[valido] - acum[previo] if previo in acum else acum[valido]
                    if previo in acum:
                        h = (datetime.fromisoformat(valido.replace("Z", "+00:00")) - datetime.fromisoformat(previo.replace("Z", "+00:00"))).total_seconds() / 3600
                        horas.add(round(h))
                    mt, mp, mr = (a_malla(lat, lon, np.asarray(x, dtype=float), g) for x in (t2 - 273.15, slp, pp))
                    ok = np.isfinite(mt) & np.isfinite(mp)
                    nombre = f"{dom}_{t:%Y%m%d_%H%M%S}.png"
                    codificar(mt, mp, mr, ok, os.path.join(sal, nombre))
                    campos.append({"archivo": nombre, "dominio": dom, "valido": valido, **g})
    if not campos:
        raise SystemExit("exportar_superficie: no encontré wrfout con los plazos del viento")
    json.dump({"fuente": ind_v.get("fuente", "WRF propio").replace("viento a 10 m", "superficie (T2, PNMM, precipitación)"),
               "ciclo": ind_v.get("ciclo"), "dominio": ind_v.get("dominio", "chile"),
               "generado": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
               "codificacion": COD, "precip_horas": max(horas) if horas else 6,
               "campos": sorted(campos, key=lambda c: (c["valido"], c["dominio"]))},
              open(os.path.join(sal, "indice.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"exportar_superficie: {len(campos)} campos en {sal}")


if __name__ == "__main__":
    main()
