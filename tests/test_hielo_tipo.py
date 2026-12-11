"""Capa de tipo de hielo (scripts/hielo_tipo.py) con un archivo sintético en la grilla OSI SAF de 10 km.

La tierra se dibuja desde la costa del sitio (data/geo/land.json), así que la prueba revisa la lectura del NetCDF4,
la autoverificación de georreferencia (incluida una grilla corrida, que debe rechazarse) y los polígonos por clase.
No reemplaza la primera corrida con datos reales en GitHub Actions.
"""
import importlib.util
import io
import json
import sys
import unittest
from datetime import date
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
FALTAN = [m for m in ("h5py", "matplotlib", "shapely", "pyproj") if importlib.util.find_spec(m) is None]


def cargar():
    sys.path.insert(0, str(ROOT / "scripts"))
    spec = importlib.util.spec_from_file_location("hielo_tipo", ROOT / "scripts/hielo_tipo.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


@unittest.skipIf(FALTAN, f"faltan módulos: {', '.join(FALTAN)}")
class TipoDeHielo(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import h5py
        import shapely
        from pyproj import Transformer
        T = cls.T = cargar()
        g = T.GRILLA_OSI
        filas, cols = T.FORMA_OSI
        xs = g["x0"] + (np.arange(cols) + 0.5) * g["dx"]
        ys = g["y0"] - (np.arange(filas) + 0.5) * g["dy"]
        X, Y = np.meshgrid(xs, ys)
        lo, la = Transformer.from_crs(T.PROY_OSI, "EPSG:4326", always_xy=True).transform(X, Y)
        partes = []
        for c in json.loads((ROOT / "data/geo/land.json").read_text(encoding="utf-8")):
            for poli in c["p"]:
                anillos = [T.H.decodificar_polilinea6(r) for r in poli]
                if len(anillos[0]) >= 4:
                    partes.append(shapely.make_valid(shapely.Polygon(anillos[0], [r for r in anillos[1:] if len(r) >= 4])))
        costa = shapely.union_all(partes)
        cerca = (la < -45) & (lo > -140) & (lo < -30)
        tierra = np.zeros(X.shape, bool)
        tierra[cerca] = shapely.contains_xy(costa, lo[cerca], la[cerca])

        tipo = np.full(X.shape, T.AGUA, np.int8)
        flags = np.zeros(X.shape, np.int16)
        hielo = ~tierra & (la < -62)
        tipo[hielo] = T.PRIMER_ANO
        tipo[hielo & (la < -68) & (lo > -100) & (lo < -75)] = T.MULTIANUAL    # mar de Bellingshausen
        amb = hielo & (la < -64) & (lo > -60) & (lo < -54)                     # parche ambiguo por temporada
        tipo[amb] = T.AMBIGUO
        flags[amb] |= T.BIT_ESTACION
        tipo[tierra] = -1
        flags[tierra] |= T.BIT_TIERRA
        cls.tipo, cls.flags = tipo, flags

        buf = io.BytesIO()
        with h5py.File(buf, "w") as f:
            f["ice_type"] = tipo[None]
            f["status_flag"] = flags[None]
            f["xc"] = xs / 1000.0
            f["xc"].attrs["units"] = "km"
            f["yc"] = ys / 1000.0
            f["yc"].attrs["units"] = "km"
            f["Polar_Stereographic_Grid"] = np.int32(0)
            f["Polar_Stereographic_Grid"].attrs["proj4_string"] = T.PROY_OSI
        cls.nc = buf.getvalue()

    def test_lee_el_archivo_y_publica_las_tres_clases(self):
        T = self.T
        self.assertTrue(T.es_hdf5(self.nc))
        tipo, flags, g, proy, origen = T.leer_nc(self.nc)
        self.assertEqual(tipo.shape, T.FORMA_OSI)
        self.assertAlmostEqual(g["x0"], T.GRILLA_OSI["x0"], places=3)
        self.assertAlmostEqual(g["y0"], T.GRILLA_OSI["y0"], places=3)
        self.assertIn("xc/yc del archivo", origen)
        d = T.procesar(tipo, flags, g, proy, date(2026, 7, 15), "prueba", origen)
        self.assertIsNotNone(d)
        self.assertEqual(d["resolucion_km"], 10.0)
        self.assertEqual({z["properties"]["clase"] for z in d["zonas"]["features"]}, {"fy", "my", "amb"})
        r = d["resumen"]
        self.assertGreater(r["primer_ano_pct"], r["multianual_pct"])
        self.assertGreater(r["multianual_pct"], 0)
        self.assertAlmostEqual(r["ambiguo_pct"], r["ambiguo_estacion_pct"])
        self.assertFalse(r["temporada_ambigua"])
        for z in d["zonas"]["features"]:
            lo0, la0, lo1, la1 = __import__("shapely").geometry.shape(z["geometry"]).bounds
            self.assertGreaterEqual(lo0, T.AREA[0] - 1e-6)
            self.assertLessEqual(lo1, T.AREA[2] + 1e-6)
            self.assertGreaterEqual(la0, T.AREA[1] - 1e-6)
        json.dumps(d)

    def test_rechaza_una_grilla_corrida(self):
        T = self.T
        g = dict(T.GRILLA_OSI)
        g["x0"] += 30000.0
        self.assertIsNone(T.procesar(self.tipo, self.flags, g, T.PROY_OSI, date(2026, 7, 15), "prueba"))

    def test_rechaza_codificacion_desconocida(self):
        T = self.T
        malo = self.tipo.copy()
        malo[0, 0] = 7
        self.assertIsNone(T.procesar(malo, self.flags, dict(T.GRILLA_OSI), T.PROY_OSI, date(2026, 7, 15), "prueba"))
        self.assertIsNone(T.procesar(self.tipo, None, dict(T.GRILLA_OSI), T.PROY_OSI, date(2026, 7, 15), "prueba"))

    def test_temporada_de_fusion(self):
        T = self.T
        tipo, flags = self.tipo.copy(), self.flags.copy()
        hielo = np.isin(tipo, [T.PRIMER_ANO, T.MULTIANUAL])
        tipo[hielo] = T.AMBIGUO
        flags[hielo] |= T.BIT_ESTACION
        d = T.procesar(tipo, flags, dict(T.GRILLA_OSI), T.PROY_OSI, date(2026, 12, 10), "prueba")
        self.assertTrue(d["resumen"]["temporada_ambigua"])
        self.assertEqual([z["properties"]["clase"] for z in d["zonas"]["features"]], ["amb"])


if __name__ == "__main__":
    unittest.main()
