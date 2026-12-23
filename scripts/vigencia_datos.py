#!/usr/bin/env python3
"""Impide publicar avisos o estaciones más antiguos que los que esta misma ejecución acaba de leer.

  python scripts/vigencia_datos.py copiar      justo después de recolectar: guarda una copia fuera del repositorio
  python scripts/vigencia_datos.py verificar   justo antes de publicar: si un archivo retrocedió, falta o está dañado,
                                               repone la copia; si no puede, termina con error y no se publica
"""
import json
import os
import shutil
import sys
import tempfile
from datetime import datetime
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
COPIA = Path(os.environ.get("RUNNER_TEMP") or tempfile.gettempdir()) / "datos_recien_leidos"
ARCHIVOS = ["avisos.json", "estaciones.json"]


def fecha(p):
    """Hora de «actualizado», o None si el archivo falta, no es JSON válido o no la trae."""
    try:
        return datetime.fromisoformat(json.loads(p.read_text(encoding="utf-8"))["actualizado"].replace("Z", "+00:00"))
    except Exception:  # noqa: BLE001
        return None


def copiar():
    shutil.rmtree(COPIA, ignore_errors=True)
    COPIA.mkdir(parents=True)
    for f in ARCHIVOS:
        if fecha(RAIZ / "data" / f) is None:
            print(f"::warning::data/{f} no trae una hora legible después de recolectar")
        else:
            shutil.copy2(RAIZ / "data" / f, COPIA / f)
    return 0


def verificar():
    mal = 0
    for f in ARCHIVOS:
        p, c = RAIZ / "data" / f, COPIA / f
        leido, actual = fecha(c), fecha(p)
        if leido is None:
            print(f"::error::No hay copia de data/{f} recién leído: no se puede comprobar su vigencia")
            mal = 1
        elif actual is None or actual < leido:
            print(f"::warning::data/{f} había retrocedido a {actual or 'un archivo ilegible'}; se repone el leído a las {leido}")
            shutil.copy2(c, p)
            if fecha(p) != leido:
                print(f"::error::No se pudo reponer data/{f}")
                mal = 1
        else:
            print(f"data/{f} vigente: {actual}")
    return mal


if __name__ == "__main__":
    accion = {"copiar": copiar, "verificar": verificar}.get(sys.argv[1] if len(sys.argv) > 1 else "")
    if not accion:
        print(__doc__)
        sys.exit(2)
    sys.exit(accion())
