#!/usr/bin/env python3
"""Datos de la página Rapa Nui (rapanui.html): METAR y TAF del aeropuerto Mataveri (SCIP) y respaldo del pronóstico.

- METAR y TAF: aviationweather.gov (NOAA). El navegador no puede consultarlos directamente (el servicio no envía CORS).
- Pronóstico: la página consulta Open-Meteo en vivo; esta copia solo se usa si esa consulta falla. Las direcciones se
  leen de CONSULTAS en build/plantilla_rapanui.html, para no mantener dos listas.
- Cada parte que falla conserva lo último publicado. Nunca hace fallar el flujo de trabajo.

Uso:  python scripts/rapanui.py
"""
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import requests

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "data" / "rapanui.json"
PLANTILLA = RAIZ / "build" / "plantilla_rapanui.html"
AVIACION = "https://aviationweather.gov/api/data/"
CABECERAS = {"User-Agent": "dashboard-meteo-publico/1.0"}


def pedir(url):
    for intento in (1, 2):   # el servicio de aviación responde 504 de vez en cuando
        try:
            r = requests.get(url, headers=CABECERAS, timeout=12)
            r.raise_for_status()
            return r.json()
        except Exception:  # noqa: BLE001
            if intento == 2:
                raise


def metar():
    d = max(pedir(AVIACION + "metar?ids=SCIP&format=json&hours=6"), key=lambda x: x["obsTime"])
    return {k: d.get(k) for k in ("obsTime", "temp", "dewp", "wdir", "wspd", "wgst", "altim", "rawOb")}


def taf():
    d = pedir(AVIACION + "taf?ids=SCIP&format=json")[0]
    return {k: d.get(k) for k in ("issueTime", "validTimeFrom", "validTimeTo", "rawTAF")}


def pronostico():
    txt = PLANTILLA.read_text(encoding="utf-8")
    bloque = txt[txt.index("const CONSULTAS = {"):]
    bloque = bloque[:bloque.index("};")]
    urls = dict(re.findall(r"(\w+): '(https://[^']+)'", bloque))
    if len(urls) != 5:
        raise ValueError(f"se esperaban 5 consultas en la plantilla y hay {len(urls)}")
    with ThreadPoolExecutor(5) as ex:
        return {"consultado": ahora(), **dict(zip(urls, ex.map(pedir, urls.values())))}


def ahora():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def main():
    try:
        salida = json.loads(SALIDA.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        salida = {}
    for clave, f in (("metar", metar), ("taf", taf), ("pronostico", pronostico)):
        try:
            salida[clave] = f()
        except Exception as e:  # noqa: BLE001
            print(f"Rapa Nui: {clave} sin actualizar ({e}); se mantiene lo anterior")
    salida["actualizado"] = ahora()
    SALIDA.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"rapanui.json: {SALIDA.stat().st_size // 1024} KB")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # noqa: BLE001
        print("Rapa Nui: no se pudo actualizar:", e)
    sys.exit(0)
