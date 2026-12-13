#!/usr/bin/env python3
"""Frentes automáticos con FrontFinder (NOAA / AI2ES) sobre ECMWF IFS open data — prueba en la página Desarrollo.

Modelo: FrontFinder v2.0.1 (UNet3+, Keras 3), pesos públicos CC0 en Hugging Face (aaaTman/FrontFinder,
archivo v2.0.1.keras). Código de referencia: https://github.com/ai2es/fronts (configs/sooner_eval_regions_v2.0.1.yaml).

Entrada (27 canales, el mismo orden con que se entrenó; la normalización min-max va dentro del modelo):
  para cada nivel 1000, 925, 850, 700, 500, 300 hPa:  θe, u, v, q   (24 canales, nivel por fuera, variable por dentro)
  u10, v10, geopotencial de superficie                              (3 canales)
θe se calcula con Bolton (1980) ec. 43, igual que fronts/data/derived.py. El geopotencial de superficie es el de
ERA5 (ml/frentes_ff/zsfc_era5_sh.npz, extraído del archivo público ARCO ERA5 de Google), igual que en el entrenamiento.

Hemisferio sur: el modelo se entrenó con análisis de NOAA del hemisferio norte. Igual que fronts.espr.ai y que
fronts/evaluation/global_eval.py, la grilla se refleja respecto del ecuador (filas invertidas y componente
meridional del viento con signo cambiado), se corre el modelo y la salida se vuelve a reflejar.

Salida: data/frentes_ff.json con líneas de frente por hora de pronóstico, para la capa Leaflet de Desarrollo.

Simbología: la red entrega el tipo de frente, pero no hacia dónde avanza. El lado de los triángulos y semicírculos
se estima a ambos lados de cada tramo (unos 150 km). El lado cálido es el de mayor temperatura media de la capa
1000–500 hPa (equivale al espesor de la capa). No se usa θe de 850 hPa: sobre el Pacífico subtropical 850 hPa queda
sobre la inversión, el aire subsidente del anticiclón es muy seco y su θe resulta menor que la del aire más frío del
sur, lo que invertía los símbolos.
  frente frío     → triángulos hacia el lado cálido (el aire frío avanza sobre el cálido)
  frente cálido   → semicírculos hacia el lado frío
  frente ocluido  → símbolos hacia donde sopla el viento normal a la línea (si es casi nulo, hacia el lado cálido)
  estacionario    → triángulos hacia el lado cálido y semicírculos hacia el frío
Cada línea se guarda ordenada de modo que los símbolos van a su IZQUIERDA (con el norte arriba), y lleva "s": 1.

Centros de alta y baja presión: se calculan con la presión a nivel del mar del mismo IFS (misma corrida y hora que los
frentes), no se copian de ninguna carta. Extremo local en una ventana de 10° tras un suavizado leve, con al menos
4 hPa de diferencia con el valor opuesto de un entorno de 20° (descarta zonas planas), descartando los
puntos con terreno sobre 1000 m (presión reducida poco representativa) y los bordes del dominio. Van en "centros".
Uso:
  python scripts/frentes_ff.py                       # última corrida 00/12 UTC disponible
  python scripts/frentes_ff.py --fecha 20261213 --hora 0 --pasos 0,6,12
  python scripts/frentes_ff.py --modelo ruta/v2.0.1.keras   (sin descargar de Hugging Face)
"""
import argparse
import json
import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

RAIZ = Path(__file__).resolve().parent.parent
DATA = RAIZ / "data"
ZSFC = RAIZ / "ml" / "frentes_ff" / "zsfc_era5_sh.npz"

HF_REPO, HF_ARCHIVO = "aaaTman/FrontFinder", "v2.0.1.keras"
NIVELES = [1000, 925, 850, 700, 500, 300]
# Dominio de cálculo (más amplio que el área de MeteoIA, para que la red tenga contexto sinóptico)
LAT_N, LAT_S = 0.0, -80.0
LON_O, LON_E = 150.0, 340.0          # 150° E → 20° O, en grados 0–360
PASOS_DEF = list(range(0, 73, 6)) + [84, 96, 108, 120]
MULTIPLO = 16                        # la UNet3+ de 4 niveles reduce la grilla 8 veces; 16 deja margen
# Clases de salida (índice en el vector one-hot; fronts/constants.py)
CLASES = {1: "CF", 2: "WF", 3: "SF", 4: "OF", 5: "DL", 6: "TROF", 7: "TT", 8: "INST"}
DIBUJAR = ["CF", "WF", "SF", "OF", "TROF"]
VERSION = 5                          # 2: líneas orientadas para triángulos y semicírculos · 3: centros A/B del IFS · 5: lado cálido por temperatura media 1000–500 hPa y relieve recortado
VENTANA_CENTROS = 41                 # puntos de grilla (10° a 0,25°), igual criterio que las isobaras GFS de carta.py
COTA_MAX_CENTROS = 1000.0            # m: sobre esa altura no se marcan centros
RELIEVE_CENTROS = 4.0                # hPa: la alta debe superar en esto al mínimo de su entorno (la baja, quedar bajo el máximo)
VENTANA_RELIEVE = 81                 # puntos (20°): entorno amplio, porque los anticiclones subtropicales son muy anchos
DIST_LADO = 1.5                      # grados de latitud (≈ 165 km) a cada lado de la línea para comparar temperatura y viento
UMBRAL = 0.30                        # probabilidad mínima (sin calibrar) para trazar un frente
LARGO_MIN = 8                        # puntos de grilla (≈ 200 km) para conservar un tramo
# Relieve. El entrenamiento (análisis NOAA sobre Norteamérica) solo vio geopotencial de superficie entre unos
# -905 y 34 175 m²/s² (hasta ≈ 3 500 m). Los Andes y la meseta antártica superan ese rango y la red extrapola:
# por eso el canal se recorta al rango del entrenamiento y no se trazan frentes sobre terreno alto.
ZS_CANAL = 26
ZS_ENT = (-905.19923, 34175.50013)   # respaldo, si el modelo no expone su capa de normalización
ZS_MAX_TRAZO = 1500.0 * 9.80665      # no se trazan frentes donde el terreno supera 1 500 m
NIVELES_CAPA = [1000, 925, 850, 700, 500]   # capa para la temperatura media (lado cálido de cada frente)

_R_D, _C_PD, _L_V, _EPS = 287.05, 1004.0, 2.501e6, 0.622


def theta_e(t, q, p_hpa):
    """Temperatura potencial equivalente (K), Bolton (1980) ec. 43, como fronts/data/derived.py."""
    q = np.clip(q, 1e-9, None)
    r = q / (1.0 - q)
    e = r / (_EPS + r) * p_hpa
    log_e = np.log(e / 6.112)
    td = 243.5 * log_e / (17.67 - log_e) + 273.15
    tl = 1.0 / (1.0 / (td - 56.0) + np.log(t / td) / 800.0) + 56.0
    th = t * (1000.0 / p_hpa) ** (_R_D / _C_PD)
    return th * np.exp((_L_V * r) / (_C_PD * tl))


# ------------------------------------------------------------------ descarga IFS
def ultima_corrida(cliente):
    """Última corrida 00 o 12 UTC con la hora 120 publicada."""
    d = cliente.latest(type="fc", step=120, param="t")
    if d.hour not in (0, 12):
        d = d.replace(hour=0 if d.hour < 12 else 12)
    return d


def descargar(cliente, fecha, hora, pasos, carpeta):
    pl = Path(carpeta) / "pl.grib2"
    sfc = Path(carpeta) / "sfc.grib2"
    cliente.retrieve(date=fecha, time=hora, type="fc", step=pasos, param=["t", "q", "u", "v"], levelist=NIVELES, target=str(pl))
    cliente.retrieve(date=fecha, time=hora, type="fc", step=pasos, param=["10u", "10v", "msl"], target=str(sfc))
    return pl, sfc


def recortar(da):
    """Lleva la longitud a 0–360, ordena y recorta al dominio de cálculo (latitud de norte a sur)."""
    da = da.assign_coords(longitude=(da.longitude % 360)).sortby("longitude")
    lon = da.longitude.values
    sel = (lon >= LON_O) & (lon <= LON_E)
    da = da.isel(longitude=np.flatnonzero(sel))
    return da.sel(latitude=slice(LAT_N, LAT_S))


def leer_campos(pl, sfc):
    import xarray as xr
    dp = xr.open_dataset(pl, engine="cfgrib", backend_kwargs={"indexpath": ""})
    ds = xr.open_dataset(sfc, engine="cfgrib", backend_kwargs={"indexpath": ""})
    dp = recortar(dp)
    ds = recortar(ds)
    if "step" not in dp.dims:         # con un solo paso cfgrib deja «step» como coordenada escalar
        dp = dp.expand_dims("step")
    if "step" not in ds.dims:
        ds = ds.expand_dims("step")
    return dp, ds


def zsfc_dominio(lat, lon):
    z = np.load(ZSFC)
    zlat, zlon = z["lat"], z["lon"]
    i = [int(np.argmin(np.abs(zlat - v))) for v in lat]
    j = [int(np.argmin(np.abs(zlon - v))) for v in lon]
    zz = z["z"][np.ix_(i, j)]
    if np.max(np.abs(zlat[i] - lat)) > 1e-3 or np.max(np.abs(zlon[j] - lon)) > 1e-3:
        raise RuntimeError("La grilla del geopotencial ERA5 no coincide con la de IFS")
    return zz.astype(np.float32)


def apilar(dp, ds, k, zs):
    """Arreglo (lat, lon, 27) del paso k en el orden del entrenamiento."""
    canales = []
    for lev in NIVELES:
        t = dp["t"].isel(step=k).sel(isobaricInhPa=lev).values
        q = dp["q"].isel(step=k).sel(isobaricInhPa=lev).values
        u = dp["u"].isel(step=k).sel(isobaricInhPa=lev).values
        v = dp["v"].isel(step=k).sel(isobaricInhPa=lev).values
        canales += [theta_e(t, q, float(lev)), u, v, q]
    canales += [ds["u10"].isel(step=k).values, ds["v10"].isel(step=k).values, zs]
    x = np.stack(canales, axis=-1).astype(np.float32)
    if not np.isfinite(x).all():
        raise RuntimeError(f"Valores no finitos en la entrada del paso {k}")
    return x


# Canales con componente meridional del viento (se les cambia el signo al reflejar)
IDX_V = [NIVELES.index(l) * 4 + 2 for l in NIVELES] + [25]


def reflejar(x):
    y = x[::-1].copy()
    y[..., IDX_V] *= -1.0
    return y


# ------------------------------------------------------------------ modelo
def cargar_modelo(ruta):
    import keras
    import fronts.layers  # noqa: F401  (registra las capas propias)
    from fronts.model import SharedTargetModel
    if not ruta:
        from huggingface_hub import hf_hub_download
        ruta = hf_hub_download(HF_REPO, HF_ARCHIVO)
    return keras.models.load_model(ruta, compile=False, custom_objects={"SharedTargetModel": SharedTargetModel}), ruta


def rangos_entrenamiento(modelo):
    """Mínimo y máximo por canal de la capa Rescaling del modelo (para verificar el orden de los canales)."""
    for capa in modelo.layers:
        if capa.name == "input_normalization":
            esc = np.asarray(capa.scale, dtype=np.float64)
            off = np.asarray(capa.offset, dtype=np.float64)
            mn = -off / esc
            return mn, mn + 1.0 / esc
    return None, None


def inferir(modelo, x):
    """x (lat, lon, C) en orientación hemisferio norte → probabilidades (lat, lon, 9)."""
    h, w = x.shape[:2]
    ph, pw = -h % MULTIPLO, -w % MULTIPLO
    xp = np.pad(x, ((ph // 2, ph - ph // 2), (pw // 2, pw - pw // 2), (0, 0)), mode="reflect")
    y = modelo(xp[None], training=False)
    if isinstance(y, (list, tuple)):
        y = y[0]
    y = np.asarray(y)[0]
    return y[ph // 2: ph // 2 + h, pw // 2: pw // 2 + w]


# ------------------------------------------------------------------ líneas
VEC = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def trazar(esq):
    """Convierte un esqueleto binario en tramos (listas de (fila, col)), cortando en las uniones."""
    h, w = esq.shape
    pts = set(zip(*np.nonzero(esq)))

    def vec(p):
        return [(p[0] + a, p[1] + b) for a, b in VEC if (p[0] + a, p[1] + b) in pts]

    grado = {p: len(vec(p)) for p in pts}
    usados = set()
    tramos = []

    def caminar(a, b):
        tramo = [a, b]
        usados.add(frozenset((a, b)))
        prev, cur = a, b
        while grado[cur] == 2:
            sig = [n for n in vec(cur) if n != prev and frozenset((cur, n)) not in usados]
            if not sig:
                break
            prev, cur = cur, sig[0]
            usados.add(frozenset((prev, cur)))
            tramo.append(cur)
        return tramo

    nodos = [p for p in pts if grado[p] != 2]
    for n in nodos:
        for m in vec(n):
            if frozenset((n, m)) not in usados:
                tramos.append(caminar(n, m))
    for p in pts:                      # anillos cerrados sin nodos
        for m in vec(p):
            if frozenset((p, m)) not in usados:
                tramos.append(caminar(p, m))
    return tramos


def rdp(pts, tol):
    pts = np.asarray(pts, dtype=float)
    if len(pts) < 3:
        return pts
    a, b = pts[0], pts[-1]
    ab = b - a
    n = np.hypot(*ab)
    d = np.abs(ab[0] * (pts[:, 1] - a[1]) - ab[1] * (pts[:, 0] - a[0])) / n if n > 0 else np.hypot(*(pts - a).T)
    i = int(np.argmax(d))
    if d[i] > tol:
        return np.vstack([rdp(pts[: i + 1], tol)[:-1], rdp(pts[i:], tol)])
    return np.vstack([a, b])


def chaikin(pts, it=2):
    pts = np.asarray(pts, dtype=float)
    for _ in range(it):
        if len(pts) < 3:
            break
        q = 0.75 * pts[:-1] + 0.25 * pts[1:]
        r = 0.25 * pts[:-1] + 0.75 * pts[1:]
        pts = np.vstack([pts[0], np.column_stack([q, r]).reshape(-1, 2), pts[-1]])
    return pts


def _muestrear(campo, lat, lon, la, lo):
    """Interpolación bilineal de campo (lat de norte a sur, lon creciente 0–360) en los puntos (la, lo)."""
    from scipy.ndimage import map_coordinates
    fi = np.interp(la, lat[::-1], np.arange(len(lat))[::-1].astype(float))
    fj = np.interp(lo % 360, lon, np.arange(len(lon)).astype(float))
    return map_coordinates(campo, [fi, fj], order=1, mode="nearest")


def temperatura_capa(dp, k):
    """Temperatura media (K) de la capa 1000–500 hPa, ponderada por ln p: proporcional al espesor de la capa."""
    lp = np.log(np.array(NIVELES_CAPA, dtype=float))
    t = [dp["t"].isel(step=k).sel(isobaricInhPa=lev).values.astype(float) for lev in NIVELES_CAPA]
    acum = sum(0.5 * (t[i] + t[i + 1]) * (lp[i] - lp[i + 1]) for i in range(len(t) - 1))
    return (acum / (lp[0] - lp[-1])).astype(np.float32)


def lado_simbolos(ll, tipo, campos, lat, lon):
    """+1 si los símbolos van a la izquierda de la línea ll (lat, lon 0–360, con el norte arriba), −1 si a la derecha."""
    tc, u, v = campos                                              # temperatura media de la capa, u y v de 850 hPa
    a, b = ll[:-1], ll[1:]
    lam = 0.5 * (a[:, 0] + b[:, 0])
    lom = 0.5 * (a[:, 1] + b[:, 1])
    cl = np.cos(np.radians(lam))
    dx, dy = (b[:, 1] - a[:, 1]) * cl, b[:, 0] - a[:, 0]          # este, norte (en grados de arco)
    largo = np.hypot(dx, dy)
    ok = largo > 0
    if not ok.any():
        return 1
    nx, ny = -dy[ok] / largo[ok], dx[ok] / largo[ok]               # normal unitaria hacia la izquierda
    lam, lom, cl, w = lam[ok], lom[ok], cl[ok], largo[ok]
    izq = _muestrear(tc, lat, lon, lam + ny * DIST_LADO, lom + nx * DIST_LADO / cl)
    der = _muestrear(tc, lat, lon, lam - ny * DIST_LADO, lom - nx * DIST_LADO / cl)
    calido_izq = 1 if np.sum((izq - der) * w) >= 0 else -1        # +1: el aire cálido está a la izquierda
    if tipo in ("CF", "SF"):
        return calido_izq
    if tipo == "WF":
        return -calido_izq
    # Ocluido: viento de 850 hPa normal a la línea, promediado a lo largo del tramo
    vn = np.sum((_muestrear(u, lat, lon, lam, lom) * nx + _muestrear(v, lat, lon, lam, lom) * ny) * w) / np.sum(w)
    return calido_izq if abs(vn) < 1.0 else (1 if vn > 0 else -1)


def centros_presion(msl_hpa, lat, lon, zs):
    """Altas y bajas: extremos locales de la presión a nivel del mar (hPa) en una ventana de VENTANA_CENTROS puntos."""
    from scipy.ndimage import gaussian_filter, maximum_filter, minimum_filter
    v = gaussian_filter(msl_hpa.astype(float), 2.0)
    rel = {"A": v - minimum_filter(v, size=VENTANA_RELIEVE, mode="nearest"), "B": maximum_filter(v, size=VENTANA_RELIEVE, mode="nearest") - v}
    alto = zs / 9.80665 > COTA_MAX_CENTROS
    b = VENTANA_CENTROS // 2
    res = []
    for tipo, filtro in (("A", maximum_filter), ("B", minimum_filter)):
        ext = (v == filtro(v, size=VENTANA_CENTROS, mode="nearest")) & (rel[tipo] >= RELIEVE_CENTROS)
        for i, j in zip(*np.where(ext & ~alto)):
            if b // 2 < i < v.shape[0] - b // 2 and b // 2 < j < v.shape[1] - b // 2:
                res.append({"t": tipo, "p": int(round(float(msl_hpa[i, j]))), "c": [round(float(lat[i]), 2), round(float(lon[j]) - 360.0, 2)]})
    return res


def lineas(prob, lat, lon, umbral=UMBRAL, campos=None, zs=None):
    from scipy import ndimage
    from skimage.morphology import skeletonize
    frentes = prob[..., 1:]
    clase = np.argmax(frentes, axis=-1) + 1
    pmax = frentes.max(axis=-1)
    res = []
    for k, nombre in CLASES.items():
        if nombre not in DIBUJAR:
            continue
        m = (clase == k) & (pmax >= umbral)
        if zs is not None:
            m &= zs < ZS_MAX_TRAZO          # sin frentes sobre cordillera ni meseta antártica
        if m.sum() < LARGO_MIN:
            continue
        m = ndimage.binary_closing(m, iterations=1)
        et, n = ndimage.label(m, structure=np.ones((3, 3)))
        if n:
            tam = ndimage.sum(m, et, index=np.arange(1, n + 1))
            m = np.isin(et, 1 + np.flatnonzero(tam >= LARGO_MIN))
        esq = skeletonize(m)
        for tramo in trazar(esq):
            if len(tramo) < LARGO_MIN:
                continue
            f = np.array([p[0] for p in tramo]); c = np.array([p[1] for p in tramo])
            p_tramo = float(np.round(np.mean(prob[f, c, k]), 2))
            ll = np.column_stack([lat[f], lon[c]])
            ll = chaikin(rdp(ll, 0.25), 2)
            item = {"t": nombre, "p": p_tramo}
            if campos is not None and nombre in ("CF", "WF", "SF", "OF"):
                if lado_simbolos(ll, nombre, campos, lat, lon) < 0:
                    ll = ll[::-1]                                      # se invierte para que los símbolos queden a la izquierda
                item["s"] = 1
            item["c"] = [[round(float(a), 2), round(float(b) - 360.0, 2)] for a, b in ll]
            res.append(item)
    return res


# ------------------------------------------------------------------ principal
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fecha", help="AAAAMMDD de la corrida IFS (por defecto, la última)")
    ap.add_argument("--hora", type=int, choices=[0, 12])
    ap.add_argument("--pasos", help="horas de pronóstico separadas por coma")
    ap.add_argument("--fuente", default=os.environ.get("FF_FUENTE", "ecmwf"), help="ecmwf, aws, azure o google")
    ap.add_argument("--modelo", help="ruta local del .keras (si no, se descarga de Hugging Face)")
    ap.add_argument("--salida", default=str(DATA / "frentes_ff.json"))
    ap.add_argument("--npz", help="guarda también las probabilidades (para verificación)")
    a = ap.parse_args()

    from ecmwf.opendata import Client
    cliente = Client(source=a.fuente, model="ifs", resol="0p25")
    if a.fecha:
        corrida = datetime.strptime(a.fecha, "%Y%m%d").replace(hour=a.hora or 0, tzinfo=timezone.utc)
    else:
        corrida = ultima_corrida(cliente).replace(tzinfo=timezone.utc)
    pasos = [int(s) for s in a.pasos.split(",")] if a.pasos else PASOS_DEF
    print(f"IFS {corrida:%Y-%m-%d %H} UTC, pasos {pasos}")

    previo = {}
    try:
        previo = json.loads(Path(a.salida).read_text())
    except Exception:
        pass
    if (previo.get("corrida") == corrida.strftime("%Y-%m-%dT%HZ") and previo.get("pasos_pedidos") == pasos
            and previo.get("version") == VERSION):
        print("Corrida ya procesada; sin cambios")
        return 0

    modelo, ruta = cargar_modelo(a.modelo)
    print("Modelo:", ruta, "entrada", modelo.input_shape)
    mn, mx = rangos_entrenamiento(modelo)
    zs_lim = (float(mn[ZS_CANAL]), float(mx[ZS_CANAL])) if mn is not None else ZS_ENT

    with tempfile.TemporaryDirectory() as tmp:
        pl, sfc = descargar(cliente, corrida.strftime("%Y%m%d"), corrida.hour, pasos, tmp)
        dp, ds = leer_campos(pl, sfc)
        lat = dp.latitude.values.astype(float)
        lon = dp.longitude.values.astype(float)
        zs = zsfc_dominio(lat, lon)
        salida_pasos, probs, diag = [], [], []
        for k, fh in enumerate(pasos):
            x = apilar(dp, ds, k, zs)
            if k == 0 and mn is not None:
                for ci in range(x.shape[-1]):
                    diag.append({"canal": ci, "ifs_min": round(float(x[..., ci].min()), 5), "ifs_max": round(float(x[..., ci].max()), 5),
                                 "ent_min": round(float(mn[ci]), 5), "ent_max": round(float(mx[ci]), 5)})
            x[..., ZS_CANAL] = np.clip(x[..., ZS_CANAL], *zs_lim)   # después del diagnóstico, que muestra el valor original
            p = inferir(modelo, reflejar(x))[::-1]      # se corre reflejado y se devuelve al hemisferio sur
            probs.append(p.astype(np.float16))
            i850 = NIVELES.index(850) * 4                   # u, v de 850 hPa (sin reflejar)
            ln = lineas(p, lat, lon, campos=(temperatura_capa(dp, k), x[..., i850 + 1], x[..., i850 + 2]), zs=zs)
            valida = corrida + timedelta(hours=fh)
            try:
                cen = centros_presion(ds["msl"].isel(step=k).values / 100.0, lat, lon, zs)
            except Exception as e:                     # sin centros no se pierden los frentes
                print("  centros A/B:", e); cen = []
            salida_pasos.append({"fhr": fh, "valida": valida.strftime("%Y-%m-%dT%HZ"), "lineas": ln, "centros": cen})
            print(f"  +{fh:3d} h  {len(ln)} tramos  {len(cen)} centros  pmax={float(p[..., 1:].max()):.2f}")

    doc = {
        "version": VERSION,
        "simbolos": "Lado cálido por temperatura media 1000–500 hPa (ocluido: viento de 850 hPa); los símbolos van a la izquierda de cada línea con \"s\": 1.",
        "relieve": {"recorte_m2s2": [round(zs_lim[0], 1), round(zs_lim[1], 1)], "sin_trazo_sobre_m": 1500},
        "centros": "Altas (A) y bajas (B) calculadas con la presión a nivel del mar del mismo IFS, valor en hPa.",
        "modelo": "FrontFinder v2.0.1 (NOAA/AI2ES, UNet3+, CC0)",
        "fuente_datos": "ECMWF IFS open data 0,25° (CC-BY-4.0)",
        "corrida": corrida.strftime("%Y-%m-%dT%HZ"),
        "pasos_pedidos": pasos,
        "generado": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "umbral": UMBRAL,
        "dominio": [LAT_S, LAT_N, LON_O - 360, LON_E - 360],
        "nota": "Prueba sin validar en el hemisferio sur: el modelo se entrenó con análisis de NOAA del hemisferio norte y se aplica reflejando la grilla.",
        "pasos": salida_pasos,
    }
    Path(a.salida).write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
    print("Escrito", a.salida)
    if diag:
        Path(a.salida).with_name("frentes_ff_diag.json").write_text(json.dumps(diag, indent=1))
    if a.npz:
        np.savez_compressed(a.npz, p=np.stack(probs), lat=lat, lon=lon, pasos=np.array(pasos), corrida=corrida.strftime("%Y%m%d%H"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
