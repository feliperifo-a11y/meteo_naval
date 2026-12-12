"""Tarjeta del pronóstico de bahías: el resumen no puede perder evolución del viento, valores ocasionales, rachas
ni el sector al que corresponde el oleaje (revisión del 12-12-2026, boletines de Valparaíso y Talcahuano)."""
import importlib.util
import json
from pathlib import Path
import unittest

RAIZ = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("pronosticos", RAIZ / "scripts/pronosticos.py")
P = importlib.util.module_from_spec(spec)
spec.loader.exec_module(P)

VALPO_12 = ("CUBIERTO, VIS REGULAR (6/8 KM) LLUVIA/CHUBASCOS, VIENTO CALMA A N/NE ROLANDO AL N/NW 10/20 OCASIONAL 25 KT, "
            "MAR MAREJADILLA A MAREJADA (1.5/2.5 M) COMO MAR DE FONDO DEL NW EN ÁREA OCEÁNICA, RIZADA VARIANDO A MAREJADA EN "
            "BAHÍA CON ROMPIENTE EN BORDE COSTERO ABIERTO AL NW")
TALCA_12 = ("CUBIERTO, VIS MALA A REGULAR (1/8 KM)CHUBASCOS/LLUVIA Y PROBABLE TOMENTA ELÉCTRICA. VIENTO N/NE ROLANDO AL N/NW "
            "25/15 KT RACHAS 45 KT, MAR MUY GRUESA (4.0/5.0 M) COMO MAR DE FONDO DEL NW VARIANDO AL W/NW EN ÁREA OCEÁNICA, "
            "MAREJADILLA A RIZADA EN BAHÍA, CON ROMPIENTE EN BORDE COSTERO ABIERTO AL NW")
TALCA_13 = ("PARCIAL OCASIONAL NUBLADO, VIS REGULAR A BUENA (8/10 KM)CHUBASCOS. VIENTO NW/W ROLANDO AL W/SW 5/10 KT RACHAS 20 KT, "
            "MAR GRUESA A MAREJADA (3.0/2.5 M) COMO MAR DE FONDO DEL W/SW EN ÁREA OCEÁNICA, RIZADA A LLANA EN BAHÍA")


class Tarjeta(unittest.TestCase):
    def test_valparaiso_conserva_evolucion_y_ocasional(self):
        t = P.desarmar(VALPO_12)["tarjeta"]
        self.assertEqual(t["viento"], "Calma a N/NE rolando al N/NW, 10 a 20 kt, ocasional 25 kt")
        self.assertNotIn("incompleta", t)

    def test_talcahuano_viento_tras_punto_y_rachas_aparte(self):
        d = P.desarmar(TALCA_12)
        self.assertEqual(d["tarjeta"]["viento"], "N/NE rolando al N/NW, 25 a 15 kt")
        self.assertEqual(d["tarjeta"]["rachas"], "45 kt")
        self.assertNotIn("viento", d["fenomenos"].lower())

    def test_talcahuano_oleaje_con_su_sector(self):
        t = P.desarmar(TALCA_12)["tarjeta"]
        self.assertEqual(t["mar_bahia"], "Marejadilla a rizada")
        self.assertTrue(t["mar_oceano"].startswith("Muy gruesa (4,0 a 5,0 m)"))
        self.assertIn("rompiente", t["rompiente"].lower())

    def test_evolucion_conserva_el_orden(self):
        t = P.desarmar(TALCA_13)["tarjeta"]
        self.assertIn("(3,0 a 2,5 m)", t["mar_oceano"])

    def test_archivo_de_boletines_sin_perdidas(self):
        """En el archivo real, cada número del viento y del mar está en el resumen, o la tarjeta se marca incompleta."""
        arch = RAIZ / "data/evaluacion/profesional.jsonl"
        if not arch.exists():
            self.skipTest("sin archivo de boletines")
        vistos, inc = set(), 0
        for linea in arch.open(encoding="utf-8"):
            for p in json.loads(linea)["periodos"]:
                if p["texto"] in vistos:
                    continue
                vistos.add(p["texto"])
                d = P.desarmar(p["texto"].upper())
                t = d.get("tarjeta", {})
                if t.get("incompleta"):
                    inc += 1
                    continue
                resumen = " ".join(str(x) for x in t.values())
                for n in P._nums(d.get("viento", "")) + P._nums(d.get("mar", "")):
                    self.assertIn(n, P._nums(resumen), (p["texto"], t))
        self.assertLess(inc, len(vistos) * 0.02)


if __name__ == "__main__":
    unittest.main()
