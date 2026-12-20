#!/usr/bin/env python3
"""Etapa 5 del piloto SWAN: arma el archivo de comandos (INPUT) de una corrida.

  armar_swan.py <AAAAMMDDHH> regional    -> ~/wrf/swan/corridas/<ciclo>/regional/INPUT
  armar_swan.py <AAAAMMDDHH> valparaiso  -> ~/wrf/swan/corridas/<ciclo>/valparaiso/INPUT

Lo llama correr_swan.sh; no corre SWAN.

Regional (costa central, 0,03°): borde espectral GFS-Wave (borde_gfswave.py), viento WRF/GFS
(viento_swan.py), S&L con Δt 10 min. Escribe el borde horario de la anidada (NESTOUT).
Valparaíso (280 m): borde desde la regional (BOUN NEST), mismo viento, PROP BSBT con Δt 5 min, triadas.

Arranque en caliente: cada corrida guarda el estado a las +24 h (HOTFILE, un archivo por proceso MPI) en
~/wrf/swan/hot/<dominio>_<AAAAMMDDHH válido>. Si existe el del instante inicial de este ciclo, arranca de ahí;
si no, arranca en cero y lo deja dicho en la salida (el log lo registra). La lectura exige el mismo número de
procesos MPI con que se escribió (NP_MPI).

Física (comandos estándar de SWAN 41.51, con sus coeficientes por omisión salvo lo indicado):
  GEN3 WESTH (opción por omisión de GEN3 en 41.51, verificada en swanpre1.ftn: entrada de viento de Yan 1987
  y whitecapping por saturación de van der Westhuysen et al. 2007), cuadrupletes (DIA, activos con GEN3),
  FRIC JONSWAP CONSTANT 0.038 (Zijlema et al. 2012: valor recomendado para mar de viento y de fondo),
  BREA CONSTANT (Battjes y Janssen 1978; alfa 1, gamma 0,73), TRIAD solo en la anidada (aguas someras).
"""
import datetime as dt
import json
import os
import sys
from pathlib import Path

SWAN = Path.home() / "wrf" / "swan"
HORAS = int(os.environ.get("HORAS", 240))   # horizonte; correr_swan.sh lo pasa
HORA_HOT = 24          # instante guardado para el ciclo siguiente (ciclo diario 00 UTC)
NP_MPI = 4             # fijo: los hotfiles MULTIPLE solo se leen con la misma descomposición

# Puntos de control en la tabla de SWAN (diagnóstico; las series publicadas las arma salidas_swan.py desde la
# malla). Boyas: catálogo de MeteoIA (build/plantilla.html). Bahías: IA_POS de build/ia_comun.js.
PUNTOS = {
    "regional": [("Boya Concón", -71.65882, -32.86374), ("Boya San Antonio", -71.80803, -33.58946),
                 ("Valparaíso (WRF + IA)", -71.630, -33.020), ("Mar afuera 73W", -73.0, -33.0)],
    "valparaiso": [("Boya Concón", -71.65882, -32.86374), ("Valparaíso (WRF + IA)", -71.630, -33.020)],
}
SALIDAS = "HSIGN TPS TM01 DIR WIND DEPTH"
# Partición espectral de SWAN (SwanSpectPart.ftn, método de cuencas de WW3): la partición 1 es el mar de viento
# si su fracción de viento es >= 0,333 (WSCUT); las demás van ordenadas por altura. Se piden las 4 primeras
# como el GRIB de GFS-Wave (mar de viento + 3 mares de fondo).
PARTICION = "PTHSIGN PTRTP PTDIR PTWFRAC"   # cada una se expande a la partición 1 + NOSWLL (swanpre2.ftn)
NOSWLL = 3


def t_swan(t):
    return t.strftime("%Y%m%d.%H%M%S")


def ascii(texto):
    """SWAN no acepta caracteres fuera de ASCII en el INPUT."""
    import unicodedata
    return unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()


def armar(ciclo_txt, dominio):
    ciclo = dt.datetime.strptime(ciclo_txt, "%Y%m%d%H")
    t_hot, t_fin = ciclo + dt.timedelta(hours=HORA_HOT), ciclo + dt.timedelta(hours=HORAS)
    run = SWAN / "corridas" / ciclo_txt / dominio
    run.mkdir(parents=True, exist_ok=True)
    (SWAN / "hot").mkdir(exist_ok=True)

    hot_in = SWAN / "hot" / f"{dominio}_{ciclo_txt}"
    hot_out = SWAN / "hot" / f"{dominio}_{t_hot:%Y%m%d%H}"
    caliente = all((SWAN / "hot" / f"{hot_in.name}-{k:03d}").exists() for k in range(1, NP_MPI + 1))

    malla = (SWAN / "mallas" / f"{dominio}_cgrid.swn").read_text()
    viento = (SWAN / "viento" / ciclo_txt / "inpgrid.swn").read_text()
    L = [f"PROJ 'MeteoIA' '{dominio[:4].upper()}'",
         f"$ Piloto SWAN - ciclo {ciclo_txt} - {dominio} - armado por scripts/swan/armar_swan.py",
         "SET LEVEL 0. NAUTICAL",          # nivel medio del mar, sin marea (supuesto, ver README)
         "MODE NONSTATIONARY TWODIMENSIONAL",
         "COORDINATES SPHERICAL CCM",
         malla.strip(), viento.strip()]

    if dominio == "regional":
        L.append((SWAN / "borde" / ciclo_txt / "boundspec.swn").read_text().strip())
    else:
        nest = SWAN / "corridas" / ciclo_txt / "regional" / "nest_valparaiso.sp2"
        L.append(f"BOUN NEST '{nest}' CLOSED")

    L.append(f"INIT HOTSTART MULTIPLE '{hot_in}' UNFORMATTED" if caliente else "INIT ZERO")
    L += ["GEN3 WESTH", "FRIC JONSWAP CONSTANT 0.038", "BREA CONSTANT"]
    if dominio == "valparaiso":
        L += ["TRIAD", "PROP BSBT"]
        dt_min = 5
    else:
        dt_min = 10
        v = json.loads((SWAN / "mallas" / "valparaiso.json").read_text())
        L += [f"NGRID 'valpo' {v['lon_min']} {v['lat_min']} 0. {v['lon_max'] - v['lon_min']:.4f} "
              f"{v['lat_max'] - v['lat_min']:.4f} 32 30",
              f"NESTOUT 'valpo' 'nest_valparaiso.sp2' OUTPUT {t_swan(ciclo)} 30 MIN"]

    L.append(f"QUANTITY PTHSIGN NOSWLL={NOSWLL}")
    pts = PUNTOS[dominio]
    L.append("POINTS 'P' " + " ".join(f"{x} {y}" for _, x, y in pts))
    L.append(f"TABLE 'P' HEAD 'puntos.tbl' TIME XP YP {SALIDAS} OUTPUT {t_swan(ciclo)} 1 HR")
    L.append(f"BLOCK 'COMPGRID' NOHEAD '{dominio}.nc' LAY 3 {SALIDAS} OUTPUT {t_swan(ciclo)} 1 HR")
    # SWAN no permite las variables de partición en NetCDF (no tienen nombre CF): van a un .mat (MATLAB v4)
    L.append(f"BLOCK 'COMPGRID' NOHEAD 'particion.mat' LAY 3 {PARTICION} OUTPUT {t_swan(ciclo)} 1 HR")
    L.append(f"COMPUTE NONSTAT {t_swan(ciclo)} {dt_min} MIN {t_swan(t_hot)}")
    L.append(f"HOTFILE '{hot_out}' UNFORMATTED")
    L.append(f"COMPUTE NONSTAT {t_swan(t_hot)} {dt_min} MIN {t_swan(t_fin)}")
    L.append("STOP")

    (run / "INPUT").write_text(ascii("\n".join(L)) + "\n")
    (run / "puntos.json").write_text(json.dumps(
        [{"nombre": n, "lon": x, "lat": y} for n, x, y in pts], ensure_ascii=False, indent=1))
    print(f"{run / 'INPUT'} · arranque {'en caliente desde ' + hot_in.name if caliente else 'en frío (INIT ZERO)'}")


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[2] not in ("regional", "valparaiso"):
        sys.exit(__doc__)
    armar(sys.argv[1], sys.argv[2])
