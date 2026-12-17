#!/usr/bin/env python3
"""Copia de respaldo del pronóstico de la página Minera José Ignacio (minera.html).

La página consulta Open-Meteo en vivo desde el navegador; este archivo solo se usa si esa consulta falla o demora,
por ejemplo en redes institucionales que no permiten llegar a Open-Meteo.

- Los puertos y los puntos del modelo se leen de PUERTOS en build/plantilla_minera.html, para no mantener dos listas.
- Guarda las tres respuestas tal como llegan (viento, olas y nivel del mar): la página les aplica los mismos criterios.
- Si el archivo publicado tiene menos de HORAS_VIGENCIA no se vuelve a consultar.
- Si falla cualquiera de las tres, se conserva el último archivo bueno. Nunca hace fallar el flujo de trabajo.

Uso:  python scripts/minera.py          (FORZAR=1 para consultar aunque el archivo esté vigente)
"""
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "data" / "minera.json"
PLANTILLA = RAIZ / "build" / "plantilla_minera.html"
VIENTO = "https://api.open-meteo.com/v1/forecast"
MAR = "https://marine-api.open-meteo.com/v1/marine"
HORAS_VIGENCIA = 1
CABECERAS = {"User-Agent": "dashboard-meteo-publico/1.0 (respaldo de puertos)"}


def leer_puertos():
    """[(id, punto de viento y marea, punto de olas)] en el orden de PUERTOS."""
    txt = PLANTILLA.read_text(encoding="utf-8")
    ini = txt.index("const PUERTOS = [")
    par = lambda s: tuple(float(x) for x in s.split(","))
    puertos = []
    for linea in txt[ini:txt.index("\n];", ini)].splitlines()[1:]:
        ide, mod = re.search(r"id: '(\w+)'", linea), re.search(r"mod: \[([^\]]+)\]", linea)
        ola = re.search(r"ola: \[([^\]]+)\]", linea)
        puertos.append((ide[1], par(mod[1]), par((ola or mod)[1])))
    return puertos


def leer_consultas():
    """Variables y modelo de las tres consultas, leídos de la misma plantilla: [(variables, modelo)]."""
    txt = PLANTILLA.read_text(encoding="utf-8")
    bloque = txt[txt.index("Promise.allSettled(["):]
    r = re.findall(r"pide\([^,]+, '([a-z0-9_,]+)'(?:, '([a-z0-9_]+)')?", bloque)
    if len(r) != 3:
        raise ValueError(f"se esperaban 3 consultas en la plantilla y hay {len(r)}")
    return r


def vigente(ids):
    if os.environ.get("FORZAR") == "1":
        return False
    try:
        d = json.loads(SALIDA.read_text(encoding="utf-8"))
        act = datetime.fromisoformat(d["actualizado"].replace("Z", "+00:00"))
        return d["puertos"] == ids and datetime.now(timezone.utc) - act < timedelta(hours=HORAS_VIGENCIA)
    except Exception:  # noqa: BLE001
        return False


def consultar(url, puntos, variables, modelo):
    params = {"latitude": ",".join(str(a) for a, _ in puntos), "longitude": ",".join(str(b) for _, b in puntos),
              "hourly": variables, "past_days": 1, "forecast_days": 11, "timezone": "GMT", "cell_selection": "sea"}
    if modelo:
        params["models"] = modelo
    if url == VIENTO:
        params["wind_speed_unit"] = "kn"
    r = requests.get(url, params=params, headers=CABECERAS, timeout=40)
    r.raise_for_status()
    datos = r.json()
    if not isinstance(datos, list) or len(datos) != len(puntos):
        raise ValueError("cantidad de puntos inesperada")
    principal = variables.split(",")[0]
    for d in datos:
        if not any(x is not None for x in d["hourly"][principal]):
            raise ValueError(f"{principal} sin datos")
    return [{"latitude": d["latitude"], "longitude": d["longitude"], "hourly": d["hourly"]} for d in datos]


def main():
    puertos = leer_puertos()
    ids = [p[0] for p in puertos]
    if vigente(ids):
        print(f"minera.json tiene menos de {HORAS_VIGENCIA} h: no se consulta")
        return
    viento, olas, nivel = leer_consultas()
    salida = {
        "actualizado": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "fuente": "Open-Meteo (open-meteo.com, CC BY 4.0)",
        "puertos": ids,
        "viento": consultar(VIENTO, [p[1] for p in puertos], *viento),
        "olas": consultar(MAR, [p[2] for p in puertos], *olas),
        "nivel": consultar(MAR, [p[1] for p in puertos], *nivel),
    }
    SALIDA.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"minera.json: {len(ids)} puertos, {SALIDA.stat().st_size // 1024} KB")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # noqa: BLE001
        print("Respaldo de puertos: no se pudo actualizar; se mantiene el archivo anterior:", e)
    sys.exit(0)
