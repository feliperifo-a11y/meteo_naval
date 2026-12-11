#!/usr/bin/env python3
"""Tipo de hielo marino (primer año y multianual) desde OSI SAF, para la página Desarrollo.

Fuente: EUMETSAT OSI SAF, Global Sea Ice Type, OSI-403-d (CC BY 4.0). Campo diario (centrado a las 12 UTC) en la
grilla estereográfica polar sur de 10 km (790 × 830 celdas). En el hemisferio sur desde el 7 de julio de 2021 y solo con
AMSR2. Archivo NetCDF4 diario:
  https://thredds.met.no/thredds/fileServer/osisaf/met.no/ice/type/AAAA/MM/ice_type_sh_polstere-100_multi_AAAAMMDD1200.nc
  (respaldo: ftp://osisaf.met.no/prod/ice/type/, últimos 31 días)
Cita pedida por la fuente: EUMETSAT OSI SAF, Global Sea Ice Type (2005), OSI-403-d, doi:10.15770/EUM_SAF_OSI_NRT_2006.

Codificación (manual de producto OSI SAF, PUM v3.2, secciones 4.1.2 y tabla 5):
  ice_type: 1 agua libre (concentración < 30 %), 2 primer año, 3 multianual, 4 ambiguo, -1 tierra o sin dato.
  status_flag (bits): 1 tierra, 2 lago, 256/1024/2048 primer año impuesto por máscara geográfica, de deriva o filtro
  estadístico, 512 ambiguo por temporada, 8192 sin dato.
  «Ambiguo» es la clase cuya probabilidad más alta no llega a 75 %. En el hemisferio sur, de septiembre a febrero,
  todo el hielo se declara ambiguo porque la fusión superficial impide separar las clases (PUM, p. 20).

Proceso: recorte al área de responsabilidad de SERVIMET (METAREA XV, de 120° W a 53° W y al norte de 70° S); un
polígono por clase de hielo con los colores de la carta de etapa de desarrollo (primer año amarillo, multianual rojo).
Es una estimación automática satelital, no una carta de hielo analizada.

Autoverificación: la misma de la capa AMSR2 (hielo_amsr2.py), sobre la máscara de tierra del propio archivo: la tierra
debe caer sobre la Península Antártica y la isla Alejandro I, el Paso Drake debe ser mar y la grilla debe calzar con
la costa del sitio mejor que corrida 25 km. Si no cuadra, no escribe nada y se conserva la última salida válida.
Salida: data/hielo_tipo.json. Nunca hace fallar el flujo de trabajo.
"""
import ftplib
import io
import json
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import requests
import shapely
from pyproj import Transformer
from shapely.geometry import box, mapping

sys.path.insert(0, str(Path(__file__).resolve().parent))
import hielo_amsr2 as H  # noqa: E402  (misma verificación y mismas utilidades de polígonos que la capa AMSR2)

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "data" / "hielo_tipo.json"
NOMBRE = "ice_type_sh_polstere-100_multi_{f}1200.nc"
THREDDS = "https://thredds.met.no/thredds/fileServer/osisaf/met.no/ice/type/{a}/{m}/" + NOMBRE
FTP_HOST, FTP_DIR = "osisaf.met.no", "/prod/ice/type"
CAB = {"User-Agent": "dashboard-meteo-publico/1.0 (tipo de hielo OSI SAF)"}
VERSION = 1
PLAZO_S = 170                           # el paso del flujo tiene 4 min; se deja margen para procesar

# Grilla estereográfica polar sur de OSI SAF (PUM v3.2, tabla 7). Respaldo si el archivo no trae xc/yc o proj4.
PROY_OSI = "+proj=stere +a=6378273 +b=6356889.44891 +lat_0=-90 +lat_ts=-70 +lon_0=0"
GRILLA_OSI = {"x0": -3950000.0, "y0": 4350000.0, "dx": 10000.0, "dy": 10000.0}
FORMA_OSI = (830, 790)
AREA = H.AREA                           # METAREA XV, igual que la capa AMSR2
AGUA, PRIMER_ANO, MULTIANUAL, AMBIGUO = 1, 2, 3, 4
BIT_TIERRA, BIT_ESTACION, BIT_SIN_DATO = 1, 512, 8192
BITS_PRIMER_ANO_IMPUESTO = 256 | 1024 | 2048
CLASES = [
    ("fy", "Primer año", PRIMER_ANO, "#ffff00"),
    ("my", "Multianual", MULTIANUAL, "#c80000"),
    ("amb", "Ambiguo (no clasificado)", AMBIGUO, "#9aa4ad"),
]
SIMPLIFICAR_M = 4000.0                  # 0,4 celda: no altera la clase de ninguna celda de 10 km


def log(*a):
    print("[hielo_tipo]", *a, flush=True)


def fecha_existente():
    try:
        return json.loads(SALIDA.read_text(encoding="utf-8")).get("fecha")
    except Exception:
        return None


def es_hdf5(b):
    return bool(b) and b[:8] == b"\x89HDF\r\n\x1a\n"


def bajar_thredds(fecha):
    url = THREDDS.format(a=fecha.year, m=f"{fecha.month:02d}", f=fecha.strftime("%Y%m%d"))
    try:
        r = requests.get(url, headers=CAB, timeout=(15, 40))
        if r.status_code == 200 and es_hdf5(r.content):
            return url, r.content
        log(f"{fecha:%Y-%m-%d} THREDDS: HTTP {r.status_code}")
    except Exception as e:
        log(f"{fecha:%Y-%m-%d} THREDDS: {e}")
    return url, None


def bajar_ftp(fecha):
    nombre = NOMBRE.format(f=fecha.strftime("%Y%m%d"))
    url = f"ftp://{FTP_HOST}{FTP_DIR}/{nombre}"
    buf = io.BytesIO()
    try:
        with ftplib.FTP(FTP_HOST, timeout=30) as ftp:
            ftp.login()
            ftp.cwd(FTP_DIR)
            ftp.retrbinary("RETR " + nombre, buf.write)
        if es_hdf5(buf.getvalue()):
            return url, buf.getvalue()
        log(f"{fecha:%Y-%m-%d} FTP: el archivo no es NetCDF4")
    except Exception as e:
        log(f"{fecha:%Y-%m-%d} FTP: {e}")
    return url, None


def _attr(v, k):
    a = v.attrs.get(k)
    if isinstance(a, bytes):
        a = a.decode("utf-8", "replace")
    if isinstance(a, np.ndarray) and a.size == 1:
        a = a.item()
    return a


def _2d(a):
    a = np.asarray(a)
    while a.ndim > 2:
        a = a[0]
    return a


def leer_nc(contenido):
    """Lee ice_type, status_flag y la grilla del NetCDF4 (HDF5) de OSI SAF. Devuelve (tipo, flags, g, proy, origen)."""
    import h5py
    with h5py.File(io.BytesIO(contenido), "r") as f:
        tipo = _2d(f["ice_type"][...]).astype(np.int16)
        flags = _2d(f["status_flag"][...]).astype(np.int32) if "status_flag" in f else None
        proy, origen_proy = PROY_OSI, "manual de producto"
        for nombre in ("Polar_Stereographic_Grid", "crs", "projection"):
            if nombre in f:
                p4 = _attr(f[nombre], "proj4_string")
                if isinstance(p4, str) and "stere" in p4:
                    proy, origen_proy = p4.strip(), "archivo"
                break
        g, origen = dict(GRILLA_OSI), "grilla estándar OSI SAF"
        if "xc" in f and "yc" in f:
            xc, yc = np.asarray(f["xc"][...], float), np.asarray(f["yc"][...], float)
            unidad = str(_attr(f["xc"], "units") or "").lower()
            fac = 1000.0 if unidad.startswith("km") or np.abs(xc).max() < 20000 else 1.0
            xc, yc = xc * fac, yc * fac
            if len(xc) == tipo.shape[1] and len(yc) == tipo.shape[0] and len(xc) > 1:
                if yc[1] > yc[0]:                     # filas de sur a norte: se invierten a norte-sur
                    yc, tipo = yc[::-1], tipo[::-1]
                    flags = flags[::-1] if flags is not None else None
                dx, dy = xc[1] - xc[0], yc[0] - yc[1]
                g = {"x0": xc[0] - dx / 2, "y0": yc[0] + dy / 2, "dx": dx, "dy": dy}
                origen = "xc/yc del archivo"
    return tipo, flags, g, proy, f"{origen}, proyección del {origen_proy}"


def decodificar(tipo, flags):
    """Máscaras de tierra y sin dato; None si la codificación no es la esperada."""
    valores = set(np.unique(tipo).tolist())
    if not valores <= {-1, AGUA, PRIMER_ANO, MULTIANUAL, AMBIGUO} or flags is None:
        return None
    tierra = (flags & BIT_TIERRA) > 0
    sin = (((flags & BIT_SIN_DATO) > 0) | (tipo == -1)) & ~tierra
    return tierra, sin


def poligono_clase(mascara, xs, ys, g, a_geo, caja):
    """Polígono (lat/lon) de las celdas de una clase: contorno de 0,5 de la máscara binaria, que cae en el borde de celda."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    if not mascara.any():
        return None
    fig, ax = plt.subplots()
    cs = ax.contourf(xs, ys, mascara.astype(float), levels=[0.5, 1.5])
    anillos = [r for camino in cs.get_paths() for r in camino.to_polygons(closed_only=True)]
    plt.close(fig)
    geom = shapely.make_valid(H.anillos_a_poligono(anillos).simplify(SIMPLIFICAR_M))
    geom = shapely.segmentize(geom, g["dx"])
    geom = shapely.make_valid(shapely.make_valid(shapely.transform(geom, a_geo)).intersection(caja))
    geom = shapely.set_precision(geom, 0.01)
    return None if geom.is_empty else geom


def procesar(tipo, flags, g, proy, fecha, url, origen=""):
    """Polígonos por clase y resumen. Devuelve None si la codificación o la georreferencia no se verifican."""
    dec = decodificar(tipo, flags)
    if dec is None:
        log("Codificación no reconocida (valores de ice_type o falta status_flag); no se publica")
        return None
    tierra, sin = dec
    a_xy = Transformer.from_crs("EPSG:4326", proy, always_xy=True)
    a_ll = Transformer.from_crs(proy, "EPSG:4326", always_xy=True)
    fallas = H.verificar(tierra, sin, g, a_xy, proy)
    if fallas:
        log("Georreferencia o codificación no verificadas; no se publica: " + "; ".join(fallas))
        return None

    # Recorte al área de interés (caja en la proyección que contiene la caja geográfica)
    LO, LA = np.meshgrid(np.linspace(AREA[0], AREA[2], 161), np.linspace(AREA[1], AREA[3], 61))
    X, Y = a_xy.transform(LO, LA)
    f0, c0 = H.indice(g, X.min(), Y.max())
    f1, c1 = H.indice(g, X.max(), Y.min())
    f0, c0 = max(f0 - 5, 0), max(c0 - 5, 0)
    f1, c1 = min(f1 + 6, tipo.shape[0]), min(c1 + 6, tipo.shape[1])
    sub, fl = tipo[f0:f1, c0:c1], flags[f0:f1, c0:c1]
    xs = g["x0"] + (np.arange(c0, c1) + 0.5) * g["dx"]
    ys = g["y0"] - (np.arange(f0, f1) + 0.5) * g["dy"]
    caja = box(*AREA)
    a_geo = lambda xy: np.column_stack(a_ll.transform(xy[:, 0], xy[:, 1]))

    zonas = []
    for cid, nombre, codigo, color in CLASES:
        geom = poligono_clase(sub == codigo, xs, ys, g, a_geo, caja)
        if geom is not None:
            zonas.append({"type": "Feature", "properties": {"clase": cid, "nombre": nombre, "color": color},
                          "geometry": mapping(geom)})

    # Resumen dentro del área geográfica (celdas cuyo centro cae en la caja)
    XS, YS = np.meshgrid(xs, ys)
    lo, la = a_ll.transform(XS, YS)
    dentro = (lo >= AREA[0]) & (lo <= AREA[2]) & (la >= AREA[1]) & (la <= AREA[3])
    hielo = dentro & np.isin(sub, [PRIMER_ANO, MULTIANUAL, AMBIGUO])
    n = int(hielo.sum())
    pct = lambda m: round(float(m.sum()) * 100 / n, 1) if n else None
    amb = hielo & (sub == AMBIGUO)
    mar = dentro & ~tierra[f0:f1, c0:c1]
    resumen = {
        "celdas_hielo": n,
        "primer_ano_pct": pct(hielo & (sub == PRIMER_ANO)),
        "multianual_pct": pct(hielo & (sub == MULTIANUAL)),
        "ambiguo_pct": pct(amb),
        "ambiguo_estacion_pct": pct(amb & ((fl & BIT_ESTACION) > 0)),
        "primer_ano_impuesto_pct": pct(hielo & (sub == PRIMER_ANO) & ((fl & BITS_PRIMER_ANO_IMPUESTO) > 0)),
        "sin_dato_pct": round(float((sin[f0:f1, c0:c1] & mar).sum()) * 100 / max(int(mar.sum()), 1), 1),
    }
    resumen["temporada_ambigua"] = bool(n and resumen["ambiguo_estacion_pct"] >= 50)

    return {
        "version": VERSION,
        "fecha": fecha.isoformat(),
        "generado": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "fuente": "EUMETSAT OSI SAF · Global Sea Ice Type (OSI-403-d)",
        "url_fuente": url,
        "url_producto": "https://osi-saf.eumetsat.int/products/osi-403-d",
        "licencia": "CC BY 4.0",
        "cita": "EUMETSAT OSI SAF, Global Sea Ice Type (2005), OSI-403-d, doi:10.15770/EUM_SAF_OSI_NRT_2006",
        "resolucion_km": round(g["dx"] / 1000, 2),
        "area": AREA,
        "georreferencia": origen,
        "clases": [{"id": c[0], "nombre": c[1], "codigo": c[2], "color": c[3]} for c in CLASES],
        "zonas": {"type": "FeatureCollection", "features": zonas},
        "resumen": resumen,
    }


def escribir(salida):
    SALIDA.parent.mkdir(parents=True, exist_ok=True)
    tmp = SALIDA.with_suffix(".tmp")
    tmp.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(SALIDA)
    r = salida["resumen"]
    log(f"Publicado {SALIDA.name}: {len(salida['zonas']['features'])} clases; primer año {r['primer_ano_pct']} %, "
        f"multianual {r['multianual_pct']} %, ambiguo {r['ambiguo_pct']} % (por temporada {r['ambiguo_estacion_pct']} %), "
        f"{SALIDA.stat().st_size // 1024} KB")


def main():
    inicio = time.monotonic()
    hoy = datetime.now(timezone.utc).date()
    previa = fecha_existente()
    url = contenido = fecha = None
    for k in range(0, 6):
        d = hoy - timedelta(days=k)
        if previa and d.isoformat() <= previa:
            log(f"Sin día más nuevo que {previa}: se conserva la salida existente")
            return
        for bajar in (bajar_thredds, bajar_ftp):
            if time.monotonic() - inicio > PLAZO_S:
                log("Se agotó el plazo de descarga; se conserva la salida existente")
                return
            url, contenido = bajar(d)
            if contenido:
                break
        if contenido:
            fecha = d
            break
    if not contenido:
        log("No se encontró un archivo de los últimos 6 días")
        return
    tipo, flags, g, proy, origen = leer_nc(contenido)
    log(f"{fecha} · {tipo.shape[1]}×{tipo.shape[0]} · georreferencia: {origen}")
    salida = procesar(tipo, flags, g, proy, fecha, url, origen)
    if salida:
        escribir(salida)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # nunca hace fallar el flujo
        log(f"Error: {e}")
    sys.exit(0)
