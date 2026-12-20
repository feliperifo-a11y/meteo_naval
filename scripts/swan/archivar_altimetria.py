#!/usr/bin/env python3
"""Archivo diario de Hs de altímetros para validar el piloto SWAN (lo llama launchd cl.meteoia.altimetria).

Fuente: NOAA CoastWatch / NESDIS LSA, trazas diarias procesadas con RADS, descarga anónima por HTTPS:
  https://coastwatch.noaa.gov/data/pub0010/lsa/johnk/coastwatch/<misión>/<misión>_<AAAAMMDD>.nc
Baja los días que falten de los últimos DIAS días (hasta ayer) para todas las misiones y vuelve a bajar los
últimos 3 días si el tamaño publicado cambió. Guarda en ~/wrf/swan/validacion/altimetria/.
Después corre validar_swan.py con todos los ciclos SWAN de los últimos 30 días que tengan salidas.
Registro: ~/wrf/swan/logs/altimetria.log
"""
import datetime as dt
import subprocess
import sys
import time
from pathlib import Path

import requests

SWAN = Path.home() / "wrf" / "swan"
DEST = SWAN / "validacion" / "altimetria"
BASE = "https://coastwatch.noaa.gov/data/pub0010/lsa/johnk/coastwatch"
MISIONES = ["j3", "3a", "3b", "6a", "6b", "c2", "sa", "sw"]
DIAS = 10
CAB = {"User-Agent": "MeteoIA-validacion-SWAN/1.0"}
LOG = SWAN / "logs" / "altimetria.log"
AQUI = Path(__file__).resolve().parent


def log(msg):
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with open(LOG, "a") as f:
        f.write(f"{dt.datetime.now():%Y-%m-%d %H:%M:%S} {msg}\n")


def main():
    DEST.mkdir(parents=True, exist_ok=True)
    hoy = dt.date.today()
    nuevos, errores = 0, 0
    for k in range(1, DIAS + 1):
        dia = hoy - dt.timedelta(days=k)
        for m in MISIONES:
            nombre = f"{m}_{dia:%Y%m%d}.nc"
            local = DEST / nombre
            url = f"{BASE}/{m}/{nombre}"
            try:
                if local.exists():
                    if k > 3:
                        continue
                    h = requests.head(url, headers=CAB, timeout=30)
                    if h.status_code != 200 or int(h.headers.get("Content-Length", -1)) == local.stat().st_size:
                        continue
                r = requests.get(url, headers=CAB, timeout=120)
                time.sleep(1)
                if r.status_code == 404:
                    continue                      # misión sin datos ese día o aún no publicado
                r.raise_for_status()
                if not r.content.startswith(b"\x89HDF") and not r.content.startswith(b"CDF"):
                    log(f"{nombre}: respuesta que no es NetCDF; se ignora")
                    continue
                tmp = local.with_suffix(".tmp")
                tmp.write_bytes(r.content)
                tmp.replace(local)
                nuevos += 1
            except requests.RequestException as e:
                errores += 1
                log(f"{nombre}: {e}")
    log(f"altimetría: {nuevos} archivos nuevos o actualizados, {errores} errores")

    ciclos = sorted(p.name for p in (SWAN / "salidas").iterdir()
                    if p.name.isdigit() and (p / "puntos.json").exists()
                    and dt.datetime.strptime(p.name, "%Y%m%d%H").date() >= hoy - dt.timedelta(days=30))
    ciclos = [c for c in ciclos if all((SWAN / "corridas" / c / d / f"{d}.nc").exists() for d in ("regional", "valparaiso"))
              and (SWAN / "borde" / c).exists()]
    if not ciclos:
        log("validación: no hay ciclos SWAN para comparar")
        return
    r = subprocess.run([sys.executable, "-W", "ignore", str(AQUI / "validar_swan.py"), *ciclos],
                       capture_output=True, text=True, timeout=1800)
    log(f"validación con {len(ciclos)} ciclos ({ciclos[0]}–{ciclos[-1]}): código {r.returncode}"
        + ("" if r.returncode == 0 else f" · {r.stderr.strip().splitlines()[-1] if r.stderr.strip() else ''}"))


if __name__ == "__main__":
    main()
