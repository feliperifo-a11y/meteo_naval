#!/usr/bin/env python3
"""Imágenes satelitales propias desde los datos crudos de GOES-19 (GOES-East) en AWS: IR (canal 13) y visible (canal 1).

Reemplazo directo de scripts/satelite.py y scripts/satelite_vis.py: genera los mismos archivos con el mismo formato
(data/satelite.json, satelite_ir.png, satelite_polar.png, satelite_hielo.png y sus equivalentes satelite_vis_*),
pero desde el producto ABI L2 «Cloud and Moisture Imagery» de NOAA en vez de una imagen ya coloreada:
  · IR: temperatura de brillo real del canal 13 (10,3 µm, 2 km), en kelvin → °C.
  · Visible: factor de reflectancia del canal 1 (0,47 µm, 1 km), corregido por la altura del Sol.

Datos: bucket público noaa-goes19 de AWS (NOAA Open Data Dissemination), sin cuenta ni clave. El disco completo se
genera cada 10 minutos. Se baja solo la porción del archivo que cubre el dominio (lectura parcial del HDF5 por rangos
HTTP); si eso falla, se baja el archivo completo.

Georreferencia: proyección geoestacionaria del propio archivo (variable goes_imager_projection) con pyproj, sin ajustes
manuales. Salida en las mismas tres proyecciones que hoy usa el dashboard: Mercator (mapa principal), la
estereográfica polar de la carta de superficie y la de la carta de hielo.

Uso:  python scripts/goes.py                 (IR y visible, el barrido más reciente)
      python scripts/goes.py --solo ir|vis
      SALIDA=carpeta python scripts/goes.py  (escribe en otra carpeta, para pruebas)
      FORZAR=1 …                             (procesa aunque el barrido ya esté publicado)
Si algo falla se conservan los archivos anteriores y el script termina sin error.
"""
import argparse
import json
import os
import re
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from xml.etree import ElementTree

import numpy as np
import requests
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import satelite as ir      # noqa: E402  (dominio y proyecciones de salida compartidas)
import satelite_vis as vis  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = Path(os.environ.get("SALIDA", RAIZ / "data"))
BUCKET = os.environ.get("GOES_BUCKET", "noaa-goes19")
SATELITE = "GOES-" + re.sub(r"\D", "", BUCKET)
URL_BUCKET = f"https://{BUCKET}.s3.amazonaws.com"
PAGINA = "https://registry.opendata.aws/noaa-goes/"
CAB = {"User-Agent": "MeteoIA/1.0 (meteoia.cl; imagen satelital propia)"}
VERSION = 1
CANAL_IR, CANAL_VIS = 13, 1
SIGMA_VIS = 0.8            # suavizado previo del visible (1 km) antes de remuestrear a la grilla de salida

# Paleta de los topes fríos: la misma escala temperatura → color de la imagen IR que se usaba hasta ahora
# (leída de su barra de colores, cada ≈ 1,3 °C), para que la lectura de la imagen no cambie para el usuario.
PALETA_IR = [
    (-20.0, (254, 254, 254)), (-23.4, (0, 230, 241)), (-24.6, (0, 204, 227)), (-25.9, (0, 179, 213)),
    (-27.2, (0, 140, 192)), (-28.5, (0, 115, 178)), (-29.8, (0, 77, 157)), (-31.1, (0, 51, 143)),
    (-32.4, (0, 26, 129)), (-33.7, (0, 0, 115)), (-35.0, (0, 43, 96)), (-36.3, (0, 85, 77)),
    (-37.5, (0, 149, 48)), (-38.8, (0, 191, 29)), (-40.1, (0, 234, 10)), (-41.4, (51, 255, 0)),
    (-42.7, (102, 255, 0)), (-44.0, (153, 255, 0)), (-45.3, (230, 255, 0)), (-46.6, (255, 230, 0)),
    (-47.9, (255, 153, 0)), (-49.2, (255, 102, 0)), (-50.5, (255, 51, 0)), (-51.7, (230, 0, 0)),
    (-53.0, (179, 0, 0)), (-54.3, (128, 0, 0)), (-55.6, (51, 0, 0)), (-56.9, (0, 0, 0)),
    (-58.2, (52, 52, 52)), (-59.5, (128, 128, 128)), (-60.8, (179, 179, 179)), (-62.1, (255, 127, 203)),
    (-63.4, (229, 102, 188)), (-64.6, (204, 76, 173)), (-65.9, (165, 38, 150)), (-67.2, (140, 13, 135)),
    (-68.5, (255, 255, 255)), (-100.0, (255, 255, 255)),
]


def log(*a):
    print(*a, flush=True)


def leer_json(p, defecto):
    try:
        return json.loads(Path(p).read_text())
    except Exception:
        return defecto


# ------------------------------------------------------------------ búsqueda del barrido más reciente
def listar(prefijo):
    claves, token = [], None
    while True:
        q = {"list-type": "2", "prefix": prefijo}
        if token:
            q["continuation-token"] = token
        r = requests.get(URL_BUCKET + "/", params=q, headers=CAB, timeout=40)
        r.raise_for_status()
        raiz = ElementTree.fromstring(r.content)
        ns = {"s": raiz.tag.split("}")[0].strip("{")} if raiz.tag.startswith("{") else {"s": ""}
        pre = "s:" if ns["s"] else ""
        for c in raiz.findall(f"{pre}Contents", ns):
            claves.append((c.find(f"{pre}Key", ns).text, int(c.find(f"{pre}Size", ns).text)))
        t = raiz.find(f"{pre}NextContinuationToken", ns)
        if t is None or not t.text:
            return claves
        token = t.text


def inicio_barrido(clave):
    """Hora de inicio del barrido desde el nombre (…_sAAAADDDHHMMSSs_…)."""
    m = re.search(r"_s(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})", clave)
    return datetime(int(m.group(1)), 1, 1, int(m.group(3)), int(m.group(4)), int(m.group(5)), tzinfo=timezone.utc) + timedelta(days=int(m.group(2)) - 1)


def ultimo_barrido(canal, ahora=None):
    ahora = ahora or datetime.now(timezone.utc)
    for h in (0, 1, 2):
        t = ahora - timedelta(hours=h)
        pre = f"ABI-L2-CMIPF/{t:%Y}/{t.timetuple().tm_yday:03d}/{t:%H}/OR_ABI-L2-CMIPF-M6C{canal:02d}_"
        claves = [c for c in listar(pre) if c[0].endswith(".nc")]
        if claves:
            clave, tam = max(claves, key=lambda c: inicio_barrido(c[0]))
            return clave, tam, inicio_barrido(clave)
    raise RuntimeError(f"no hay barridos del canal {canal} en las últimas 3 horas")


# ------------------------------------------------------------------ lectura (parcial) del archivo
def abrir(clave, tam):
    """Archivo HDF5 abierto por rangos HTTP (lee solo los bloques pedidos); si falla, se baja completo."""
    import h5py
    url = f"{URL_BUCKET}/{clave}"
    try:
        import fsspec
        f = fsspec.open(url, "rb", block_size=4 * 2 ** 20, cache_type="blockcache", headers=CAB).open()
        h = h5py.File(f, "r")
        h["CMI"].shape                                      # fuerza la lectura de la cabecera
        return h, "parcial"
    except Exception as e:
        log("  lectura parcial no disponible, se baja el archivo completo:", e)
    r = requests.get(url, headers=CAB, timeout=300)
    r.raise_for_status()
    t = tempfile.NamedTemporaryFile(suffix=".nc", delete=False)
    t.write(r.content); t.close()
    return h5py.File(t.name, "r"), "completo"


def _escalar(ds, crudo):
    a = ds.attrs
    v = crudo.astype(np.float32)
    malo = np.zeros(crudo.shape, bool)
    if "_FillValue" in a:
        malo |= crudo == np.asarray(a["_FillValue"]).ravel()[0]
    v = v * float(np.asarray(a.get("scale_factor", 1.0)).ravel()[0]) + float(np.asarray(a.get("add_offset", 0.0)).ravel()[0])
    v[malo] = np.nan
    return v


def proyeccion(h):
    from pyproj import Proj
    p = h["goes_imager_projection"].attrs
    g = lambda k: float(np.asarray(p[k]).ravel()[0])  # noqa: E731
    H = g("perspective_point_height")
    sweep = p.get("sweep_angle_axis", b"x")
    sweep = sweep.decode() if isinstance(sweep, bytes) else str(sweep)
    proj = Proj(proj="geos", h=H, lon_0=g("longitude_of_projection_origin"), a=g("semi_major_axis"),
                b=g("semi_minor_axis"), sweep=sweep)
    x = _escalar(h["x"], h["x"][:]).astype(np.float64)       # ángulo de barrido (radianes)
    y = _escalar(h["y"], h["y"][:]).astype(np.float64)
    return proj, H, x, y


def a_indices(lat, lon, proj, H, x, y):
    """Fila y columna (fraccionarias) de cada lat/lon en la grilla del archivo; NaN fuera del disco."""
    X, Y = proj(lon, lat)
    X = np.where(np.isfinite(X) & (np.abs(X) < 1e29), X / H, np.nan)
    Y = np.where(np.isfinite(Y) & (np.abs(Y) < 1e29), Y / H, np.nan)
    col = (X - x[0]) / (x[1] - x[0])
    fil = (Y - y[0]) / (y[1] - y[0])
    return fil, col


# ------------------------------------------------------------------ grillas de salida (las mismas del dashboard)
def grilla_mercator():
    ym0 = np.log(np.tan(np.pi / 4 + np.radians(ir.SUR) / 2))
    ym1 = np.log(np.tan(np.pi / 4 + np.radians(ir.NORTE) / 2))
    ancho = ir.ANCHO_SALIDA
    alto = int(round(ancho * (ym1 - ym0) / np.radians(ir.ESTE - ir.OESTE)))
    LON, LAT = np.meshgrid(np.linspace(ir.OESTE, ir.ESTE, ancho),
                           np.degrees(2 * np.arctan(np.exp(np.linspace(ym1, ym0, alto))) - np.pi / 2))
    return LAT, LON


def grilla_polar():
    x0, y0, x1, y1 = ir.POLAR_CAJA
    xs, ys = np.meshgrid(np.arange(x0, x1, 1.0), np.arange(y0, y1, 1.0))
    dx, dy = (xs - ir.PA) / ir.PSX, (ir.PB - ys) / ir.PSY
    lat = np.degrees(2 * np.arctan(np.hypot(dx, dy))) - 90
    lon = ir.PL0 + np.degrees(np.arctan2(dx, dy))
    return lat, (lon + 180) % 360 - 180


def grillas():
    return {"mercator": grilla_mercator(), "polar": grilla_polar(), "hielo": ir.coords_hielo()}


def dentro_dominio(lat, lon):
    """Mismo dominio que la imagen anterior: 130° O a 40° O, del ecuador a 70° S."""
    return (lon >= ir.OESTE) & (lon <= ir.ESTE) & (lat <= ir.NORTE) & (lat >= ir.SUR)


# ------------------------------------------------------------------ procesamiento
def leer_canal(clave, tam, sigma=0.0, topes=False):
    """Valores del barrido remuestreados a cada grilla de salida y metadatos de la descarga.
    Con topes=True calcula además, con los píxeles nativos, el indicador de topes convectivos de las zonas III a VI."""
    from scipy.ndimage import gaussian_filter, map_coordinates
    t0 = time.time()
    h, modo = abrir(clave, tam)
    proj, H, x, y = proyeccion(h)
    G = grillas()
    # Recorte: filas y columnas que cubre el dominio en todas las grillas (con margen)
    fils, cols = [], []
    for lat, lon in G.values():
        f, c = a_indices(lat[::8, ::8], lon[::8, ::8], proj, H, x, y)
        ok = dentro_dominio(lat[::8, ::8], lon[::8, ::8]) & np.isfinite(f) & np.isfinite(c)
        fils.append(f[ok]); cols.append(c[ok])
    f_all, c_all = np.concatenate(fils), np.concatenate(cols)
    n_f, n_c = h["CMI"].shape
    r0, r1 = max(0, int(np.floor(f_all.min())) - 16), min(n_f, int(np.ceil(f_all.max())) + 17)
    c0, c1 = max(0, int(np.floor(c_all.min())) - 16), min(n_c, int(np.ceil(c_all.max())) + 17)
    V = _escalar(h["CMI"], h["CMI"][r0:r1, c0:c1])
    h.close()
    ind_topes = None
    if topes:
        try:
            ind_topes = calcular_topes(V, r0, c0, proj, H, x, y)
        except Exception as e:  # noqa: BLE001  (el indicador no debe impedir la imagen)
            log("Topes: error", repr(e))
    if sigma > 0:                                    # suavizado con relleno de huecos (bordes del disco)
        nan = ~np.isfinite(V)
        Vf = np.where(nan, 0, V)
        w = gaussian_filter((~nan).astype(np.float32), sigma)
        V = np.where(w > 0.3, gaussian_filter(Vf, sigma) / np.maximum(w, 1e-6), np.nan)
    salida = {}
    for nombre, (lat, lon) in G.items():
        f, c = a_indices(lat, lon, proj, H, x, y)
        fuera = ~(np.isfinite(f) & np.isfinite(c) & dentro_dominio(lat, lon))
        f, c = np.where(fuera, 0, f - r0), np.where(fuera, 0, c - c0)
        nan = ~np.isfinite(V)
        val = map_coordinates(np.where(nan, 0, V), [f, c], order=1, mode="nearest")
        hueco = map_coordinates(nan.astype(np.float32), [f, c], order=1, mode="nearest") > 0.01
        val[fuera | hueco] = np.nan
        salida[nombre] = (val, lat, lon)
    info = {"archivo": clave, "bytes_archivo": tam, "lectura": modo, "recorte": [r0, r1, c0, c1],
            "segundos": round(time.time() - t0, 1)}
    if topes:
        info["_topes"] = ind_topes
    return salida, info


# ------------------------------------------------------------------ topes convectivos para trombas (zonas III a VI)
# Criterio del reanálisis de 35 trombas 2017–2026 (calibracion/goes_trombas.py en trombas_marinas): en un círculo de
# 50 km y en un mismo barrido, temperatura de brillo mínima ≤ −40 °C y desviación estándar ≥ 10 °C. Se cumplió en
# 26 de 35 trombas y en 24 de 208 controles. Umbral exploratorio, sin validación independiente todavía.
TOPES_PUNTOS = RAIZ / "data" / "geo" / "puntos_topes_III_VI.json"
TOPES_RADIO_KM, TOPES_TMIN_C, TOPES_DE_C = 50.0, -40.0, 10.0
TOPES_HISTORIAL_H = 48


def calcular_topes(V, r0, c0, proj, H, x, y):
    """Fracción de puntos de 0,25° de cada zona que cumplen el criterio, con los píxeles nativos del canal 13 (K)."""
    from scipy.spatial import cKDTree
    pts = json.loads(TOPES_PUNTOS.read_text(encoding="utf-8"))["puntos"]
    la = np.array([p[0] for p in pts]); lo = np.array([p[1] for p in pts]); zz = [p[2] for p in pts]
    # Recorte de los píxeles que rodean las zonas (con margen para el radio)
    m = TOPES_RADIO_KM / 111.0 + 0.3
    bla = np.linspace(la.min() - m, la.max() + m, 12); blo = np.linspace(lo.min() - m * 1.4, lo.max() + m * 1.4, 12)
    BLO, BLA = np.meshgrid(blo, bla)
    f, c = a_indices(BLA, BLO, proj, H, x, y)
    f, c = f - r0, c - c0
    q0, q1 = max(0, int(np.nanmin(f)) - 2), min(V.shape[0], int(np.ceil(np.nanmax(f))) + 3)
    k0, k1 = max(0, int(np.nanmin(c)) - 2), min(V.shape[1], int(np.ceil(np.nanmax(c))) + 3)
    T = V[q0:q1, k0:k1] - 273.15
    XX, YY = np.meshgrid(x[c0 + k0:c0 + k1] * H, y[r0 + q0:r0 + q1] * H)
    plo, pla = proj(XX, YY, inverse=True)
    plo, pla = np.asarray(plo), np.asarray(pla)
    ok = np.isfinite(T) & np.isfinite(pla) & (np.abs(pla) <= 90)
    R = 6371.0
    km = lambda lat, lon: np.c_[R * np.radians(lon) * np.cos(np.radians(lat)), R * np.radians(lat)]  # noqa: E731
    arbol = cKDTree(km(pla[ok], plo[ok]))
    vals = T[ok]
    vecinos = arbol.query_ball_point(km(la, lo), TOPES_RADIO_KM)
    zonas = {}
    for z, idx in zip(zz, vecinos):
        d = zonas.setdefault(z, {"puntos": 0, "validos": 0, "cumplen": 0, "tmin": None})
        d["puntos"] += 1
        if len(idx) < 10:
            continue
        v = vals[idx]
        d["validos"] += 1
        tmin = float(v.min())
        d["tmin"] = tmin if d["tmin"] is None else min(d["tmin"], tmin)
        if tmin <= TOPES_TMIN_C and float(v.std()) >= TOPES_DE_C:
            d["cumplen"] += 1
    for d in zonas.values():
        d["fraccion"] = round(d["cumplen"] / d["validos"], 3) if d["validos"] else None
        d["tmin"] = None if d["tmin"] is None else round(d["tmin"], 1)
    return zonas


def guardar_topes(hora, zonas, clave):
    ruta = SALIDA / "topes_trombas.json"
    previo = leer_json(ruta, {})
    corte = (hora - timedelta(hours=TOPES_HISTORIAL_H)).strftime("%Y-%m-%dT%H:%MZ")
    h = [e for e in previo.get("historial", []) if e.get("hora", "") >= corte and e.get("hora") != hora.strftime("%Y-%m-%dT%H:%MZ")]
    h.append({"hora": hora.strftime("%Y-%m-%dT%H:%MZ"), **{z: d["fraccion"] for z, d in zonas.items()}})
    h.sort(key=lambda e: e["hora"])
    meta = {"version": 1, "actualizado": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "hora": hora.strftime("%Y-%m-%dT%H:%MZ"), "satelite": SATELITE, "canal": 13, "archivo": clave,
            "criterio": {"radio_km": TOPES_RADIO_KM, "tmin_c": TOPES_TMIN_C, "de_c": TOPES_DE_C,
                         "descripcion": "En un círculo de 50 km y un mismo barrido: temperatura de brillo mínima ≤ −40 °C "
                                        "y desviación estándar ≥ 10 °C (topes fríos y heterogéneos, típicos de celdas convectivas).",
                         "reanalisis": "26 de 35 trombas (2017–2026) y 24 de 208 controles; umbral exploratorio sin validación independiente."},
            "zonas": zonas, "historial": h}
    ruta.write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")))
    log("Topes: " + " · ".join(f"{z} {d['cumplen']}/{d['validos']}" for z, d in sorted(zonas.items())))


def color_ir(t):
    """Color de cada temperatura (°C) por interpolación lineal en la paleta."""
    tt = [-p[0] for p in PALETA_IR]
    return np.stack([np.interp(-t, tt, [p[1][k] for p in PALETA_IR]) for k in range(3)], -1)


def pintar_ir(t):
    """Igual criterio que la capa anterior: transparente sobre +5 °C, blanco creciente hasta −20 °C y color debajo."""
    out = np.zeros(t.shape + (4,), np.uint8)
    ok = np.isfinite(t)
    tt = np.where(ok, t, 99.0)
    nube = ok & (tt < ir.T_CLARO) & (tt > ir.T_COLOR)
    out[nube, :3] = 255
    out[nube, 3] = (np.clip((ir.T_CLARO - tt[nube]) / (ir.T_CLARO - ir.T_COLOR), 0, 1) * 0.55 * 255 + 25).astype(np.uint8)
    fria = ok & (tt <= ir.T_COLOR)
    out[fria, :3] = color_ir(tt[fria]).round().astype(np.uint8)
    out[fria, 3] = 225
    return out


def guardar_rgba(arr, ruta):
    Image.fromarray(arr, "RGBA").quantize(colors=256, method=Image.Quantize.FASTOCTREE).save(ruta, optimize=True)


def cos_cenital(hora, lat, lon):
    dia = hora.timetuple().tm_yday
    g = 2 * np.pi / 365 * (dia - 1 + (hora.hour - 12) / 24)
    decl = (0.006918 - 0.399912 * np.cos(g) + 0.070257 * np.sin(g) - 0.006758 * np.cos(2 * g)
            + 0.000907 * np.sin(2 * g) - 0.002697 * np.cos(3 * g) + 0.00148 * np.sin(3 * g))
    eqt = 229.18 * (0.000075 + 0.001868 * np.cos(g) - 0.032077 * np.sin(g) - 0.014615 * np.cos(2 * g) - 0.040849 * np.sin(2 * g))
    ha = np.radians((hora.hour * 60 + hora.minute + eqt + 4 * lon) / 4 - 180)
    la = np.radians(lat)
    return np.sin(la) * np.sin(decl) + np.cos(la) * np.cos(decl) * np.cos(ha)


def meta_base(hora, info, extra):
    return {"version": VERSION, "actualizado": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "last_modified": hora.strftime("%Y-%m-%dT%H:%MZ"),        # clave de caché del dashboard
            "hora": hora.strftime("%Y-%m-%dT%H:%MZ"), "hora_aprox": False, "satelite": SATELITE,
            "limites": [[ir.SUR, ir.OESTE], [ir.NORTE, ir.ESTE]],
            "polar": {"x0": ir.POLAR_CAJA[0], "y0": ir.POLAR_CAJA[1], "x1": ir.POLAR_CAJA[2], "y1": ir.POLAR_CAJA[3]},
            "hielo": {"x0": ir.HIELO_CAJA[0], "y0": ir.HIELO_CAJA[1], "x1": ir.HIELO_CAJA[2], "y1": ir.HIELO_CAJA[3]},
            "fuente": PAGINA, "imagen": f"{URL_BUCKET}/{info['archivo']}", "origen": "propio (NOAA GOES L2 CMIP)",
            "descarga": info, **extra}


def procesar_ir():
    previo = leer_json(SALIDA / "satelite.json", {})
    clave, tam, hora = ultimo_barrido(CANAL_IR)
    if previo.get("archivo") == clave and previo.get("version") == VERSION and os.environ.get("FORZAR") != "1":
        log("IR: sin cambios", hora); return
    res, info = leer_canal(clave, tam, topes=True)
    zonas_topes = info.pop("_topes", None)
    if zonas_topes:
        guardar_topes(hora, zonas_topes, clave)
    nombres = {"mercator": "satelite_ir.png", "polar": "satelite_polar.png", "hielo": "satelite_hielo.png"}
    for k, (val, _, _) in res.items():
        guardar_rgba(pintar_ir(val - 273.15), SALIDA / nombres[k])
    t = res["mercator"][0] - 273.15
    meta = meta_base(hora, info, {"archivo": clave, "canal": "13 · IR onda larga", "umbral_nube_c": ir.T_CLARO,
                                  "umbral_color_c": ir.T_COLOR,
                                  "t_min_c": round(float(np.nanmin(t)), 1) if np.isfinite(t).any() else None})
    (SALIDA / "satelite.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1))
    log(f"IR: {SATELITE} {hora:%Y-%m-%d %H:%M} UTC · lectura {info['lectura']} en {info['segundos']} s · "
        f"recorte {info['recorte']} · T mín {meta['t_min_c']} °C")


def procesar_vis():
    previo = leer_json(SALIDA / "satelite_vis.json", {})
    clave, tam, hora = ultimo_barrido(CANAL_VIS)
    if previo.get("archivo") == clave and previo.get("version") == VERSION and os.environ.get("FORZAR") != "1":
        log("Visible: sin cambios", hora); return
    # De noche en todo el dominio no hay nada que mostrar: se evita la descarga
    lat, lon = grilla_mercator()
    if (cos_cenital(hora, lat[::20, ::20], lon[::20, ::20]) >= 0.10).mean() < 0.01:
        log("Visible: de noche en todo el dominio, no se procesa", hora); return
    res, info = leer_canal(clave, tam, sigma=SIGMA_VIS)
    nombres = {"mercator": "satelite_vis.png", "polar": "satelite_vis_polar.png", "hielo": "satelite_vis_hielo.png"}
    frac_dia = None
    for k, (R, la, lo) in res.items():
        mu = cos_cenital(hora, la, lo)
        noche = mu < 0.10
        Rc = np.clip(np.where(np.isfinite(R), R, 0) / np.maximum(mu, 0.40) ** 0.8, 0, 1)
        idx = vis.pintar(Rc, noche | ~np.isfinite(R))
        vis.guardar(idx, SALIDA / nombres[k])
        if k == "mercator":
            frac_dia = round(float(1 - noche.mean()), 2)
    meta = meta_base(hora, info, {"archivo": clave, "canal": "01 · visible azul", "reflectancia_min": vis.R_CLARO,
                                  "fraccion_de_dia": frac_dia})
    (SALIDA / "satelite_vis.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1))
    log(f"Visible: {SATELITE} {hora:%Y-%m-%d %H:%M} UTC · lectura {info['lectura']} en {info['segundos']} s · "
        f"recorte {info['recorte']} · fracción de día {frac_dia}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--solo", choices=["ir", "vis"])
    a = ap.parse_args()
    SALIDA.mkdir(parents=True, exist_ok=True)
    for nombre, fn in (("ir", procesar_ir), ("vis", procesar_vis)):
        if a.solo and a.solo != nombre:
            continue
        try:
            fn()
        except Exception as e:                       # un canal que falla no detiene al otro ni la publicación
            log(f"{nombre.upper()}: error", repr(e))


if __name__ == "__main__":
    main()
    sys.exit(0)
