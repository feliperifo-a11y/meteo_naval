"""Piezas compartidas del aprendizaje de frentes con las cartas de superficie del Servicio (2026).

Grilla de trabajo: 0,25°, 240 × 288 puntos, de 6° S a 65,75° S y de 122° O a 50,25° O. Cubre el 94 % del área de la
carta digital y sus lados son múltiplos de 16, como exige la UNet3+ de FrontFinder.
"""
import json
import os
from pathlib import Path

import numpy as np

DATOS = Path(os.environ.get("FRENTES_DATOS", Path.home() / "meteoia-ml" / "datos" / "frentes"))
ETIQUETAS = DATOS / "etiquetas_2026" / "frentes_2026.json"
REVISAR = DATOS / "etiquetas_2026" / "revisar_encuadre.txt"
MUESTRAS = DATOS / "ml" / "muestras"           # un .npz por carta: x (240, 288, 27), y (240, 288), m (240, 288)
MODELOS = DATOS / "ml" / "modelos"
EVALUACION = DATOS / "ml" / "evaluacion"
ANIO = 2026

LAT0, LON0, PASO, NY, NX = -6.0, -122.0, 0.25, 240, 288
LATS = LAT0 - PASO * np.arange(NY)               # norte → sur
LONS = LON0 + PASO * np.arange(NX)               # oeste → este (grados negativos)

NIVELES = [1000, 925, 850, 700, 500, 300]
# Clases de FrontFinder v2.0.1 (fronts/constants.py): 0 fondo, 1 CF, 2 WF, 3 SF, 4 OF, 5 DL, 6 TROF, 7 TT, 8 INST
CLASE = {"CF": 1, "WF": 2, "SF": 3, "OF": 4}
N_CLASES = 9
IDX_V = [NIVELES.index(l) * 4 + 2 for l in NIVELES] + [25]   # canales de viento meridional (cambian de signo al reflejar)
ZS_CANAL = 26
ZS_ENT = (-905.19923, 34175.50013)               # rango del geopotencial de superficie visto en el entrenamiento

# Proyección de la carta digital de 1000 × 800 (la misma de scripts/carta.py)
A, B, SX, SY, L0 = 519.41, 866.82, 1125.44, 1001.72, -90.08
MARCO = (49, 28, 992, 793)
RECUADROS = [(55, 33, 360, 100), (720, 735, 995, 795)]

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


def fwd_carta(lon, lat):
    r = np.tan(np.pi / 4 + np.radians(lat) / 2)
    d = np.radians(np.asarray(lon) - L0)
    return A + SX * r * np.sin(d), B - SY * r * np.cos(d)


def mascara_cobertura():
    """Puntos de la grilla que caen dentro del área dibujada de la carta (fuera de ahí no hay etiqueta)."""
    LO, LA = np.meshgrid(LONS, LATS)
    x, y = fwd_carta(LO, LA)
    m = (x >= MARCO[0]) & (x < MARCO[2]) & (y >= MARCO[1]) & (y < MARCO[3])
    for a, b, c, d in RECUADROS:
        m &= ~((x >= a) & (x < c) & (y >= b) & (y < d))
    return m


def cargar_etiquetas():
    d = json.loads(ETIQUETAS.read_text())
    revisar = set(REVISAR.read_text().split("\n")) if REVISAR.exists() else set()
    return {k: v for k, v in d.items() if "error" not in v and k not in revisar}


def hora_valida(v):
    """Fecha y hora UTC de la carta (año 2026)."""
    from datetime import datetime, timezone
    return datetime(ANIO, v["mes"], v["dia"], v["hora_utc"], tzinfo=timezone.utc)


def reflejar(x):
    """Hemisferio sur → orientación del hemisferio norte con que se entrenó FrontFinder."""
    y = x[::-1].copy()
    y[..., IDX_V] *= -1.0
    return y


def entrada_modelo(x):
    """x guardado (float16, orientación sur) → entrada del modelo (float32, reflejada, relieve recortado)."""
    x = x.astype(np.float32)
    x[..., ZS_CANAL] = np.clip(x[..., ZS_CANAL], *ZS_ENT)
    return reflejar(x)


def cargar_frontfinder(ruta=None):
    import keras
    import fronts.layers  # noqa: F401  (registra las capas propias)
    from fronts.model import SharedTargetModel
    if not ruta:
        from huggingface_hub import hf_hub_download
        ruta = hf_hub_download("aaaTman/FrontFinder", "v2.0.1.keras")
    return keras.models.load_model(ruta, compile=False, custom_objects={"SharedTargetModel": SharedTargetModel})


def predecir(modelo, x):
    """Probabilidades (240, 288, 9) en orientación sur para una muestra guardada."""
    y = modelo(entrada_modelo(x)[None], training=False)
    if isinstance(y, (list, tuple)):
        y = y[0]
    return np.asarray(y)[0][::-1]
