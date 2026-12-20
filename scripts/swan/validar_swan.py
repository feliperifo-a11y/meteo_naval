#!/usr/bin/env python3
"""Etapa 7 del piloto SWAN: validación.

  validar_swan.py <ciclo> [<ciclo> ...]   -> ~/wrf/swan/validacion/<fecha de hoy>/

A. Contra mediciones: Hs de altímetros (NOAA CoastWatch / LSA, procesado RADS, archivos diarios por misión en
   ~/wrf/swan/validacion/altimetria/<mision>_<AAAAMMDD>.nc). Cada medición dentro de la malla regional y a más de
   DIST_COSTA_KM de tierra se compara con SWAN (malla más fina que la contiene; bilineal en el espacio, lineal en
   el tiempo, salida horaria) y con GFS-Wave sin anidar (borde/<ciclo>/gfswave_fFFF.grib2, 3-horario) del mismo
   ciclo. Las mediciones de 1 Hz se promedian por pasada en tramos de SUPEROBS_KM (superobservaciones) para
   bajar el ruido instrumental y no contar como independientes puntos separados por 7 km.
B. Contra GFS-Wave sin anidar en puntos fijos (mar afuera, boyas, bahías de WRF + IA), por plazo.

Métricas: sesgo (modelo − referencia), RMSE, correlación de Pearson, índice de dispersión (RMSE / media ref).
Las primeras HORAS_SPINUP horas de un ciclo arrancado en frío se excluyen y se informan aparte.
"""
import datetime as dt
import json
import math
import sys
from pathlib import Path

import numpy as np
from netCDF4 import Dataset

sys.path.insert(0, str(Path(__file__).resolve().parent))
import borde_gfswave as B  # noqa: E402  (lector de GRIB de GFS-Wave)

SWAN = Path.home() / "wrf" / "swan"
ALT = SWAN / "validacion" / "altimetria"
DIST_COSTA_KM = 10.0     # SUPUESTO: margen habitual para evitar contaminación por tierra en el altímetro
SUPEROBS_KM = 25.0       # SUPUESTO: ~0,25°, la escala de GFS-Wave
HORAS_SPINUP = 24        # arranque en frío: a +14,5 h el ciclo 18 (frío) aún subestimaba 0,3–0,5 m en el norte (etapa 7)
EPOCA_ALT = dt.datetime(1985, 1, 1, tzinfo=dt.timezone.utc)
MISIONES = {"j3": "Jason-3", "3a": "Sentinel-3A", "3b": "Sentinel-3B", "6a": "Sentinel-6A", "6b": "Sentinel-6B",
            "c2": "CryoSat-2", "sa": "SARAL", "sw": "SWOT"}
PUNTOS_FIJOS = [("Mar afuera 74W 33S", -33.0, -74.0, "mar afuera"), ("Mar afuera 73W 34S", -34.0, -73.0, "mar afuera"),
                ("Mar afuera 73W 32S", -32.0, -73.0, "mar afuera"),
                ("Boya Concón", -32.86374, -71.65882, "costa"), ("Boya San Antonio", -33.58946, -71.80803, "costa"),
                ("Valparaíso (WRF + IA)", -33.020, -71.630, "bahía"), ("Quintero (WRF + IA)", -32.770, -71.535, "bahía")]


def metricas(m, r):
    m, r = np.asarray(m, float), np.asarray(r, float)
    ok = np.isfinite(m) & np.isfinite(r)
    m, r = m[ok], r[ok]
    if len(m) < 3:
        return {"n": int(len(m))}
    d = m - r
    return {"n": int(len(m)), "sesgo": round(float(d.mean()), 3), "rmse": round(float(np.sqrt((d ** 2).mean())), 3),
            "r": round(float(np.corrcoef(m, r)[0, 1]), 3), "si": round(float(np.sqrt((d ** 2).mean()) / r.mean()), 3),
            "media_ref": round(float(r.mean()), 3)}


# ---------------------------------------------------------------- modelos
class Swan:
    def __init__(self, ciclo):
        self.ciclo = ciclo
        self.dom = {}
        for nombre in ("valparaiso", "regional"):                # primero la más fina
            with Dataset(SWAN / "corridas" / ciclo / nombre / f"{nombre}.nc") as d:
                hs = np.ma.filled(d["hs"][:].astype(float), np.nan)
                hs[hs < 0] = np.nan
                t = np.array([float(x) for x in d["time"][:]])
                self.dom[nombre] = (t, d["longitude"][:].astype(float), d["latitude"][:].astype(float), hs)
        log = (SWAN / "logs" / f"swan_{ciclo}.log").read_text()
        self.frio = "arranque en frío" in log.split("3/5 SWAN regional")[-1].split("4/5")[0]

    def hs(self, lat, lon, ts):
        for nombre, (t, lo, la, hs) in self.dom.items():
            if not (lo[0] <= lon <= lo[-1] and la[0] <= lat <= la[-1]) or not (t[0] <= ts <= t[-1]):
                continue
            v = interp_tl(t, lo, la, hs, lat, lon, ts)
            if np.isfinite(v):
                return v, nombre
        return np.nan, None

    def costa_km(self, lat, lon):
        """Distancia (km) al nodo de tierra más cercano de la malla regional."""
        t, lo, la, hs = self.dom["regional"]
        tierra = ~np.isfinite(hs[0])
        LO, LA = np.meshgrid(lo, la)
        d = np.hypot((LO - lon) * 111.32 * math.cos(math.radians(lat)), (LA - lat) * 111.32)
        return float(d[tierra].min()) if tierra.any() else np.inf


class GfsWave:
    def __init__(self, ciclo):
        c0 = dt.datetime.strptime(ciclo, "%Y%m%d%H").replace(tzinfo=dt.timezone.utc)
        archivos = sorted((SWAN / "borde" / ciclo).glob("gfswave_f*.grib2"))
        t, campos = [], []
        for a in archivos:
            g = B.leer(a)
            fh = int(a.stem.split("_f")[1])
            t.append((c0 + dt.timedelta(hours=fh)).timestamp())
            la, lo, hs = g["lat"], g["lon"], np.ma.filled(g["hs"].astype(float), np.nan)
            if la[0] > la[-1]:
                la, hs = la[::-1], hs[::-1]
            campos.append(hs)
        self.t, self.lo, self.la, self.hs = np.array(t), lo, la, np.array(campos)

    def valor(self, lat, lon, ts):
        if not (self.t[0] <= ts <= self.t[-1]):
            return np.nan
        return interp_tl(self.t, self.lo, self.la, self.hs, lat, lon, ts)


def interp_tl(t, lo, la, campo, lat, lon, ts):
    """Bilineal en el espacio (solo con los nodos de mar disponibles) y lineal en el tiempo."""
    k = int(np.clip(np.searchsorted(t, ts) - 1, 0, len(t) - 2))
    w = (ts - t[k]) / (t[k + 1] - t[k])
    i = int(np.clip(np.searchsorted(lo, lon) - 1, 0, len(lo) - 2))
    j = int(np.clip(np.searchsorted(la, lat) - 1, 0, len(la) - 2))
    fx, fy = (lon - lo[i]) / (lo[i + 1] - lo[i]), (lat - la[j]) / (la[j + 1] - la[j])
    pes = np.array([(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy])
    out = []
    for kk in (k, k + 1):
        v = np.array([campo[kk, j, i], campo[kk, j, i + 1], campo[kk, j + 1, i], campo[kk, j + 1, i + 1]])
        ok = np.isfinite(v)
        out.append(np.nan if pes[ok].sum() < 0.5 else float((v[ok] * pes[ok]).sum() / pes[ok].sum()))
    return (1 - w) * out[0] + w * out[1]


# ---------------------------------------------------------------- altimetría
def superobs():
    """Superobservaciones dentro de la malla regional: (misión, t, lat, lon, Hs medio, n puntos)."""
    out = []
    for f in sorted(ALT.glob("*.nc")):
        mis = f.name.split("_")[0]
        with Dataset(f) as d:
            la = d["lat"][:].astype(float)
            lo = d["lon"][:].astype(float)
            lo = np.where(lo > 180, lo - 360, lo)
            h = np.ma.filled(d["swh"][:].astype(float), np.nan)
            ts = np.ma.filled(d["time"][:].astype(float), np.nan) + EPOCA_ALT.timestamp()
        m = (la >= -35) & (la <= -31) & (lo >= -75) & (lo <= -71.2) & np.isfinite(h) & (h > 0)
        if not m.any():
            continue
        la, lo, h, ts = la[m], lo[m], h[m], ts[m]
        orden = np.argsort(ts)
        la, lo, h, ts = la[orden], lo[orden], h[orden], ts[orden]
        # pasadas: saltos de más de 10 min
        cortes = np.where(np.diff(ts) > 600)[0] + 1
        for seg in np.split(np.arange(len(ts)), cortes):
            dist = np.concatenate([[0], np.cumsum(np.hypot(np.diff(lo[seg]) * 111.32 * np.cos(np.radians(la[seg][1:])),
                                                             np.diff(la[seg]) * 111.32))])
            for b in np.unique((dist // SUPEROBS_KM).astype(int)):
                s = seg[(dist // SUPEROBS_KM).astype(int) == b]
                if len(s) < 3:
                    continue
                out.append((mis, float(ts[s].mean()), float(la[s].mean()), float(lo[s].mean()),
                            float(np.median(h[s])), int(len(s))))
    return out


def main():
    ciclos = sys.argv[1:]
    if not ciclos:
        sys.exit(__doc__)
    hoy = dt.datetime.now().strftime("%Y%m%d")
    sal = SWAN / "validacion" / hoy
    sal.mkdir(parents=True, exist_ok=True)
    swans = {c: Swan(c) for c in ciclos}
    gfsw = {c: GfsWave(c) for c in ciclos}
    res = {"ciclos": ciclos, "generado": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
           "supuestos": {"dist_costa_km": DIST_COSTA_KM, "superobs_km": SUPEROBS_KM, "horas_spinup": HORAS_SPINUP}}

    # ---- A. altimetría
    filas = []
    sobs = superobs()
    for mis, ts, la, lo, hobs, n in sobs:
        for c in ciclos:
            s = swans[c]
            c0 = dt.datetime.strptime(c, "%Y%m%d%H").replace(tzinfo=dt.timezone.utc).timestamp()
            plazo = (ts - c0) / 3600
            if not (0 <= plazo <= 72):
                continue
            dcos = s.costa_km(la, lo)
            hsw, malla = s.hs(la, lo, ts)
            filas.append({"mision": MISIONES.get(mis, mis), "valido": dt.datetime.fromtimestamp(ts, dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
                          "lat": round(la, 3), "lon": round(lo, 3), "n_1hz": n, "costa_km": round(dcos, 1),
                          "ciclo": c, "plazo_h": round(plazo, 1), "spinup": bool(s.frio and plazo < HORAS_SPINUP),
                          "hs_obs": round(hobs, 3), "hs_swan": None if not np.isfinite(hsw) else round(hsw, 3), "malla": malla,
                          "hs_gfswave": round(gfsw[c].valor(la, lo, ts), 3)})
    validas = [f for f in filas if f["costa_km"] >= DIST_COSTA_KM and not f["spinup"] and f["hs_swan"] is not None]
    res["altimetria"] = {
        "superobs_en_malla": len(sobs), "comparaciones": len(filas), "validas": len(validas),
        "excluidas_costa": sum(f["costa_km"] < DIST_COSTA_KM for f in filas),
        "excluidas_spinup": sum(f["spinup"] for f in filas),
        "swan": metricas([f["hs_swan"] for f in validas], [f["hs_obs"] for f in validas]),
        "gfswave": metricas([f["hs_gfswave"] for f in validas], [f["hs_obs"] for f in validas]),
        "spinup_swan": metricas([f["hs_swan"] for f in filas if f["spinup"]], [f["hs_obs"] for f in filas if f["spinup"]]),
        "spinup_gfswave": metricas([f["hs_gfswave"] for f in filas if f["spinup"]], [f["hs_obs"] for f in filas if f["spinup"]]),
        "misiones": sorted({f["mision"] for f in validas}),
    }
    (sal / "altimetria_pares.json").write_text(json.dumps(filas, ensure_ascii=False, indent=0))

    # ---- B. SWAN vs GFS-Wave en puntos fijos
    serie = {}
    for nombre, la, lo, grupo in PUNTOS_FIJOS:
        for c in ciclos:
            s, g = swans[c], gfsw[c]
            c0 = dt.datetime.strptime(c, "%Y%m%d%H").replace(tzinfo=dt.timezone.utc).timestamp()
            for fh in range(0, 73, 3):
                if s.frio and fh < HORAS_SPINUP:
                    continue
                ts = c0 + fh * 3600
                hs, malla = s.hs(la, lo, ts)
                serie.setdefault(nombre, []).append({"ciclo": c, "fh": fh, "swan": hs, "gfswave": g.valor(la, lo, ts),
                                                     "grupo": grupo, "malla": malla})
    res["swan_vs_gfswave"] = {}
    for grupo in ("mar afuera", "costa", "bahía"):
        v = [x for n in serie.values() for x in n if x["grupo"] == grupo]
        res["swan_vs_gfswave"][grupo] = metricas([x["swan"] for x in v], [x["gfswave"] for x in v])
    res["swan_vs_gfswave_por_punto"] = {n: metricas([x["swan"] for x in v], [x["gfswave"] for x in v]) for n, v in serie.items()}
    (sal / "resultados.json").write_text(json.dumps(res, ensure_ascii=False, indent=1))
    (sal / "series_puntos.json").write_text(json.dumps(serie, ensure_ascii=False, default=float))
    graficos(sal, validas, filas, serie, ciclos)
    print(json.dumps({k: res[k] for k in ("altimetria", "swan_vs_gfswave")}, ensure_ascii=False, indent=1))
    print("->", sal)


def graficos(sal, validas, filas, serie, ciclos):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    # 1. dispersión altímetro
    fig, ax = plt.subplots(figsize=(5.2, 5))
    o = np.array([f["hs_obs"] for f in validas])
    for clave, color, etq in (("hs_swan", "#1f77b4", "SWAN"), ("hs_gfswave", "#d62728", "GFS-Wave")):
        m = np.array([f[clave] for f in validas], float)
        mt = metricas(m, o)
        ax.scatter(o, m, s=18, c=color, alpha=.7,
                   label=f"{etq}: sesgo {mt.get('sesgo', float('nan')):+.2f} m, RMSE {mt.get('rmse', float('nan')):.2f}, r {mt.get('r', float('nan')):.2f}")
    lim = [0, max(3, float(np.nanmax(o)) + .5) if len(o) else 3]
    ax.plot(lim, lim, "k--", lw=.8)
    ax.set_xlim(lim); ax.set_ylim(lim); ax.set_xlabel("Hs altímetro (m)"); ax.set_ylabel("Hs modelo (m)")
    ax.set_title(f"Hs vs altímetros · {len(validas)} pares (> {DIST_COSTA_KM:.0f} km de costa)", fontsize=10)
    ax.legend(fontsize=7.5, loc="upper left"); ax.grid(alpha=.3)
    fig.tight_layout(); fig.savefig(sal / "altimetria_dispersion.png", dpi=110); plt.close(fig)
    # 2. series en puntos
    nombres = ["Mar afuera 73W 32S", "Boya Concón", "Valparaíso (WRF + IA)", "Boya San Antonio"]
    fig, axs = plt.subplots(len(nombres), 1, figsize=(9, 2.3 * len(nombres)), sharex=True)
    ciclos = ciclos[-3:]                                   # las series muestran los 3 ciclos más recientes
    colores = dict(zip(ciclos, ["#1f77b4", "#2ca02c", "#9467bd"]))
    for ax, n in zip(axs, nombres):
        for c in ciclos:
            v = [x for x in serie.get(n, []) if x["ciclo"] == c]
            c0 = dt.datetime.strptime(c, "%Y%m%d%H")
            t = [c0 + dt.timedelta(hours=x["fh"]) for x in v]
            ax.plot(t, [x["swan"] for x in v], "-", c=colores[c], lw=1.4, label=f"SWAN {c[6:8]}/{c[4:6]}")
            ax.plot(t, [x["gfswave"] for x in v], ":", c=colores[c], lw=1.2, label=f"GFS-Wave {c[6:8]}/{c[4:6]}")
        for f in validas:
            pass
        ax.set_ylabel("Hs (m)"); ax.set_title(n, fontsize=9, loc="left"); ax.grid(alpha=.3)
        for lim, etq in ((0.5, "marejadilla"), (1.25, "marejada"), (2.5, "gruesa")):
            ax.axhline(lim, c="grey", lw=.5, ls="--")
    axs[0].legend(fontsize=7, ncol=3)
    fig.tight_layout(); fig.savefig(sal / "series_puntos.png", dpi=100); plt.close(fig)


if __name__ == "__main__":
    main()
