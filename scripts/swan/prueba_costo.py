#!/usr/bin/env python3
"""Prueba de costo de cómputo de las mallas SWAN (solo para elegir resolución; NO es una corrida de pronóstico).

Corre 6 h no estacionarias con viento uniforme y un borde paramétrico TPAR fijo, con la misma física y paso de tiempo
que tendrá la corrida real, y extrapola a 72 h. El viento y el borde son arbitrarios: solo importa el tiempo de reloj.

Uso:  ~/wrf/swan/venv/bin/python scripts/swan/prueba_costo.py regional regional_0.05/10 valparaiso/2 valparaiso/5/bsbt [--np 4,8]
      malla[/dt en minutos][/bsbt]; por omisión dt 10 min (regional) o 5 min (Valparaíso) y esquema S&L.
      Las mallas tienen que existir (scripts/swan/mallas.py dominio[:paso]).
"""
import json
import os
import shutil
import signal
import subprocess
import sys
import time
from pathlib import Path

RAIZ = Path(os.environ.get("SWAN_RAIZ", Path.home() / "wrf" / "swan"))
EXE = RAIZ / "bin" / "swan_mpi.exe"
HORAS = 6
# Una corrida de SWAN que aborta en un solo proceso MPI puede dejar a los demás esperando para siempre con la CPU al
# 100 % (pasó el 2026-12-17: 8 procesos colgados 13 h frenaron el WRF de producción del ciclo 2026121800).
TOPE_SEG = 15 * 60


def wrf_corriendo():
    return subprocess.run(["pgrep", "-f", "wrf.exe|real.exe|metgrid.exe|pronostico_diario.sh"],
                          capture_output=True).returncode == 0

PLANTILLA = """PROJ 'costo' 'C1'
SET LEVEL 0. NAUTICAL
MODE NONSTATIONARY TWODIMENSIONAL
COORDINATES SPHERICAL CCM
{cgrid}WIND 12. 200.
BOUN SHAPE JONSWAP 3.3 PEAK DSPR DEGREES
{bordes}GEN3
FRIC JONSWAP CONSTANT 0.038
BREA CONSTANT
{triad}BLOCK 'COMPGRID' NOHEAD 'salida.nc' LAY 3 HSIGN TPS DIR TM01 OUTPUT 20261217.000000 1 HR
COMPUTE NONSTAT 20261217.000000 {dt} MIN 20261217.{hh:02d}0000
STOP
"""


def correr(arg, nproc):
    """arg = malla[/dt_min][/bsbt]  p. ej. valparaiso/2  o  valparaiso/5/bsbt"""
    malla, *op = arg.split("/")
    meta = json.loads((RAIZ / "mallas" / f"{malla}.json").read_text())
    fino = meta["base"] == "valparaiso"
    dt = int(op[0]) if op else (5 if fino else 10)
    bsbt = "bsbt" in op
    d = RAIZ / "pruebas" / "costo" / (arg.replace("/", "_") + f"_np{nproc}")
    shutil.rmtree(d, ignore_errors=True)
    d.mkdir(parents=True)
    lados = ["W", "N", "S"]
    bordes = "".join(f"BOUN SIDE {l} CCW CON PAR 2.5 12. 225. 30.\n" for l in lados)
    texto = PLANTILLA.format(
        cgrid=(RAIZ / "mallas" / f"{malla}_cgrid.swn").read_text(), bordes=bordes,
        triad=("TRIAD\n" if fino else "") + ("PROP BSBT\n" if bsbt else ""), dt=dt, hh=HORAS)
    (d / "INPUT").write_text(texto)
    t0 = time.time()
    p = subprocess.Popen(["mpirun", "-np", str(nproc), str(EXE)], cwd=d, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, start_new_session=True)
    try:
        rc = p.wait(timeout=TOPE_SEG)
    except subprocess.TimeoutExpired:
        os.killpg(p.pid, signal.SIGKILL)
        p.wait()
        rc = "tope"
    seg = time.time() - t0
    prints = sorted(d.glob("PRINT*"))
    errores = sum(open(p, errors="ignore").read().count("Error") for p in prints)
    return {"malla": malla, "np": nproc, "nodos_mar": meta["nodos_mar"], "dx_km": meta["dx_km"],
            "dt_min": dt, "prop": "BSBT" if bsbt else "S&L", "seg_6h": round(seg, 1), "min_72h": round(seg * 72 / HORAS / 60, 1),
            "rc": rc, "errores": errores}


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    nps = [4, 8]
    for a in sys.argv[1:]:
        if a.startswith("--np"):
            nps = [int(x) for x in sys.argv[sys.argv.index(a) + 1].split(",")]
            args.remove(sys.argv[sys.argv.index(a) + 1])
    if wrf_corriendo():
        sys.exit("El WRF (o el pronóstico diario) está corriendo: no se lanza la prueba para no competir por CPU.")
    filas = []
    for m in args:
        for n in nps:
            f = correr(m, n)
            filas.append(f)
            print(json.dumps(f, ensure_ascii=False), flush=True)
    (RAIZ / "pruebas" / "costo" / "resultado.json").write_text(json.dumps(filas, ensure_ascii=False, indent=1))
