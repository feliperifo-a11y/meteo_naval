#!/usr/bin/env python3
"""Serie horaria del WRF propio, lista para dibujar el meteograma del sitio.

data/wrf_local.json trae la corrida completa por bahía (49 horas, con la vertical
y los campos en altura). Pesa cerca de 850 kB y la página no necesita casi nada de
eso: para el meteograma bastan temperatura, humedad, viento, racha, presión,
nubosidad por nivel y precipitación.

Este script lo reduce y lo deja en formato columnar —un arreglo por variable en vez
de un objeto por hora—, que para la misma información ocupa alrededor de un quinto.
Las horas son correlativas desde `inicio`, así que tampoco se repite la fecha.

Salida: _site/data/horario/indice.json y _site/data/horario/<clave>.json
"""
import json
import math
import sys
import unicodedata
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ENTRADA = RAIZ / "data" / "wrf_local.json"
PROPIO = RAIZ / "data" / "wrf_propio.json"
SALIDA = RAIZ / "_site" / "data" / "horario"


def clave(nombre):
    """Nombre de bahía -> nombre de archivo: sin tildes, sin espacios, en minúsculas."""
    s = unicodedata.normalize("NFD", str(nombre))
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return "".join(c if c.isalnum() else "_" for c in s.lower()).strip("_")


def num(v, dec=1):
    """Redondea; lo que no es un número finito queda como null."""
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(f):
        return None
    return round(f, dec) if dec else round(f)


def columna(horas, saca, dec=1):
    col = [num(saca(h), dec) for h in horas]
    return col if any(v is not None for v in col) else None


def nubosidad(h, nivel):
    n = h.get("nubosidad")
    return n.get(nivel) if isinstance(n, dict) else None


def main():
    if not ENTRADA.exists():
        print(f"horario: no encuentro {ENTRADA.relative_to(RAIZ)}; no se exporta nada")
        return 0
    try:
        datos = json.loads(ENTRADA.read_text(encoding="utf-8"))
    except (ValueError, OSError) as e:
        print(f"horario: no pude leer {ENTRADA.name}: {e}")
        return 0

    # El código de bahía que usa la página vive en wrf_propio.json; se cruza por nombre.
    codigos = {}
    if PROPIO.exists():
        try:
            for b in json.loads(PROPIO.read_text(encoding="utf-8")).get("bahias", []):
                if b.get("nombre") and b.get("codigo"):
                    codigos[clave(b["nombre"])] = b["codigo"]
        except (ValueError, OSError):
            pass

    SALIDA.mkdir(parents=True, exist_ok=True)
    for viejo in SALIDA.glob("*.json"):
        viejo.unlink()

    indice, escritas = {}, 0
    for b in datos.get("bahias", []):
        horas = b.get("horas") or []
        if len(horas) < 6:
            continue
        k = clave(b.get("nombre", ""))
        if not k:
            continue
        serie = {
            "temp": columna(horas, lambda h: h.get("temp_c")),
            "hum": columna(horas, lambda h: h.get("humedad"), 0),
            "viento": columna(horas, lambda h: h.get("viento_kt")),
            "dir": columna(horas, lambda h: h.get("viento_dir"), 0),
            "racha": columna(horas, lambda h: h.get("racha_kt")),
            "presion": columna(horas, lambda h: h.get("presion_hpa")),
            "precip": columna(horas, lambda h: h.get("precip_mm")),
            "nube_baja": columna(horas, lambda h: nubosidad(h, "baja"), 0),
            "nube_media": columna(horas, lambda h: nubosidad(h, "media"), 0),
            "nube_alta": columna(horas, lambda h: nubosidad(h, "alta"), 0),
            "sst": columna(horas, lambda h: h.get("sst_c")),
        }
        ficha = {
            "nombre": b.get("nombre"),
            "zona": b.get("zona"),
            "codigo": codigos.get(k),
            "resolucion": b.get("resolucion"),
            "dominio": b.get("dominio"),
            "punto": b.get("punto"),
            "ciclo": datos.get("ciclo"),
            "modelo": datos.get("modelo"),
            "condiciones_iniciales": datos.get("condiciones_iniciales"),
            # Los wrfout traen Times en UTC; las horas son correlativas de una en una
            # desde aquí. La página convierte a hora de Chile continental para el eje.
            "inicio_utc": horas[0].get("hora"),
            "huso": "UTC",
            "n": len(horas),
            "paso_h": 1,
            "serie": {n: c for n, c in serie.items() if c is not None},
        }
        (SALIDA / f"{k}.json").write_text(
            json.dumps(ficha, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        indice[k] = {"nombre": ficha["nombre"], "zona": ficha["zona"],
                     "codigo": ficha["codigo"], "n": ficha["n"]}
        escritas += 1

    (SALIDA / "indice.json").write_text(json.dumps(
        {"actualizado": datos.get("actualizado"), "ciclo": datos.get("ciclo"),
         "plazo_h": datos.get("plazo_h"), "bahias": indice},
        ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"horario: {escritas} bahías del ciclo {datos.get('ciclo')} en _site/data/horario/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
