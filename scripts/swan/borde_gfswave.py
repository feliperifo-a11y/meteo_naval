#!/usr/bin/env python3
"""Borde espectral de la malla SWAN regional desde las particiones de NOAA GFS-Wave (WAVEWATCH III, 0,25°).

No usa TPAR (un solo Hs/Tp/Dir), que borra los mares bimodales. En cada punto de GFS-Wave sobre el borde de la malla
regional y en cada plazo:

  1. lee el mar de viento (WVHGT/WVPER/WVDIR) y hasta tres mares de fondo (SWELL/SWPER/SWDIR 1..3);
  2. arma un espectro JONSWAP por partición con su Hs, su período pico y su dirección media, con dispersión
     direccional tipo Mitsuyasu (más angosta para mar de fondo, más ancha para mar de viento);
  3. suma las particiones y escribe un archivo espectral 2D de SWAN (SPEC2D, densidad de varianza m²/Hz/°);
  4. compara el Hs integrado del espectro reconstruido con HTSGW de GFS-Wave.

Qué trae cada campo (verificado en el código de WW3, model/src/ww3_grib.F90, rama develop, 2026-12-19):
  · WVPER / SWPER (en el GRIB2 se llaman «mean period») contienen el período PICO de la partición (PTP).
  · WVDIR / SWDIR son la dirección MEDIA de la partición (PDIR), en grados náuticos de procedencia.
  · La partición 0 se escribe como «wind waves» y las 1..3 como «swell» en orden de secuencia.

Parámetros de forma (gamma de JONSWAP y smax de la dispersión) en scripts/swan/dominios.json → "borde".

Salidas en $SWAN_RAIZ/borde/<ciclo>/:
    gfswave_fFFF.grib2       recorte de NOMADS (se reutiliza si ya está)
    <lado>_<nn>.sp2          un archivo SPEC2D por punto del borde, serie de 0 a --horas h (240 por omisión)
    boundspec.swn            líneas BOUNDSPEC para el INPUT de SWAN
    verificacion.json        Hs reconstruido vs HTSGW por punto y plazo, y resumen

Uso:  ~/wrf/swan/venv/bin/python scripts/swan/borde_gfswave.py [AAAAMMDDHH] [--horas 240] [--dominio regional]
      Sin ciclo: el 00 UTC del día (UTC) actual. --dominio: malla exterior de dominios.json (regional = costa
      central, salidas en borde/<ciclo>/; otra, p. ej. talcahuano, en borde/<ciclo>/<dominio>/).

Mallas cuyos lados no caen sobre la grilla de 0,25° (talcahuano): cada lado toma la línea de GFS-Wave más cercana
(a menos de 0,125°) y sus puntos dentro del lado ±0,125°; la distancia a lo largo del lado se acota a [0, largo].
No se interpolan particiones entre puntos (no tiene sentido mezclar la partición 1 de un punto con la de otro).
"""
import json
import math
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import requests

AQUI = Path(__file__).resolve().parent
RAIZ = Path(os.environ.get("SWAN_RAIZ", Path.home() / "wrf" / "swan"))
CONF = json.loads((AQUI / "dominios.json").read_text(encoding="utf-8"))
DOM = "regional"
if "--dominio" in sys.argv:
    DOM = sys.argv[sys.argv.index("--dominio") + 1]
REG = CONF[DOM]
BOR = CONF["borde"]
ESP = CONF["espectro"]
CAB = {"User-Agent": "meteoia-swan-piloto/1.0"}
PASO_GFS = 0.25

# Frecuencias y direcciones del archivo de borde: las mismas de la malla SWAN (Δf/f = 0,1; 10°).
FREQ = ESP["fmin"] * 1.1 ** np.arange(0, 200)
FREQ = FREQ[FREQ <= ESP["fmax"] * 1.0001]
DF = FREQ * (math.sqrt(1.1) - 1 / math.sqrt(1.1))          # ancho de cada banda (malla logarítmica)
DIRS = np.arange(ESP["ndir"]) * 360.0 / ESP["ndir"]         # náuticas, de procedencia
DTH = 360.0 / ESP["ndir"]


# ------------------------------------------------------------------ descarga
def url(ciclo, fhr):
    d, h = ciclo.strftime("%Y%m%d"), ciclo.strftime("%H")
    o, e = REG["lon_min"] - PASO_GFS + 360, REG["lon_max"] + PASO_GFS + 360
    s, n = REG["lat_min"] - PASO_GFS, REG["lat_max"] + PASO_GFS
    return (f"{BOR['fuente']}?dir=%2Fgfs.{d}%2F{h}%2Fwave%2Fgridded&file=gfswave.t{h}z.global.0p25.f{fhr:03d}.grib2"
            "&var_HTSGW=on&var_WVHGT=on&var_WVPER=on&var_WVDIR=on&var_SWELL=on&var_SWPER=on&var_SWDIR=on"
            f"&all_lev=on&subregion=&toplat={n}&leftlon={o}&rightlon={e}&bottomlat={s}")


def descargar(ciclo, plazos, carpeta):
    for f in plazos:
        dest = carpeta / f"gfswave_f{f:03d}.grib2"
        if dest.exists() and dest.stat().st_size > 1000:
            continue
        for intento in range(4):
            try:
                r = requests.get(url(ciclo, f), headers=CAB, timeout=120)
                if r.ok and r.content[:4] == b"GRIB":
                    dest.write_bytes(r.content)
                    break
                err = f"HTTP {r.status_code}"
            except requests.RequestException as e:
                err = str(e)
            time.sleep(10 * (intento + 1))
        else:
            raise RuntimeError(f"No se pudo bajar GFS-Wave f{f:03d}: {err}")
        time.sleep(1)                                         # trato amable con NOMADS


def leer(archivo):
    """Campos por nombre corto: hs, hw, tw, dw, hs1..3, tp1..3, d1..3 (arreglos enmascarados lat x lon)."""
    import pygrib
    g = pygrib.open(str(archivo))
    nombre = {(5, None): "hw", (6, None): "tw", (4, None): "dw", (3, None): "hs"}
    out = {}
    for m in g:
        c = (m.parameterNumber, None)
        if m.parameterNumber in (8, 9, 7):                    # swell en secuencia 1..3
            k = {8: "hs", 9: "tp", 7: "d"}[m.parameterNumber] + str(int(m.level))
        elif c in nombre:
            k = nombre[c]
        else:
            continue
        out[k] = np.ma.masked_invalid(m.values)
        if "lat" not in out:
            la, lo = m.latlons()
            out["lat"], out["lon"] = la[:, 0], lo[0] - 360.0
    return out


# ------------------------------------------------------------------ espectro
def jonswap(fp, gamma):
    f = FREQ
    sig = np.where(f <= fp, 0.07, 0.09)
    r = np.exp(-((f - fp) ** 2) / (2 * sig ** 2 * fp ** 2))
    return f ** -5.0 * np.exp(-1.25 * (fp / f) ** 4) * gamma ** r


def dispersion(fp, dm, smax):
    """Mitsuyasu: cos^(2s)((θ-θm)/2), s dependiente de la frecuencia; normalizada por frecuencia (Σ D Δθ = 1)."""
    s = np.where(FREQ <= fp, smax * (FREQ / fp) ** 5, smax * (FREQ / fp) ** -2.5)
    dif = np.radians((DIRS[None, :] - dm + 180.0) % 360.0 - 180.0)
    D = np.abs(np.cos(dif / 2.0)) ** (2.0 * s[:, None])
    return D / (D.sum(axis=1, keepdims=True) * DTH)


def particion(hs, tp, dm, gamma, smax):
    """Espectro 2D E(f,θ) [m²/Hz/°] con varianza discreta exactamente hs²/16 en la malla espectral de SWAN."""
    if not (np.isfinite(hs) and np.isfinite(tp) and np.isfinite(dm)) or hs <= 0 or tp <= 0:
        return None, False
    fp = 1.0 / tp
    recortado = fp < FREQ[0]
    fp = max(fp, FREQ[0])                                     # Tp > 1/fmin: se lleva al borde de la malla
    E = jonswap(fp, gamma)[:, None] * dispersion(fp, dm, smax)
    m0 = (E * DF[:, None]).sum() * DTH
    return E * (hs ** 2 / 16.0) / m0, recortado


def espectro_punto(c, j, i):
    E = np.zeros((len(FREQ), len(DIRS)))
    partes, recortes = [], 0
    lista = [("viento", "hw", "tw", "dw")] + [("fondo", f"hs{k}", f"tp{k}", f"d{k}") for k in (1, 2, 3)]
    for tipo, kh, kt, kd in lista:
        if kh not in c:
            continue
        val = [c[x][j, i] for x in (kh, kt, kd)]
        if any(np.ma.is_masked(v) for v in val):
            continue
        Ep, rec = particion(float(val[0]), float(val[1]), float(val[2]), BOR["gamma"][tipo], BOR["smax"][tipo])
        if Ep is not None:
            E += Ep
            recortes += rec
            partes.append({"tipo": tipo, "hs": round(float(val[0]), 2), "tp": round(float(val[1]), 1),
                           "dir": round(float(val[2]))})
    return E, partes, recortes


def hs_integrado(E):
    return 4.0 * math.sqrt(max((E * DF[:, None]).sum() * DTH, 0.0))


# ------------------------------------------------------------------ borde
def puntos_borde(lat, lon):
    """Puntos GFS-Wave sobre los lados oeste, norte y sur, en el orden antihorario de SWAN (CCW).

    Los límites de la malla regional caen exactamente sobre líneas de la grilla de 0,25° de GFS-Wave, así que
    no se interpolan particiones entre puntos (no tiene sentido mezclar la partición 1 de un punto con la de otro).
    """
    tol = 1e-3 if DOM == "regional" else PASO_GFS / 2 + 1e-3   # regional: exactamente sobre la grilla

    def idx(v, arr):
        k = int(np.argmin(np.abs(arr - v)))
        if abs(arr[k] - v) > tol:
            raise ValueError(f"El borde {v} no cae sobre la grilla de GFS-Wave")
        return k
    o, e, s, n = REG["lon_min"], REG["lon_max"], REG["lat_min"], REG["lat_max"]
    en_lon = [i for i in range(len(lon)) if o - tol <= lon[i] <= e + tol]
    en_lat = [j for j in range(len(lat)) if s - tol <= lat[j] <= n + tol]
    lados = {
        "W": lambda: [(j, idx(o, lon)) for j in sorted(en_lat, key=lambda j: -lat[j])],   # N → S
        "S": lambda: [(idx(s, lat), i) for i in en_lon],                                  # O → E
        "E": lambda: [(j, idx(e, lon)) for j in sorted(en_lat, key=lambda j: lat[j])],    # S → N
        "N": lambda: [(idx(n, lat), i) for i in en_lon][::-1],                            # E → O
    }
    # Solo los lados con mar en la malla de SWAN (costa central: W, S y N; el lado E es tierra)
    return {k: f() for k, f in lados.items() if origen_lado(k) is not None}


def origen_lado(lado):
    """Distancia (grados) entre la esquina donde parte el lado y su primer punto de mar en la malla de SWAN.

    SWAN (swanpre2.ftn, BOUNDSPEC SIDE ... VARIABLE) arma la lista del lado solo con los puntos de mar
    activos y mide [len] desde el primero de ellos, no desde la esquina. Si la esquina es tierra (lado
    norte: la costa de Los Vilos), hay que restar este desfase. Se usa la batimetría de la malla regional
    (tierra = valor de excepción o profundidad nula).
    """
    prof = np.loadtxt(RAIZ / "batimetria" / f"{DOM}.bot")      # fila 0 = sur
    mar = prof > 0
    malla = json.loads((RAIZ / "mallas" / f"{DOM}.json").read_text())   # paso efectivo de mallas.py
    paso = {"W": malla["dlat"], "E": malla["dlat"], "S": malla["dlon"], "N": malla["dlon"]}[lado]
    fila = {"W": mar[::-1, 0], "E": mar[:, -1], "S": mar[0, :], "N": mar[-1, ::-1]}[lado]   # en orden antihorario
    k = int(np.argmax(fila))
    if not fila[k]:
        return None                                                # lado sin mar: no lleva borde
    return round(k * paso, 6)


def escribir_sp2(ruta, lon, lat, tiempos, espectros):
    with open(ruta, "w") as f:
        f.write("SWAN   1\n$ Borde espectral desde particiones GFS-Wave (scripts/swan/borde_gfswave.py)\n")
        f.write("TIME\n     1\nLONLAT\n     1\n")
        f.write(f"   {lon:.4f}  {lat:.4f}\n")
        f.write(f"AFREQ\n  {len(FREQ)}\n" + "".join(f"  {x:.5f}\n" for x in FREQ))
        f.write(f"NDIR\n  {len(DIRS)}\n" + "".join(f"  {x:.1f}\n" for x in DIRS))
        f.write("QUANT\n     1\nVaDens\nm2/Hz/degr\n   -0.9900E+02\n")
        for t, E in zip(tiempos, espectros):
            f.write(t.strftime("%Y%m%d.%H%M%S") + "\n")
            mx = E.max()
            if mx <= 0:
                f.write("ZERO\n")
                continue
            fac = mx / 9999.0
            f.write(f"FACTOR\n   {fac:.6E}\n")
            for fila in np.rint(E / fac).astype(int):
                f.write(" ".join(f"{v:5d}" for v in fila) + "\n")


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    horas = int(sys.argv[sys.argv.index("--horas") + 1]) if "--horas" in sys.argv else 240
    if "--horas" in sys.argv:
        args.remove(str(horas))
    if "--dominio" in sys.argv:
        args.remove(DOM)
    ciclo = (datetime.strptime(args[0], "%Y%m%d%H").replace(tzinfo=timezone.utc) if args
             else datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0))
    plazos = list(range(0, horas + 1, BOR["paso_h"]))
    carpeta = RAIZ / "borde" / ciclo.strftime("%Y%m%d%H")
    if DOM != "regional":
        carpeta = carpeta / DOM
    carpeta.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    descargar(ciclo, plazos, carpeta)
    t_desc = time.time() - t0

    campos = [leer(carpeta / f"gfswave_f{f:03d}.grib2") for f in plazos]
    lat, lon = campos[0]["lat"], campos[0]["lon"]
    tiempos = [ciclo + timedelta(hours=f) for f in plazos]
    lados = puntos_borde(lat, lon)

    verif, lineas, recortes = [], [], 0
    for lado, pts in lados.items():
        # Distancia a lo largo del lado (grados), desde el primer punto del lado en sentido antihorario.
        inicio = {"W": (REG["lon_min"], REG["lat_max"]), "S": (REG["lon_min"], REG["lat_min"]),
                  "E": (REG["lon_max"], REG["lat_min"]), "N": (REG["lon_max"], REG["lat_max"])}[lado]
        largo = (REG["lat_max"] - REG["lat_min"]) if lado in "WE" else (REG["lon_max"] - REG["lon_min"])
        desfase = origen_lado(lado)          # SWAN cuenta [len] desde el primer punto de mar del lado
        tramos = []
        for n, (j, i) in enumerate(pts):
            if any(np.ma.is_masked(c["hs"][j, i]) for c in campos):
                continue                                          # tierra en GFS-Wave
            esp = []
            for c, t in zip(campos, tiempos):
                E, partes, rec = espectro_punto(c, j, i)
                recortes += rec
                esp.append(E)
                hs_g = float(c["hs"][j, i])
                hs_p = math.sqrt(sum(p["hs"] ** 2 for p in partes)) if partes else 0.0
                verif.append({"lado": lado, "lon": round(float(lon[i]), 2), "lat": round(float(lat[j]), 2),
                              "t": t.strftime("%Y-%m-%dT%HZ"), "htsgw": round(hs_g, 3),
                              "hs_reconstruido": round(hs_integrado(E), 3), "hs_rss_particiones": round(hs_p, 3),
                              "particiones": partes})
            nombre = f"{lado}_{n:02d}.sp2"
            escribir_sp2(carpeta / nombre, float(lon[i]), float(lat[j]), tiempos, esp)
            if lado == "W":
                a_lo_largo = inicio[1] - float(lat[j])
            elif lado == "S":
                a_lo_largo = float(lon[i]) - inicio[0]
            elif lado == "E":
                a_lo_largo = float(lat[j]) - inicio[1]
            else:
                a_lo_largo = inicio[0] - float(lon[i])
            dist = min(max(a_lo_largo, 0.0), largo) - desfase
            tramos.append((max(dist, 0.0), carpeta / nombre))
        if tramos:
            # SWAN no acepta líneas largas: un tramo por línea, con continuación «&».
            cuerpo = " &\n".join(f"   {d:.4f} '{p}' 1" for d, p in tramos)
            lineas.append(f"BOUNDSPEC SIDE {lado} CCW VARIABLE FILE &\n{cuerpo}")
    (carpeta / "boundspec.swn").write_text(
        "$ Borde espectral GFS-Wave " + ciclo.strftime("%Y%m%d%H") + " (borde_gfswave.py)\n" + "\n".join(lineas) + "\n")

    h_g = np.array([v["htsgw"] for v in verif])
    h_r = np.array([v["hs_reconstruido"] for v in verif])
    h_p = np.array([v["hs_rss_particiones"] for v in verif])
    d = h_r - h_g
    resumen = {
        "ciclo": ciclo.strftime("%Y%m%d%H"), "plazos": plazos, "puntos": {k: len(v) for k, v in lados.items()},
        "casos": int(len(verif)),
        "hs_reconstruido_menos_htsgw": {"sesgo_m": round(float(d.mean()), 4), "rmse_m": round(float(np.sqrt((d ** 2).mean())), 4),
                                         "max_abs_m": round(float(np.abs(d).max()), 4),
                                         "max_rel_pct": round(float((np.abs(d) / np.maximum(h_g, 0.01)).max() * 100), 2),
                                         "p95_rel_pct": round(float(np.percentile(np.abs(d) / np.maximum(h_g, 0.01), 95) * 100), 2)},
        "hs_reconstruido_menos_rss_particiones_max_abs_m": round(float(np.abs(h_r - h_p).max()), 4),
        "periodos_recortados_a_fmin": int(recortes),
        "parametros": {"gamma": BOR["gamma"], "smax": BOR["smax"]},
        "descarga_s": round(t_desc, 1), "total_s": round(time.time() - t0, 1),
    }
    (carpeta / "verificacion.json").write_text(json.dumps({"resumen": resumen, "casos": verif}, ensure_ascii=False, indent=1))
    print(json.dumps(resumen, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
