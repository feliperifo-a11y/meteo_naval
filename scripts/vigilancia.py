#!/usr/bin/env python3
"""Vigilancia del sitio publicado: avisa cuando el ciclo se detiene o un producto queda viejo.

Lee los archivos tal como están publicados, no los del repositorio, porque es lo que ve la gente.
Cuando algo crítico falla, termina con código 1: el flujo queda marcado como fallido y GitHub manda
correo al dueño del repositorio. Esa es la alerta, sin montar nada aparte.

Revisa:
  · estado.json        la hora de la última ejecución del ciclo
  · estaciones.json    la hora del último envío de observaciones y su antigüedad
  · wrf_ia.json        la hora del último pronóstico redactado, con el mismo criterio que la portada

Se ejecuta en dos lugares, porque ninguno basta solo:

  · .github/workflows/vigilancia.yml, cada 30 min, contra el sitio publicado. Es el único que puede
    detectar que el ciclo entero se detuvo. GitHub descarta buena parte de las ejecuciones programadas
    en este repositorio, así que entra pocas veces al día: sirve para no pasar días sin enterarse, no
    para enterarse en minutos.
  · al final de cada publicación, con --en-ciclo, sobre los archivos recién construidos. Ese sí corre
    unas 80 veces al día y es el que detecta a tiempo un producto que se quedó viejo, como los
    pronósticos redactados. No puede detectar que el ciclo se detuvo, porque si se detuvo no corre.

Uso:  python scripts/vigilancia.py             (revisa el sitio publicado; termina 1 si algo crítico falla)
      python scripts/vigilancia.py --local     (lee data/ en vez del sitio publicado, para probar)
      python scripts/vigilancia.py --en-ciclo  (implica --local y omite la edad del ciclo)
"""
from __future__ import annotations

import json
import os
import pathlib
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

BASE = os.environ.get("VIGILANCIA_BASE", "https://feliperifo-a11y.github.io/meteo_naval")
DATA = pathlib.Path(__file__).resolve().parent.parent / "data"

# Límites en minutos. Holgados a propósito: una alerta que se dispara sola deja de leerse.
LIM_CICLO = 60        # el ciclo publica cada 20 min; 60 son tres ciclos perdidos
LIM_ESTACIONES = 90   # el equipo local envía cada 20 min
LIM_WRF = 36 * 60     # el mismo criterio con que la portada marca «CON ATRASO»
LIM_OBS = 24 * 60     # una estación que no reporta en un día se cuenta como caída


def leer(nombre: str, local: bool):
    """Devuelve (json, None) o (None, motivo)."""
    if local:
        p = DATA / nombre
        if not p.exists():
            return None, f"no existe {p}"
        return json.loads(p.read_text(encoding="utf-8")), None
    # El parámetro de tiempo evita que una copia en caché se lea como si fuera la publicación actual
    url = f"{BASE}/data/{nombre}?v={int(time.time())}"
    # El sitio pasa por Cloudflare, que rechaza el agente por omisión de urllib con un 403. Se identifica
    # la petición y, si aun así la rechaza, se repite con curl, que es lo que usa el flujo de publicación.
    pet = urllib.request.Request(url, headers={
        "User-Agent": "MeteoIA-vigilancia/1.0 (+https://meteoia.cl)",
        "Cache-Control": "no-cache",
        "Accept": "application/json",
    })
    try:
        with urllib.request.urlopen(pet, timeout=30) as r:
            return json.loads(r.read().decode("utf-8")), None
    except urllib.error.HTTPError as e:
        if e.code not in (403, 429):
            return None, f"HTTP {e.code}"
    except (urllib.error.URLError, json.JSONDecodeError, TimeoutError) as e:
        return None, f"{type(e).__name__}: {e}"
    try:
        salida = subprocess.run(["curl", "-fsSL", "-H", "Cache-Control: no-cache", url],
                                capture_output=True, timeout=40)
        if salida.returncode != 0:
            return None, f"curl terminó con {salida.returncode}"
        return json.loads(salida.stdout.decode("utf-8")), None
    except (OSError, json.JSONDecodeError, subprocess.TimeoutExpired) as e:
        return None, f"{type(e).__name__}: {e}"


def edad_min(iso: str | None) -> float | None:
    """Antigüedad en minutos de una marca de tiempo ISO, o None si no se puede interpretar."""
    if not iso:
        return None
    try:
        t = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
        if t.tzinfo is None:                      # las fechas sin huso vienen en hora de Chile
            t = t.replace(tzinfo=timezone(timedelta(hours=-3)))
        return (datetime.now(timezone.utc) - t).total_seconds() / 60
    except ValueError:
        return None


def main() -> int:
    en_ciclo = "--en-ciclo" in sys.argv
    local = en_ciclo or "--local" in sys.argv
    criticos: list[str] = []
    avisos: list[str] = []
    lineas: list[str] = []

    def revisar_edad(etiqueta: str, iso, limite: float, critico: bool = True) -> None:
        m = edad_min(iso)
        if m is None:
            (criticos if critico else avisos).append(f"{etiqueta}: sin fecha utilizable ({iso!r})")
            return
        h = f"{m:.0f} min" if m < 180 else f"{m / 60:.1f} h"
        estado = "OK" if m <= limite else "ATRASADO"
        lineas.append(f"{estado:9s} {etiqueta}: {h} (límite {limite / 60:.0f} h)" if limite >= 180
                      else f"{estado:9s} {etiqueta}: {h} (límite {limite:.0f} min)")
        if m > limite:
            (criticos if critico else avisos).append(f"{etiqueta} con {h} de antigüedad")

    # --- el ciclo ---
    # Dentro del propio ciclo esta comprobación no dice nada: el ciclo acaba de correr. Se omite.
    estado, err = leer("estado.json", local)
    if err:
        (avisos if en_ciclo else criticos).append(f"no se pudo leer estado.json ({err})")
    else:
        if not en_ciclo:
            revisar_edad("última ejecución del ciclo", estado.get("ejecucion"), LIM_CICLO)
        if not estado.get("estaciones_ok", True):
            avisos.append("la recolección de estaciones se marcó como fallida en la última ejecución")
        if not estado.get("avisos_ok", True):
            avisos.append("la recolección de avisos se marcó como fallida en la última ejecución")
        for e in (estado.get("errores") or [])[:10]:
            avisos.append(f"error de fuente: {str(e)[:150]}")

    # --- estaciones ---
    est, err = leer("estaciones.json", local)
    if err:
        criticos.append(f"no se pudo leer estaciones.json ({err})")
    else:
        revisar_edad("último envío de estaciones", est.get("actualizado"), LIM_ESTACIONES)
        datos = est.get("datos") or []
        caidas = [d.get("nombre", "?") for d in datos
                  if (m := edad_min(d.get("fecha"))) is None or m > LIM_OBS]
        lineas.append(f"{'OK':9s} estaciones: {len(datos)} en la red, {len(datos) - len(caidas)} reportando")
        if caidas:
            avisos.append(f"{len(caidas)} estaciones sin reportar hace más de un día: {', '.join(caidas[:8])}")

    # --- pronósticos redactados ---
    wrf, err = leer("wrf_ia.json", local)
    if err:
        criticos.append(f"no se pudo leer wrf_ia.json ({err})")
    else:
        revisar_edad("último pronóstico WRF + IA", wrf.get("actualizado"), LIM_WRF)
        bahias = wrf.get("bahias") or []
        con = sum(1 for b in bahias if b.get("pronostico"))
        lineas.append(f"{'OK':9s} bahías con pronóstico: {con} de {len(bahias)}")
        if bahias and con < len(bahias) * 0.8:
            criticos.append(f"solo {con} de {len(bahias)} bahías traen pronóstico")

    # --- salida ---
    print(f"Vigilancia de {'data/ (local)' if local else BASE}")
    print(f"{datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC\n")
    for l in lineas:
        print("  " + l)
    if avisos:
        print("\nAvisos (no detienen nada):")
        for a in avisos:
            print("  · " + a)
    if criticos:
        print("\nCRÍTICO:")
        for c in criticos:
            print("  · " + c)

    resumen = os.environ.get("GITHUB_STEP_SUMMARY")
    if resumen:
        with open(resumen, "a", encoding="utf-8") as f:
            f.write("## Vigilancia de MeteoIA\n\n```\n" + "\n".join(lineas) + "\n```\n")
            if avisos:
                f.write("\n**Avisos**\n\n" + "".join(f"- {a}\n" for a in avisos))
            if criticos:
                f.write("\n**CRÍTICO**\n\n" + "".join(f"- {c}\n" for c in criticos))
    for c in criticos:                                  # anotación que GitHub muestra destacada
        print(f"::error::{c}")

    return 1 if criticos else 0


if __name__ == "__main__":
    sys.exit(main())
