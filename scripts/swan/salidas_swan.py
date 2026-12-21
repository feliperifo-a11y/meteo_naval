#!/usr/bin/env python3
"""Etapa 6 del piloto SWAN: salidas para MeteoIA a partir de una corrida de correr_swan.sh.

  salidas_swan.py <AAAAMMDDHH> [valparaiso|talcahuano]  -> ~/wrf/swan/salidas/<ciclo>/

Talcahuano: carpetas talcahuano/ y bahia_concepcion/ y puntos_talcahuano.json en la misma salidas/<ciclo>/.

Por dominio (regional, valparaiso), en el mismo formato que la capa de oleaje WW3 de Desarrollo
(scripts/ww3.py y build/ww3.js): <dominio>/indice.json y un binario por plazo, <dominio>/fFFF.bin, con un
byte por valor, campos consecutivos, filas de norte a sur, 255 = sin dato (tierra o campo no presente).

  hs   altura significativa total (m)                 HSIGN
  tp   período pico (s)                               TPS (pico suavizado de SWAN)
  tm   período medio Tm01 (s)                         TM01
  dm   dirección media de procedencia (°)             DIR
  hw   altura del mar de viento (m)                   particiones con fracción de viento >= 0,333
  hsw  altura del mar de fondo (m)                    las demás particiones (hw² + hsw² = Hs², ver separar)
  tsw  período pico del mar de fondo principal (s)    partición de mar de fondo más alta
  dsw  dirección del mar de fondo principal (°)       ídem

Además puntos.json: series horarias en las bahías de WRF + IA de la costa central (IA_POS de
build/ia_comun.js) y en las boyas SHOA Concón y San Antonio, con el estado del mar según la escala de la
Armada. Cada punto usa la malla más fina que lo contiene y el nodo de mar más cercano (se informa cuál).
"""
import json
import math
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
from netCDF4 import Dataset
from scipy.io import loadmat

SWAN = Path.home() / "wrf" / "swan"
DOMINIOS = ["regional", "valparaiso"]          # de la más gruesa a la más fina
NOMBRES = {"regional": "Costa central (0,03°, ≈ 3 km)", "valparaiso": "Bahía de Valparaíso (≈ 300 m)",
           "talcahuano": "Talcahuano exterior (≈ 500 m)", "bahia_concepcion": "Bahía de Concepción (≈ 150 m)"}
BAHIAS = {   # mallas (gruesa -> fina), archivo de puntos, carpeta del viento, batimetría
    "valparaiso": (["regional", "valparaiso"], "puntos.json", "", "GEBCO_2026 (no apta para navegación)"),
    "talcahuano": (["talcahuano", "bahia_concepcion"], "puntos_talcahuano.json", "talcahuano",
                   "GEBCO_2026 PROVISIONAL (no apta para navegación; se reemplazará por cartas SHOA)"),
}
KM_WRF = {"d02": "3 km", "d04": "1 km"}
WSCUT = 0.333        # fracción de viento que define mar de viento (SwanSpectPart.ftn, igual que WW3)
NPART = 4            # partición 1 + NOSWLL=3 (armar_swan.py)
SIN_DATO = 255
HORAS_DETALLE = 120   # decisión de Felipe (2026-12-19): días 6–10 se publican como «tendencia, baja confianza»
VERSION = 1
# clave, escala (valor = byte / escala). hs con 0,05 m para distinguir los límites de la escala Armada.
CAMPOS = [("hs", 20), ("tp", 10), ("tm", 10), ("dm", 0.5), ("hw", 20), ("hsw", 20), ("tsw", 10), ("dsw", 0.5)]

# Escala de oleaje de la Armada (límite inferior inclusive), la misma de scripts/oleaje.py.
ESCALA = [(0.0, "Rizada"), (0.5, "Marejadilla"), (1.25, "Marejada"), (2.5, "Gruesa"), (4.0, "Muy gruesa"),
          (6.0, "Arbolada")]

PUNTOS = [  # (clave, nombre, lat, lon, fuente de la posición)
    ("LOSVILOS_centro_d08", "Los Vilos", -31.910, -71.530, "IA_POS"),
    ("QUINTERO_centro_d08", "Quintero", -32.770, -71.535, "IA_POS"),
    ("VALPARAISO_centro_d08", "Valparaíso", -33.020, -71.630, "IA_POS"),
    ("SANANTONIO_centro_d08", "San Antonio", -33.580, -71.640, "IA_POS"),
    ("boya_concon", "Boya Concón (SHOA)", -32.86374, -71.65882, "catálogo de boyas"),
    ("boya_sanantonio", "Boya San Antonio (SHOA)", -33.58946, -71.80803, "catálogo de boyas"),
]
PUNTOS_TALCAHUANO = [
    ("TALCAHUANO_centro_d09", "Talcahuano", -36.690, -73.100, "IA_POS"),
    ("LIRQUEN_centro_d09", "Lirquén", -36.700, -72.990, "IA_POS"),
    ("SANVICENTE_centro_d09", "San Vicente", -36.740, -73.165, "IA_POS"),
    ("boca_grande", "Boca Grande", -36.605, -73.010, "centro de la boca"),
    ("boca_chica", "Boca Chica", -36.625, -73.083, "centro de la boca"),
]
RUMBOS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]


def estado(hs):
    if hs is None or not math.isfinite(hs):
        return None
    nombre = ESCALA[0][1]
    for lim, n in ESCALA:
        if hs >= lim:
            nombre = n
    return nombre


# ---------------------------------------------------------------- lectura
def leer_nc(archivo):
    with Dataset(archivo) as d:
        t = d["time"][:]
        lon, lat = d["longitude"][:].astype(float), d["latitude"][:].astype(float)
        def campo(n):
            v = np.ma.filled(d[n][:].astype(float), np.nan)
            v[v < -900] = np.nan
            return v
        out = {"hs": campo("hs"), "tp": campo("tps"), "tm": campo("tm01"), "dm": campo("theta0"),
               "u": campo("xwnd"), "v": campo("ywnd")}
        if "depth" in d.variables:
            out["prof"] = campo("depth")
    tiempos = [datetime(1970, 1, 1, tzinfo=timezone.utc) + timedelta(seconds=float(s)) for s in t]
    return tiempos, lon, lat, out


def leer_particion(archivo, tiempos, forma):
    """Particiones del .mat de SWAN: variables <NOMBRE>_<AAAAMMDD>_<HHMMSS>, p. ej. HsPT01_20261219_000000."""
    m = loadmat(archivo)
    nombres = {"hs": "HsPT", "tp": "TpPT", "dir": "DrPT", "wf": "WfPT"}
    disponibles = sorted(k for k in m if not k.startswith("__"))
    pref = {}
    for clave, base in nombres.items():
        cand = [k for k in disponibles if k.startswith(base)]
        if not cand:
            raise KeyError(f"{archivo.name}: no hay variables {base}* (hay {disponibles[:8]}...)")
        pref[clave] = base
    out = {k: np.full((len(tiempos), NPART) + forma, np.nan) for k in nombres}
    for it, t in enumerate(tiempos):
        sufijo = t.strftime("_%Y%m%d_%H%M%S")
        for clave, base in pref.items():
            for p in range(NPART):
                k = f"{base}{p + 1:02d}{sufijo}"
                if k in m:
                    v = m[k].astype(float)
                    v[v < -900] = np.nan
                    out[clave][it, p] = v
    return out


def separar(par, hs):
    """Mar de viento y mar de fondo a partir de las particiones.

    hw = RSS de las particiones con fracción de viento >= WSCUT; hsw = RSS de las demás. Las 4 particiones de
    SWAN suman en energía ~2,3 % más que HSIGN (verificado en las corridas de prueba, p5–p95 0,99–1,02 en Hs),
    así que ambas se escalan para que hw² + hsw² = Hs²: el total publicado es siempre HSIGN.
    Período y dirección del mar de fondo: los de la partición de mar de fondo más alta.
    """
    hp, wf = par["hs"], par["wf"]
    valida = np.isfinite(hp) & (hp > 0)
    es_viento = valida & (wf >= WSCUT)
    es_fondo = valida & ~es_viento
    hw2 = np.sum(np.where(es_viento, hp ** 2, 0.0), axis=1)
    hf2 = np.sum(np.where(es_fondo, hp ** 2, 0.0), axis=1)
    tot = hw2 + hf2
    fac = np.where(tot > 0, hs ** 2 / np.where(tot > 0, tot, 1), np.nan)
    hw = np.where(hw2 > 0, np.sqrt(hw2 * fac), np.nan)
    hsw = np.where(hf2 > 0, np.sqrt(hf2 * fac), np.nan)
    fondo = np.where(es_fondo, hp, -1.0)
    k = np.argmax(fondo, axis=1)[:, None]
    hay = np.take_along_axis(fondo, k, axis=1)[:, 0] > 0
    tsw = np.where(hay, np.take_along_axis(par["tp"], k, axis=1)[:, 0], np.nan)
    dsw = np.where(hay, np.take_along_axis(par["dir"], k, axis=1)[:, 0], np.nan)
    return hw, hsw, tsw, dsw


# ---------------------------------------------------------------- escritura
def codificar(v, escala):
    b = np.full(v.shape, SIN_DATO, dtype=np.uint8)
    ok = np.isfinite(v)
    b[ok] = np.clip(np.rint(v[ok] * escala), 0, SIN_DATO - 1).astype(np.uint8)
    return b


def main():
    if len(sys.argv) not in (2, 3) or (len(sys.argv) == 3 and sys.argv[2] not in BAHIAS):
        sys.exit(__doc__)
    ciclo_txt = sys.argv[1]
    bahia = sys.argv[2] if len(sys.argv) == 3 else "valparaiso"
    global DOMINIOS, PUNTOS
    DOMINIOS, arch_puntos, sub_v, batim = BAHIAS[bahia]
    if bahia == "talcahuano":
        PUNTOS = PUNTOS_TALCAHUANO
    ciclo = datetime.strptime(ciclo_txt, "%Y%m%d%H").replace(tzinfo=timezone.utc)
    corr = SWAN / "corridas" / ciclo_txt
    sal = SWAN / "salidas" / ciclo_txt
    viento = json.loads((SWAN / "viento" / ciclo_txt / sub_v / "meta.json").read_text())
    km_wrf = KM_WRF.get(viento.get("wrf", "d02"), viento.get("wrf"))
    fuente_v = {h["fh"]: h["fuente"] for h in viento["horas"]}
    generado = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    datos = {}
    for dom in DOMINIOS:
        tiempos, lon, lat, f = leer_nc(corr / dom / f"{dom}.nc")
        par = leer_particion(corr / dom / "particion.mat", tiempos, f["hs"].shape[1:])
        f["hw"], f["hsw"], f["tsw"], f["dsw"] = separar(par, f["hs"])
        for k in ("dm", "dsw"):
            f[k] = np.mod(f[k], 360)
        datos[dom] = (tiempos, lon, lat, f)

        carpeta = sal / dom
        carpeta.mkdir(parents=True, exist_ok=True)
        plazos = []
        for it, t in enumerate(tiempos):
            fh = int(round((t - ciclo).total_seconds() / 3600))
            # filas de norte a sur, como data/ww3
            capas = [codificar(f[c][it][::-1], e) for c, e in CAMPOS]
            (carpeta / f"f{fh:03d}.bin").write_bytes(b"".join(x.tobytes() for x in capas))
            plazos.append({"fhr": fh, "archivo": f"f{fh:03d}.bin", "valido": t.strftime("%Y-%m-%dT%H:%MZ"),
                           "viento": fuente_v.get(fh, ""), **({"tendencia": True} if fh > HORAS_DETALLE else {})})
        indice = {
            "version": VERSION, "clave": ciclo_txt, "corrida": ciclo.strftime("%Y-%m-%dT%HZ"), "generado": generado,
            "dominio": dom, "nombre": NOMBRES[dom],
            "lat0": round(float(lat[-1]), 6), "lon0": round(float(lon[0]), 6),
            "nlat": len(lat), "nlon": len(lon),
            "dlat": -round(float(lat[1] - lat[0]), 9), "dlon": round(float(lon[1] - lon[0]), 9),
            "sin_dato": SIN_DATO, "campos": [{"clave": c, "escala": e} for c, e in CAMPOS],
            "plazos": plazos,
            "fuente": f"SWAN 41.51 (MeteoIA) anidado en NOAA GFS-Wave; viento WRF MeteoIA {km_wrf} 0–48 h y "
                      f"NOAA GFS 0,25° 49–{fh} h (sin WRF); después de +{HORAS_DETALLE} h solo tendencia, baja confianza",
            "horas_detalle": HORAS_DETALLE,
            "batimetria": batim,
            "escala_armada": [{"desde": a, "estado": b} for a, b in ESCALA],
        }
        (carpeta / "indice.json").write_text(json.dumps(indice, ensure_ascii=False, separators=(",", ":")),
                                             encoding="utf-8")
        tam = sum(p.stat().st_size for p in carpeta.glob("f*.bin"))
        print(f"{dom}: {len(plazos)} plazos · {len(lat)}×{len(lon)} · {tam / 1e6:.1f} MB")

    # ---------------- puntos
    salida = {"version": VERSION, "clave": ciclo_txt, "corrida": ciclo.strftime("%Y-%m-%dT%HZ"),
              "generado": generado, "fuente": indice["fuente"],
              "escala_armada": indice["escala_armada"], "puntos": []}
    for clave, nombre, la, lo, origen in PUNTOS:
        elegido = None
        for dom in reversed(DOMINIOS):                       # primero la más fina
            tiempos, lon, lat, f = datos[dom]
            if not (lon[0] <= lo <= lon[-1] and lat[0] <= la <= lat[-1]):
                continue
            mar = np.isfinite(f["hs"]).all(axis=0)
            if not mar.any():
                continue
            LO, LA = np.meshgrid(lon, lat)
            dkm = np.hypot((LO - lo) * 111.32 * math.cos(math.radians(la)), (LA - la) * 111.32)
            dkm = np.where(mar, dkm, np.inf)
            j, i = np.unravel_index(np.argmin(dkm), dkm.shape)
            paso_km = (lon[1] - lon[0]) * 111.32 * math.cos(math.radians(la))
            if dkm[j, i] > 3 * paso_km:                      # sin mar cerca en esta malla
                continue
            elegido = (dom, j, i, float(dkm[j, i]))
            break
        if elegido is None:
            print(f"  {nombre}: fuera de las mallas o sin mar cercano; se omite")
            continue
        dom, j, i, dist = elegido
        tiempos, lon, lat, f = datos[dom]
        serie = []
        # El NetCDF de SWAN empaqueta el viento en int16 y algún valor cae en el _FillValue (−32768) aunque haya mar:
        # esos huecos aislados se rellenan interpolando en el tiempo.
        uv = {}
        for k in ("u", "v"):
            x = np.array(f[k][:, j, i], dtype=float)
            ok = np.isfinite(x)
            if ok.sum() >= 2 and not ok.all():
                x[~ok] = np.interp(np.flatnonzero(~ok), np.flatnonzero(ok), x[ok])
            uv[k] = x
        for it, t in enumerate(tiempos):
            v = {k: float(f[k][it, j, i]) for k in ("hs", "tp", "tm", "dm", "hw", "hsw", "tsw", "dsw")}
            v["u"], v["v"] = float(uv["u"][it]), float(uv["v"][it])
            r = lambda x, n=2: None if not math.isfinite(x) else round(x, n)
            vel = math.hypot(v["u"], v["v"])
            dirv = (math.degrees(math.atan2(-v["u"], -v["v"])) + 360) % 360
            fh = int(round((t - ciclo).total_seconds() / 3600))
            serie.append({
                "fh": fh, "valido": t.strftime("%Y-%m-%dT%H:%MZ"),
                "hs": r(v["hs"]), "estado": estado(v["hs"]), "tp": r(v["tp"], 1), "tm": r(v["tm"], 1),
                "dir": r(v["dm"], 0), "rumbo": RUMBOS[round(v["dm"] / 22.5) % 16] if math.isfinite(v["dm"]) else None,
                "hs_viento": r(v["hw"]), "hs_fondo": r(v["hsw"]), "tp_fondo": r(v["tsw"], 1), "dir_fondo": r(v["dsw"], 0),
                "viento_kt": r(vel / 0.514444, 1), "viento_dir": r(dirv, 0), "viento_fuente": fuente_v.get(fh, ""),
            })
        prof = float(f["prof"][0, j, i]) if "prof" in f else None
        salida["puntos"].append({
            "clave": clave, "nombre": nombre, "lat": la, "lon": lo, "origen_posicion": origen,
            "malla": dom, "nodo": {"lat": round(float(lat[j]), 5), "lon": round(float(lon[i]), 5),
                                   "distancia_km": round(dist, 2),
                                   "profundidad_m": None if prof is None or not math.isfinite(prof) else round(prof, 1)},
            "serie": serie})
        hs = [s["hs"] for s in serie if s["hs"] is not None]
        print(f"  {nombre}: malla {dom}, nodo a {dist:.2f} km, Hs {min(hs):.2f}–{max(hs):.2f} m")
    (sal / arch_puntos).write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Listo -> {sal}")


if __name__ == "__main__":
    main()
