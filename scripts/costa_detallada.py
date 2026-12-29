"""Genera app/costa_chile.json a partir de GSHHG (resolución completa), para la deriva del módulo Caso SAR.

Fuente: GSHHG 2.3.6 (Wessel y Smith, 1996), licencia LGPL-3.0-or-later, distribuida en el paquete basemap-data-hires 2.0.0:
    pip download basemap-data-hires==2.0.0 --no-deps
    unzip basemap_data_hires-2.0.0-py3-none-any.whl -d carpeta
    python scripts/costa_detallada.py carpeta/mpl_toolkits/basemap_data
Requiere numpy y shapely. Se ejecuta a mano: la costa no cambia con cada actualización del sitio.
"""
import json
import sys
from pathlib import Path

import numpy as np
from shapely.geometry import Polygon, box
from shapely.validation import make_valid

CAJA = (-111.0, -58.0, -62.0, -17.0)  # oeste, sur, este, norte
TOLERANCIA = 0.0006                   # grados, cerca de 65 m
AREA_MIN = 0.01                       # km²: islotes menores se omiten


def codificar(puntos):
    """Polilínea codificada con 4 decimales, en orden lat, lon."""
    out, pa, po = [], 0, 0
    for lon, lat in puntos:
        a, o = round(lat * 1e4), round(lon * 1e4)
        for d in (a - pa, o - po):
            v = ~(d << 1) if d < 0 else d << 1
            while v >= 0x20:
                out.append(chr((0x20 | (v & 0x1F)) + 63)); v >>= 5
            out.append(chr(v + 63))
        pa, po = a, o
    return "".join(out)


def poligonos(g):
    if g.geom_type == "Polygon":
        return [g]
    return [p for h in getattr(g, "geoms", []) for p in poligonos(h)]


def main(carpeta):
    caja, anillos, n = box(*CAJA), [], 0
    datos = Path(carpeta) / "gshhs_f.dat"
    with open(datos, "rb") as f:
        for linea in open(Path(carpeta) / "gshhsmeta_f.dat"):
            c = linea.split()
            if c[0] != "1" or float(c[1]) < AREA_MIN or float(c[4]) < CAJA[1] or float(c[3]) > CAJA[3]:
                continue
            f.seek(int(c[5])); b = np.frombuffer(f.read(int(c[6])), "<f4").astype(float).reshape(-1, 2)
            lon = np.where(b[:, 0] > 180, b[:, 0] - 360, b[:, 0])
            if lon.max() < CAJA[0] or lon.min() > CAJA[2] or np.ptp(lon) > 180:
                continue
            for p in poligonos(make_valid(Polygon(np.c_[lon, b[:, 1]])).intersection(caja)):
                for q in poligonos(p.simplify(TOLERANCIA, preserve_topology=True)):
                    for r in (q.exterior, *q.interiors):
                        anillos.append(codificar(r.coords)); n += len(r.coords)
    salida = {"fuente": "GSHHG 2.3.6, resolución completa (Wessel y Smith, 1996), simplificada a 65 m", "licencia": "LGPL-3.0-or-later",
              "caja": [CAJA[1], CAJA[0], CAJA[3], CAJA[2]], "escala": 1e4, "anillos": anillos}
    destino = Path(__file__).resolve().parent.parent / "app" / "costa_chile.json"
    destino.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(anillos), "anillos,", n, "puntos,", destino.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main(sys.argv[1])
