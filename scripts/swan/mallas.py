#!/usr/bin/env python3
"""Mallas y batimetría del piloto SWAN (costa central y bahía de Valparaíso).

Lee scripts/swan/dominios.json y, para cada dominio, deja en $SWAN_RAIZ (por omisión ~/wrf/swan):

    batimetria/<dominio>.bot     profundidad en m (positiva hacia abajo) en los nodos de la malla,
                                 de sur a norte y de oeste a este (IDLA=3 de SWAN); tierra = -999
    mallas/<dominio>.json        geometría, número de nodos de mar, fuente de la batimetría
    mallas/<dominio>_cgrid.swn   líneas CGRID / INPGRID / READINP listas para incluir en el INPUT de SWAN
    mallas/<dominio>.png         mapa de control

Fuentes de batimetría (campo "batimetria" de cada dominio):
    gebco  GEBCO_2026, 15", por OPeNDAP de CEDA/BODC. El recorte se baja una sola vez y queda en disco.
    shoa   cartas SHOA (pendiente de entrega). leer_shoa() espera XYZ lon lat profundidad; donde hay datos SHOA
           reemplazan a GEBCO y fuera de ellos se usa GEBCO. Formato y datum son SUPUESTOS hasta ver los archivos.

Agregación a la malla:
    media     promedio de las celdas GEBCO que caen en cada celda de la malla (malla más gruesa que GEBCO)
    bilineal  interpolación bilineal (malla igual o más fina que la fuente)

Uso:  ~/wrf/swan/venv/bin/python scripts/swan/mallas.py [dominio[:paso] ...]
      (sin argumentos: regional y valparaiso con el paso de dominios.json)
"""
import json
import os
import sys
from pathlib import Path

import numpy as np

AQUI = Path(__file__).resolve().parent
RAIZ = Path(os.environ.get("SWAN_RAIZ", Path.home() / "wrf" / "swan"))
CONF = json.loads((AQUI / "dominios.json").read_text(encoding="utf-8"))
TIERRA = -999.0


def nodos(d):
    """Nodos de la malla regular (SWAN: mxc x myc mallas => mxc+1 x myc+1 nodos).

    El número de mallas sale de redondear (extensión / paso nominal) y el paso se ajusta para que la malla
    termine exactamente en lon_max / lat_max. Así CGRID (que SWAN define por su largo) y las grillas de fondo
    y viento (que se definen por su paso) tienen los mismos nodos. Modifica d["dlon"] y d["dlat"] (paso efectivo).
    """
    mx = int(round((d["lon_max"] - d["lon_min"]) / d["dlon"]))
    my = int(round((d["lat_max"] - d["lat_min"]) / d["dlat"]))
    d["dlon_nominal"], d["dlat_nominal"] = d["dlon"], d["dlat"]
    d["dlon"] = (d["lon_max"] - d["lon_min"]) / mx
    d["dlat"] = (d["lat_max"] - d["lat_min"]) / my
    lon = np.linspace(d["lon_min"], d["lon_max"], mx + 1)
    lat = np.linspace(d["lat_min"], d["lat_max"], my + 1)
    return lon, lat, mx, my


# ---------------------------------------------------------------- fuentes
def gebco(clave="gebco"):
    """clave: entrada de CONF["batimetria"] con el recorte (cada bahía tiene el suyo; costa central = "gebco")."""
    g = dict(CONF["batimetria"]["gebco"], **CONF["batimetria"][clave])
    local = RAIZ / g["archivo_local"]
    from netCDF4 import Dataset
    if not local.exists():
        o, e, s, n = g["recorte"]
        print(f"Bajando recorte GEBCO_2026 {o}..{e} / {s}..{n} desde CEDA")
        src = Dataset(g["url"])
        lon, lat = src["lon"][:], src["lat"][:]
        i = np.where((lon >= o) & (lon <= e))[0]
        j = np.where((lat >= s) & (lat <= n))[0]
        z = src[g["variable"]][j[0]:j[-1] + 1, i[0]:i[-1] + 1]
        local.parent.mkdir(parents=True, exist_ok=True)
        with Dataset(local, "w") as out:
            out.createDimension("lat", len(j)); out.createDimension("lon", len(i))
            out.createVariable("lat", "f8", ("lat",))[:] = lat[j]
            out.createVariable("lon", "f8", ("lon",))[:] = lon[i]
            v = out.createVariable("elevation", "i2", ("lat", "lon"), zlib=True)
            v[:] = z
            v.units = "m"; v.standard_name = "height_above_mean_sea_level"
            for a in ("title", "license", "comment", "identifier_product_doi", "date_created"):
                setattr(out, a, getattr(src, a))
            out.source_url = g["url"]
            out.recorte = f"lon {o}..{e}, lat {s}..{n}"
    with Dataset(local) as d:
        return np.asarray(d["lon"][:]), np.asarray(d["lat"][:]), np.asarray(d["elevation"][:], dtype="f8")


def leer_shoa(clave="shoa"):
    """SUPUESTO de formato: texto con columnas lon lat profundidad (m, positiva hacia abajo, WGS84, NRS).

    Devuelve puntos dispersos; se combinan sobre GEBCO en profundidad_en(). Ajustar cuando lleguen las cartas.
    """
    p = RAIZ / CONF["batimetria"][clave]["archivo_local"]
    if not p.exists():
        raise FileNotFoundError(f"No hay batimetría SHOA en {p}; usar 'gebco' mientras tanto")
    xyz = np.loadtxt(p, usecols=(0, 1, 2))
    return xyz[:, 0], xyz[:, 1], xyz[:, 2]


# ---------------------------------------------------------------- agregación
def media(lon_s, lat_s, z, lon, lat, d):
    """Promedio por celda de la malla centrada en cada nodo (±dlon/2, ±dlat/2)."""
    bx = np.concatenate([lon - d["dlon"] / 2, [lon[-1] + d["dlon"] / 2]])
    by = np.concatenate([lat - d["dlat"] / 2, [lat[-1] + d["dlat"] / 2]])
    ix = np.digitize(lon_s, bx) - 1
    iy = np.digitize(lat_s, by) - 1
    IX, IY = np.meshgrid(ix, iy)
    ok = (IX >= 0) & (IX < len(lon)) & (IY >= 0) & (IY < len(lat))
    k = IY[ok] * len(lon) + IX[ok]
    suma = np.bincount(k, weights=z[ok], minlength=len(lon) * len(lat))
    cuenta = np.bincount(k, minlength=len(lon) * len(lat))
    with np.errstate(invalid="ignore"):
        return (suma / cuenta).reshape(len(lat), len(lon))


def bilineal(lon_s, lat_s, z, lon, lat, d):
    from scipy.interpolate import RegularGridInterpolator
    f = RegularGridInterpolator((lat_s, lon_s), z, bounds_error=False, fill_value=np.nan)
    LA, LO = np.meshgrid(lat, lon, indexing="ij")
    return f(np.stack([LA.ravel(), LO.ravel()], -1)).reshape(LA.shape)


def profundidad_en(d, lon, lat):
    lo, la, elev = gebco(d.get("gebco", "gebco"))
    agregar = {"media": media, "bilineal": bilineal}[d["agregacion"]]
    prof = -agregar(lo, la, elev, lon, lat, d)          # profundidad positiva hacia abajo
    fuente = "GEBCO_2026 15\" (nivel medio del mar)" + (" PROVISIONAL" if "gebco" in d else "")
    if d["batimetria"] == "shoa":
        from scipy.interpolate import griddata
        x, y, p = leer_shoa(d.get("shoa", "shoa"))
        LO, LA = np.meshgrid(lon, lat)
        ps = griddata((x, y), p, (LO, LA), method="linear")
        prof = np.where(np.isfinite(ps), ps, prof)
        fuente = "cartas SHOA (donde hay datos) sobre GEBCO_2026"
    return prof, fuente


# ---------------------------------------------------------------- salida
def construir(nombre, paso=None):
    """paso (grados) reemplaza dlon/dlat de dominios.json; las salidas llevan el sufijo _<paso> (pruebas de costo)."""
    d = dict(CONF[nombre])
    base = nombre
    if paso:
        d["dlon"] = d["dlat"] = paso
        nombre = f"{nombre}_{paso:g}"
    lon, lat, mx, my = nodos(d)
    prof, fuente = profundidad_en(d, lon, lat)
    pmin = CONF["batimetria"]["profundidad_minima_m"]
    prof = np.where(np.isfinite(prof) & (prof >= pmin), prof, TIERRA)
    mar = prof > 0

    (RAIZ / "batimetria").mkdir(parents=True, exist_ok=True)
    (RAIZ / "mallas").mkdir(parents=True, exist_ok=True)
    bot = RAIZ / "batimetria" / f"{nombre}.bot"
    np.savetxt(bot, prof, fmt="%.1f")                   # fila 0 = sur (IDLA=3)

    cgrid = (
        f"$ Malla {nombre} - generada por scripts/swan/mallas.py\n"   # solo ASCII en el INPUT de SWAN
        f"CGRID REGULAR {d['lon_min']} {d['lat_min']} 0. {d['lon_max'] - d['lon_min']:.4f} "
        f"{d['lat_max'] - d['lat_min']:.4f} {mx} {my} CIRCLE {CONF['espectro']['ndir']} "
        f"{CONF['espectro']['fmin']} {CONF['espectro']['fmax']}\n"
        f"INPGRID BOTTOM REGULAR {d['lon_min']} {d['lat_min']} 0. {mx} {my} {d['dlon']:.9f} {d['dlat']:.9f} EXCEPTION {TIERRA}\n"
        f"READINP BOTTOM 1. '{bot}' 3 0 FREE\n"
    )
    (RAIZ / "mallas" / f"{nombre}_cgrid.swn").write_text(cgrid, encoding="utf-8")

    km_x = d["dlon"] * 111.32 * np.cos(np.radians((d["lat_min"] + d["lat_max"]) / 2))
    meta = {
        "dominio": nombre, "base": base, "nombre": d["nombre"], "coordenadas": "esféricas WGS84 (SWAN COORDINATES SPHERICAL CCM)",
        "lon_min": d["lon_min"], "lon_max": d["lon_max"], "lat_min": d["lat_min"], "lat_max": d["lat_max"],
        "dlon": round(d["dlon"], 9), "dlat": round(d["dlat"], 9),
        "dlon_nominal": d["dlon_nominal"], "dlat_nominal": d["dlat_nominal"], "dx_km": round(km_x, 3), "dy_km": round(d["dlat"] * 111.32, 3),
        "nodos": [len(lon), len(lat)], "nodos_mar": int(mar.sum()),
        "prof_max_m": round(float(prof[mar].max()), 1), "prof_min_m": round(float(prof[mar].min()), 1),
        "batimetria": fuente, "agregacion": d["agregacion"], "profundidad_minima_m": pmin,
        "espectro": {k: v for k, v in CONF["espectro"].items() if not k.startswith("_")},
    }
    (RAIZ / "mallas" / f"{nombre}.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    mapa(nombre, d, lon, lat, prof)
    print(f"{nombre}: {len(lon)}x{len(lat)} nodos ({meta['nodos_mar']} de mar) · "
          f"{meta['dx_km']} x {meta['dy_km']} km · prof {meta['prof_min_m']}–{meta['prof_max_m']} m")
    return meta


def base_de(nombre):
    return nombre.split("_0")[0] if nombre.split("_0")[0] in CONF else nombre


def mapa(nombre, d, lon, lat, prof):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    p = np.ma.masked_less_equal(prof, 0)
    fig, ax = plt.subplots(figsize=(7, 7 * (lat[-1] - lat[0]) / (lon[-1] - lon[0]) * 1.18 + 0.6))
    m = ax.pcolormesh(lon, lat, p, cmap="viridis_r", shading="nearest")
    ax.contour(lon, lat, np.where(prof > 0, prof, 0), levels=[10, 20, 50, 100, 200, 1000, 3000], colors="w", linewidths=0.4)
    ax.set_facecolor("#c8b99a")
    hija = "valparaiso" if base_de(nombre) == "regional" else CONF[base_de(nombre)].get("hija")
    if hija and hija in CONF:                                      # marco de la malla anidada
        v = CONF[hija]
        ax.plot([v["lon_min"], v["lon_max"], v["lon_max"], v["lon_min"], v["lon_min"]],
                [v["lat_min"], v["lat_min"], v["lat_max"], v["lat_max"], v["lat_min"]], "r-", lw=1)
    ax.set_aspect(1 / np.cos(np.radians(np.mean(lat))))
    fig.colorbar(m, ax=ax, label="profundidad (m)")
    ax.set_title(f"{d['nombre']} · {d['dlon_nominal']}° · batimetría {d['batimetria'].upper()}")
    fig.tight_layout()
    fig.savefig(RAIZ / "mallas" / f"{nombre}.png", dpi=110)
    plt.close(fig)


if __name__ == "__main__":
    # Argumentos: dominio o dominio:paso (p. ej. regional:0.05)
    for a in sys.argv[1:] or ["regional", "valparaiso"]:
        n, _, p = a.partition(":")
        construir(n, float(p) if p else None)
