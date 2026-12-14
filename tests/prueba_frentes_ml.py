"""Etiquetas sintéticas (4 cartas) para probar ml/frentes_chile de punta a punta sin datos institucionales."""
import json, os, sys
from pathlib import Path
import numpy as np
D = Path(os.environ["FRENTES_DATOS"]) / "etiquetas_2026"; D.mkdir(parents=True, exist_ok=True)
def linea(la0, lo0, la1, lo1, n=80):
    return np.c_[np.linspace(la0, la1, n), np.linspace(lo0, lo1, n)].round(3).tolist()
casos = {"01 ENERO/011800.jpg": (1, 1, 18), "01 ENERO/021200.jpg": (1, 2, 12), "01 ENERO/051200.jpg": (1, 5, 12),
         "10 OCTUBRE/011200.jpg": (10, 1, 12)}
out = {}
for k, (m, d, h) in casos.items():
    out[k] = {"carta": k, "mes": m, "dia": d, "hora_utc": h, "encuadre_ok": "7/7",
              "clases": {"CF": {"latlon": linea(-30, -100, -45, -90)}, "WF": {"latlon": linea(-45, -90, -43, -80)},
                         "OF": {"latlon": linea(-50, -110, -55, -100)}}}
(D / "frentes_2026.json").write_text(json.dumps(out))
print("etiquetas de prueba:", len(out))
