#!/usr/bin/env python3
"""Etapa 4 del piloto SWAN: viento a 10 m para SWAN.

  0-48 h : WRF d02 (3 km) del ciclo, U10/V10 rotados a coordenadas terrestres
           con SINALPHA/COSALPHA y luego interpolados en forma bilineal, en el
           plano Lambert de WRF, a la malla de viento de SWAN.
  49-240 h: GFS 0,25 grados (UGRD/VGRD 10 m) del mismo ciclo, horario hasta 120 h y cada 3 h después
           (las horas intermedias se interpolan linealmente en el tiempo), bajado de
           NOMADS con filter_gfs_0p25.pl. Estas horas quedan marcadas "sin WRF"
           en viento/<ciclo>/meta.json (decisión aprobada por Felipe).

Malla de viento: la misma extensión y paso que la malla regional de SWAN
(mallas/regional.json, escrito por mallas.py). La corrida anidada de Valparaíso reutiliza estos
archivos: SWAN interpola el viento a su malla.

Salidas en ~/wrf/swan/viento/<ciclo>/:
  viento.dat     las --horas + 1 horas seguidas (241 por omisión); en cada hora U y luego V (m/s), una fila
                 por latitud, de sur a norte (IDLA=3). Un solo archivo porque SWAN
                 corta a ~36 caracteres los nombres listados en un archivo SERIES.
  inpgrid.swn    líneas INPGRID / READINP para el archivo de comandos de SWAN
  meta.json      fuente por hora y verificación

Otras bahías (--dominio talcahuano): viento del dominio WRF que indica dominios.json ("viento": {"wrf": "d04"}),
buscado también en <corrida>/finos/ (paso3 mueve ahí los wrfout_d03+); si el ciclo no tiene ese dominio se usa
el d02 y queda dicho en meta.json. Malla de viento con la extensión de la malla SWAN y el paso de "viento"
(≈ 1 km para Talcahuano: el WRF no tiene más detalle y el archivo pesa 4 veces menos). Salidas en
viento/<ciclo>/<dominio>/ y GFS en viento/gfs/<ciclo>/<dominio>/.

Uso: viento_swan.py [AAAAMMDDHH] [--horas 240] [--dominio regional]
"""
import argparse
import datetime as dt
import json
import sys
import time
from pathlib import Path

import numpy as np
import pygrib
import requests
from netCDF4 import Dataset
from pyproj import Proj
from scipy.interpolate import RegularGridInterpolator

AQUI = Path(__file__).resolve().parent
SWAN = Path.home() / "wrf" / "swan"
CORRIDAS = Path.home() / "wrf" / "corridas"
HORAS_WRF = 48  # largo del pronóstico WRF diario (pronostico_diario.sh, HORAS=48)
GFS_HORARIO = 120  # GFS 0,25 sale cada 1 h hasta f120 y cada 3 h después (NOMADS)
FILTRO_GFS = "https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl"


def malla_viento(dominio="regional"):
    """Nodos de la malla SWAN tal como los generó mallas.py (paso efectivo, límites exactos), o una malla más
    gruesa con la misma extensión si dominios.json da un paso de viento propio."""
    dom = json.loads((SWAN / "mallas" / f"{dominio}.json").read_text())
    nx, ny = dom["nodos"]
    pv = json.loads((AQUI / "dominios.json").read_text(encoding="utf-8")).get(dominio, {}).get("viento")
    if pv and "dlon" in pv:
        nx = int(round((dom["lon_max"] - dom["lon_min"]) / pv["dlon"])) + 1
        ny = int(round((dom["lat_max"] - dom["lat_min"]) / pv["dlat"])) + 1
        dom = dict(dom, dlon=(dom["lon_max"] - dom["lon_min"]) / (nx - 1), dlat=(dom["lat_max"] - dom["lat_min"]) / (ny - 1))
    lon = np.linspace(dom["lon_min"], dom["lon_max"], nx)
    lat = np.linspace(dom["lat_min"], dom["lat_max"], ny)
    return lon, lat, dom


# ---------------------------------------------------------------- WRF
class InterpWRF:
    """Interpolación bilineal en el plano de la proyección Lambert de WRF.

    WRF usa una Tierra esférica de radio 6 370 km. Se proyectan XLAT/XLONG con
    esos parámetros; la grilla resulta regular en (x, y) y se interpola ahí.
    """

    def __init__(self, nc, lon_d, lat_d):
        p = Proj(proj="lcc", lat_1=nc.TRUELAT1, lat_2=nc.TRUELAT2,
                 lat_0=nc.MOAD_CEN_LAT, lon_0=nc.STAND_LON, a=6370000.0, b=6370000.0)
        x, y = p(nc["XLONG"][0].astype(float), nc["XLAT"][0].astype(float))
        self.xs = x[0, :]
        self.ys = y[:, 0]
        # control: la grilla debe ser regular en el plano proyectado
        self.err_x = float(np.abs(x - self.xs[None, :]).max())
        self.err_y = float(np.abs(y - self.ys[:, None]).max())
        if self.err_x > 50 or self.err_y > 50:
            sys.exit(f"Proyección WRF no reproduce la grilla (error {self.err_x:.0f}/{self.err_y:.0f} m)")
        LO, LA = np.meshgrid(lon_d, lat_d)
        self.xd, self.yd = p(LO, LA)
        # Tolerancia de 1/4 de celda WRF: la malla de Talcahuano es el rectángulo lat/lon inscrito en el d04 y por
        # la curvatura Lambert y el float32 de XLAT/XLONG queda hasta ~4 m afuera; eso se lleva al borde.
        tol = 0.25 * abs(self.xs[1] - self.xs[0])
        if (self.xd.min() < self.xs[0] - tol or self.xd.max() > self.xs[-1] + tol
                or self.yd.min() < self.ys[0] - tol or self.yd.max() > self.ys[-1] + tol):
            sys.exit("La malla de viento sale del dominio WRF")
        self.xd = np.clip(self.xd, self.xs[0], self.xs[-1])
        self.yd = np.clip(self.yd, self.ys[0], self.ys[-1])

    def __call__(self, campo):
        f = RegularGridInterpolator((self.ys, self.xs), campo, method="linear")
        return f(np.stack([self.yd.ravel(), self.xd.ravel()], axis=1)).reshape(self.xd.shape)


def leer_wrf(archivo):
    with Dataset(archivo) as nc:
        u = nc["U10"][0].astype(float)
        v = nc["V10"][0].astype(float)
        s = nc["SINALPHA"][0].astype(float)
        c = nc["COSALPHA"][0].astype(float)
    # rotación de ejes de la malla a ejes terrestres (convención WRF)
    return u * c - v * s, v * c + u * s


# ---------------------------------------------------------------- GFS
def descargar_gfs(ciclo, fh, dom, destino):
    destino.parent.mkdir(parents=True, exist_ok=True)
    if destino.exists() and destino.stat().st_size > 0:
        return
    params = {
        "dir": f"/gfs.{ciclo:%Y%m%d}/{ciclo:%H}/atmos",
        "file": f"gfs.t{ciclo:%H}z.pgrb2.0p25.f{fh:03d}",
        "var_UGRD": "on", "var_VGRD": "on", "lev_10_m_above_ground": "on",
        "subregion": "",
        "leftlon": dom["lon_min"] - 0.5 + 360, "rightlon": dom["lon_max"] + 0.5 + 360,
        "bottomlat": dom["lat_min"] - 0.5, "toplat": dom["lat_max"] + 0.5,
    }
    for intento in range(5):
        try:
            r = requests.get(FILTRO_GFS, params=params, timeout=120)
            if r.status_code == 200 and r.content[:4] == b"GRIB":
                destino.write_bytes(r.content)
                time.sleep(1)  # pausa entre pedidos a NOMADS
                return
            msg = f"HTTP {r.status_code}"
        except requests.RequestException as e:
            msg = str(e)
        print(f"  GFS f{fh:03d}: intento {intento + 1} falló ({msg})", flush=True)
        time.sleep(20 * (intento + 1))
    sys.exit(f"No se pudo bajar GFS f{fh:03d}")


def leer_gfs(archivo, lon_d, lat_d):
    with pygrib.open(str(archivo)) as g:
        u = g.select(shortName="10u")[0]
        v = g.select(shortName="10v")[0]
        lat, lon = u.latlons()
        ua, va = u.values.astype(float), v.values.astype(float)
    la, lo = lat[:, 0], lon[0, :] - 360.0
    if la[0] > la[-1]:  # GRIB de GFS va de norte a sur
        la, ua, va = la[::-1], ua[::-1], va[::-1]
    LO, LA = np.meshgrid(lon_d, lat_d)
    pts = np.stack([LA.ravel(), LO.ravel()], axis=1)
    out = []
    for c in (ua, va):
        out.append(RegularGridInterpolator((la, lo), c)(pts).reshape(LO.shape))
    return out


# ---------------------------------------------------------------- salida
def escribir(f, u, v):
    np.savetxt(f, u, fmt="%.2f")
    np.savetxt(f, v, fmt="%.2f")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("ciclo", nargs="?", help="AAAAMMDDHH (por defecto, el último WRF en ~/wrf/corridas)")
    ap.add_argument("--horas", type=int, default=240)
    ap.add_argument("--dominio", default="regional")
    a = ap.parse_args()
    conf_v = json.loads((AQUI / "dominios.json").read_text(encoding="utf-8")).get(a.dominio, {}).get("viento", {})
    dwrf = conf_v.get("wrf", "d02")

    if a.ciclo is None:
        hechos = sorted(p.name for p in CORRIDAS.iterdir() if p.name.isdigit()
                        and (p / f"wrfout_d02_{dt.datetime.strptime(p.name, '%Y%m%d%H'):%Y-%m-%d_%H}:00:00").exists())
        a.ciclo = hechos[-1]
    ciclo = dt.datetime.strptime(a.ciclo, "%Y%m%d%H")
    run = CORRIDAS / a.ciclo
    sal = SWAN / "viento" / a.ciclo
    sub_gfs = ""
    if a.dominio != "regional":
        sal, sub_gfs = sal / a.dominio, a.dominio
    sal.mkdir(parents=True, exist_ok=True)
    lon, lat, dom = malla_viento(a.dominio)

    def ruta_wrf(d, t):
        for base in (run, run / "finos"):
            f = base / f"wrfout_{d}_{t:%Y-%m-%d_%H}:00:00"
            if f.exists():
                return f
        return run / f"wrfout_{d}_{t:%Y-%m-%d_%H}:00:00"
    if dwrf != "d02" and not ruta_wrf(dwrf, ciclo).exists():
        print(f"  El ciclo no tiene WRF {dwrf}: se usa el d02 (3 km)", flush=True)
        dwrf = "d02"
    t0 = time.time()
    print(f"Viento SWAN ciclo {a.ciclo}: malla {len(lon)}x{len(lat)}, {a.horas + 1} horas", flush=True)

    interp = None
    meta = {"ciclo": a.ciclo, "malla": {"lon_min": float(lon[0]), "lat_min": float(lat[0]),
            "dlon": dom["dlon"], "dlat": dom["dlat"], "nlon": len(lon), "nlat": len(lat)},
            "horas": [], "verificacion": {}, "wrf": dwrf}
    fdat = open(sal / "viento.dat", "w")
    memo = {}

    def gfs_hora(fh):
        if fh not in memo:
            g = SWAN / "viento" / "gfs" / a.ciclo / sub_gfs / f"gfs_f{fh:03d}.grib2"
            descargar_gfs(ciclo, fh, dom, g)
            memo.clear() if len(memo) > 4 else None
            memo[fh] = leer_gfs(g, lon, lat)
        return memo[fh]
    u48_wrf = v48_wrf = None
    for fh in range(a.horas + 1):
        t = ciclo + dt.timedelta(hours=fh)
        wrfout = ruta_wrf(dwrf, t)
        if fh <= HORAS_WRF and wrfout.exists():
            if interp is None:
                with Dataset(wrfout) as nc:
                    interp = InterpWRF(nc, lon, lat)
                meta["verificacion"]["proyeccion_err_m"] = [round(interp.err_x, 2), round(interp.err_y, 2)]
            ue, ve = leer_wrf(wrfout)
            u, v = interp(ue), interp(ve)
            fuente = f"WRF {dwrf}"
            if fh == HORAS_WRF:
                u48_wrf, v48_wrf = u, v
        elif fh <= HORAS_WRF:
            sys.exit(f"Falta {wrfout.name}: el WRF del ciclo no está completo")
        else:
            if fh <= GFS_HORARIO or fh % 3 == 0:
                u, v = gfs_hora(fh)
            else:                                   # GFS cada 3 h después de +120: interpolación lineal
                h0 = fh - fh % 3
                w = (fh - h0) / 3
                (u0, v0), (u1, v1) = gfs_hora(h0), gfs_hora(h0 + 3)
                u, v = (1 - w) * u0 + w * u1, (1 - w) * v0 + w * v1
            fuente = "GFS 0,25° (sin WRF)"
        escribir(fdat, u, v)
        vel = np.hypot(u, v)
        meta["horas"].append({"fh": fh, "fecha": f"{t:%Y-%m-%dT%H}Z", "fuente": fuente,
                              "vel_media": round(float(vel.mean()), 2), "vel_max": round(float(vel.max()), 2)})
        if fh % 12 == 0:
            print(f"  f{fh:03d} {fuente:20s} vel media {vel.mean():5.2f} máx {vel.max():5.2f} m/s", flush=True)

    # empalme: WRF vs GFS en la hora 48
    if u48_wrf is not None and a.horas > HORAS_WRF:
        g48 = SWAN / "viento" / "gfs" / a.ciclo / sub_gfs / f"gfs_f{HORAS_WRF:03d}.grib2"
        descargar_gfs(ciclo, HORAS_WRF, dom, g48)
        ug, vg = leer_gfs(g48, lon, lat)
        dvel = np.hypot(ug, vg) - np.hypot(u48_wrf, v48_wrf)
        dvec = np.hypot(ug - u48_wrf, vg - v48_wrf)
        meta["verificacion"]["empalme_h48_gfs_menos_wrf"] = {
            "sesgo_vel": round(float(dvel.mean()), 2), "rmse_vel": round(float(np.sqrt((dvel ** 2).mean())), 2),
            "dif_vectorial_media": round(float(dvec.mean()), 2), "dif_vectorial_p95": round(float(np.percentile(dvec, 95)), 2)}

    fdat.close()
    tfin = ciclo + dt.timedelta(hours=a.horas)
    (sal / "inpgrid.swn").write_text(
        f"$ Viento WRF {dwrf} 0-{HORAS_WRF} h + GFS 0,25 {HORAS_WRF + 1}-{a.horas} h - scripts/swan/viento_swan.py\n"
        f"INPGRID WIND REGULAR {lon[0]} {lat[0]} 0. {len(lon) - 1} {len(lat) - 1} {dom['dlon']:.9f} {dom['dlat']:.9f} &\n"
        f"  NONSTATIONARY {ciclo:%Y%m%d.%H%M%S} 1 HR {tfin:%Y%m%d.%H%M%S}\n"
        f"READINP WIND 1. '{sal / 'viento.dat'}' 3 0 0 0 FREE\n")
    meta["segundos"] = round(time.time() - t0, 1)
    (sal / "meta.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False))
    print(f"Listo en {meta['segundos']} s -> {sal}")
    print(json.dumps(meta["verificacion"], ensure_ascii=False))


if __name__ == "__main__":
    main()
