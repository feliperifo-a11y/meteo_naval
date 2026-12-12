"""Comparación de WRF + IA, especialista y WRF MIA: solo en las fechas que tienen las tres fuentes evaluadas, con la
diferencia y su intervalo de confianza (revisión del 12-12-2026)."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("evaluacion_ia", Path(__file__).resolve().parents[1] / "scripts/evaluacion_ia.py")
E = importlib.util.module_from_spec(spec)
spec.loader.exec_module(E)


def fila(fecha, **pts):
    return {"fecha": fecha, "bahia": "VAL", **{k: {"pauta": {"puntaje": v}} for k, v in pts.items()}}


def agregar(filas, k):
    ps = [f[k]["pauta"]["puntaje"] for f in filas if f.get(k, {}).get("pauta")]
    return {"n": len(ps), "puntaje": round(sum(ps) / len(ps), 1)} if ps else {"n": 0}


class Comun(unittest.TestCase):
    def test_usa_solo_la_interseccion_de_fechas(self):
        fb = [fila("2026-11-01", mia=60), fila("2026-11-02", mia=70, prof=80), fila("2026-11-03", mia=50, prof=90, borr=70),
              fila("2026-11-04", mia=60, prof=80, borr=90)]
        t = E.comparacion_comun(fb, agregar)
        self.assertEqual(t["n"], 2)
        self.assertEqual((t["desde"], t["hasta"]), ("2026-11-03", "2026-11-04"))
        self.assertEqual((t["mia"], t["prof"], t["borr"]), (55.0, 85.0, 80.0))

    def test_diferencia_pequena_no_es_concluyente(self):
        fb = [fila(f"2026-11-{d:02d}", mia=70 + (5 if d % 2 else -5), prof=75, borr=72 + (6 if d % 3 else -6)) for d in range(1, 13)]
        d = E.comparacion_comun(fb, agregar)["dif_ia_modelo"]
        self.assertFalse(d["concluyente"])
        self.assertLessEqual(d["ic95"][0], 0)
        self.assertGreaterEqual(d["ic95"][1], 0)

    def test_diferencia_grande_y_estable_es_concluyente(self):
        fb = [fila(f"2026-11-{d:02d}", mia=60 + d % 3, prof=80, borr=80 + d % 3) for d in range(1, 31)]
        d = E.comparacion_comun(fb, agregar)["dif_ia_modelo"]
        self.assertTrue(d["concluyente"])
        self.assertAlmostEqual(d["media"], 20.0, delta=0.5)


    def test_tramo_diurno_conserva_la_direccion(self):
        t = E.tramo_diurno("NE/E 6/10 kt en la madrugada, aumentando a 6/15 kt en la mañana, rolando a NW/N 6/15 kt en la tarde, rolando a SW/W 4/10 kt en la noche")
        self.assertEqual(t, "NE/E aumentando a 6/15 kt en la mañana, rolando a NW/N 6/15 kt en la tarde")




class PocosDias(unittest.TestCase):
    def test_con_menos_de_diez_dias_no_hay_intervalo(self):
        fb = [fila(f"2026-12-{d:02d}", mia=60, prof=90, borr=95) for d in (8, 10)]
        d = E.comparacion_comun(fb, agregar)["dif_ia_modelo"]
        self.assertTrue(d["pocos"])
        self.assertFalse(d["concluyente"])
        self.assertNotIn("ic95", d)


if __name__ == "__main__":
    unittest.main()
