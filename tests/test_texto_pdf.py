"""El lector de avisos cae a pdfminer cuando pypdf no saca texto.

Caso que lo motivó: el aviso de mal tiempo de Faro Corona a Faro San Pedro del
27-12-2026, emitido por la Gobernación Marítima de Puerto Montt. Ese PDF lo
genera jsPDF 2.5.1 desde el navegador, con las fuentes incrustadas sin tabla
ToUnicode: el visor lo dibuja perfecto y pypdf devuelve un documento en blanco.
Sin texto no hay fechas de validez, sin fechas no se arma la zona y el aviso no
se dibujaba en el mapa, pese a que su sector —"Faro Corona hasta Faro San
Pedro"— sí se resuelve con la tabla de lugares.

Los avisos que sí funcionaban venían de Word o de PDFCreator.
"""
import contextlib
import importlib.util
import io
import shutil
import sys
import types
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

RAIZ = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("colector", RAIZ / "scripts/colector.py")
colector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(colector)


@contextlib.contextmanager
def pdfminer_falso(resultado=None, error=None):
    """Pone un pdfminer de mentira en sys.modules.

    Así las pruebas corren esté o no instalado el de verdad: lo que se comprueba
    es el encadenamiento de texto_pdf, no la biblioteca.
    """
    def extract_text(*_a, **_k):
        if error is not None:
            raise error
        return resultado
    alto = types.ModuleType("pdfminer.high_level")
    alto.extract_text = extract_text
    paquete = types.ModuleType("pdfminer")
    paquete.high_level = alto
    previos = {k: sys.modules.get(k) for k in ("pdfminer", "pdfminer.high_level")}
    sys.modules["pdfminer"] = paquete
    sys.modules["pdfminer.high_level"] = alto
    try:
        yield
    finally:
        for k, v in previos.items():
            if v is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = v


class PaginaFalsa:
    def __init__(self, texto):
        self._t = texto

    def extract_text(self):
        return self._t


class LectorFalso:
    """Imita a PdfReader: se le dice qué devuelve extract_text en cada página."""
    paginas = [""]

    def __init__(self, _datos):
        self.pages = [PaginaFalsa(t) for t in self.paginas]


class TextoPdf(unittest.TestCase):
    def setUp(self):
        colector.errores.clear()

    def test_usa_pypdf_cuando_alcanza(self):
        LectorFalso.paginas = ["AVISO DE MAL TIEMPO", "VALIDO DESDE DIC 28"]
        with patch.object(colector, "PdfReader", LectorFalso):
            with pdfminer_falso(error=AssertionError("no debió llamarse")):
                t = colector.texto_pdf(b"%PDF-")
        self.assertIn("AVISO DE MAL TIEMPO", t)
        self.assertIn("VALIDO DESDE DIC 28", t)
        self.assertEqual(colector.errores, [])

    def test_cae_a_pdfminer_cuando_pypdf_no_saca_nada(self):
        LectorFalso.paginas = ["", "  \n "]
        with patch.object(colector, "PdfReader", LectorFalso):
            with pdfminer_falso("AREA OCEANICA DESDE FARO CORONA"):
                t = colector.texto_pdf(b"%PDF-")
        self.assertIn("FARO CORONA", t)
        self.assertEqual(colector.errores, [], "si el respaldo lo lee, no es un error")

    def test_cae_a_pdfminer_cuando_pypdf_revienta(self):
        class Revienta:
            def __init__(self, _d):
                raise ValueError("EOF marker not found")
        with patch.object(colector, "PdfReader", Revienta):
            with pdfminer_falso("VALIDO DESDE DIC 28 1200"):
                t = colector.texto_pdf(b"basura")
        self.assertIn("VALIDO DESDE DIC 28 1200", t)
        self.assertEqual(colector.errores, [])

    def test_si_ninguno_lee_queda_vacio_y_se_anota_el_error(self):
        class Revienta:
            def __init__(self, _d):
                raise ValueError("EOF marker not found")
        with patch.object(colector, "PdfReader", Revienta):
            with pdfminer_falso(""):
                t = colector.texto_pdf(b"basura")
        self.assertEqual(t.strip(), "")
        self.assertEqual(len(colector.errores), 1)
        self.assertIn("pdf ilegible", colector.errores[0])

    def test_sin_pdfminer_instalado_no_se_cae(self):
        LectorFalso.paginas = [""]
        real = __import__("builtins").__import__

        def sin_pdfminer(nombre, *a, **k):
            if nombre.startswith("pdfminer"):
                raise ImportError("no está")
            return real(nombre, *a, **k)

        with patch.object(colector, "PdfReader", LectorFalso):
            with patch("builtins.__import__", sin_pdfminer):
                t = colector.texto_pdf(b"%PDF-")
        self.assertEqual(t.strip(), "")


def pdf_rasterizado(lineas):
    """Un PDF como los de Puerto Montt: la página entera como imagen, sin texto dentro."""
    from PIL import Image, ImageDraw, ImageFont
    im = Image.new("RGB", (1634, 2112), "white")
    d = ImageDraw.Draw(im)
    try:
        f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 34)
    except Exception:
        f = ImageFont.load_default()
    y = 160
    for linea in lineas:
        d.text((150, y), linea, fill="black", font=f)
        y += 60
    buf = io.BytesIO()
    im.save(buf, format="PDF", resolution=200.0)
    return buf.getvalue()


AVISO_PUERTO_MONTT = [
    "ARMADA DE CHILE",
    "GOBERNACION MARITIMA DE PUERTO MONTT",
    "",
    "ACTUALIZACION AVISO DE MAL TIEMPO",
    "",
    "A.- AREA OCEANICA DESDE FARO CORONA HASTA FARO SAN PEDRO.",
    "VALIDO DESDE DIC 28 1200 HORA LOCAL HASTA DIC 29 2300 HORA LOCAL.",
    "",
    "B.- SITUACION SINOPTICA:",
    "CENTRO DE BAJA PRESION DE 966 HPA EN LATITUD 61 SUR.",
    "",
    "EMITIDO: 28 DIC 2026 A LAS 12:00 HORA LOCAL.",
]


@unittest.skipUnless(shutil.which("tesseract"), "sin tesseract instalado")
class PaginaRasterizada(unittest.TestCase):
    """El aviso de mal tiempo de Faro Corona a Faro San Pedro, 27-12-2026.

    Ese PDF no tiene texto: lleva un solo JPEG de 1634x2112 con la página entera, el
    99 % del archivo, y cero fuentes incrustadas. Ni pypdf ni pdfminer pueden sacar
    nada de ahí, así que quedaba fuera del mapa. Se lee con OCR.
    """

    def setUp(self):
        colector.errores.clear()
        self.pdf = pdf_rasterizado(AVISO_PUERTO_MONTT)

    def test_pypdf_no_saca_nada_de_una_pagina_rasterizada(self):
        r = colector.PdfReader(io.BytesIO(self.pdf))
        self.assertEqual("".join((p.extract_text() or "") for p in r.pages).strip(), "")

    def test_el_ocr_lo_lee_y_lo_declara(self):
        texto, origen = colector.texto_pdf_origen(self.pdf)
        self.assertEqual(origen, "ocr")
        plano = " ".join(texto.upper().split())
        self.assertIn("FARO CORONA HASTA FARO SAN PEDRO", plano)
        self.assertIn("VALIDO DESDE DIC 28 1200 HORA LOCAL", plano)

    def test_de_la_imagen_sale_una_zona_dibujable(self):
        texto, _ = colector.texto_pdf_origen(self.pdf)
        ref = datetime(2026, 12, 28, tzinfo=colector.TZ)
        zonas = colector.zonas_validas(
            colector.leer_aviso_general(texto, "Faro Corona hasta Faro San Pedro.", ref, colector.Geo())[0])
        self.assertEqual(len(zonas), 1)
        z = zonas[0]
        self.assertTrue(z["geom"]["coordinates"], "sin geometría no se dibuja")
        # 12:00 de Chile son las 15:00Z; las 23:00 del 29 son las 02:00Z del 30
        self.assertEqual(z["desde"], "2026-12-28T15:00:00Z")
        self.assertEqual(z["hasta"], "2026-12-30T02:00:00Z")


class HoraLocal(unittest.TestCase):
    """Puerto Montt fecha en hora de Chile; el resto de las gobernaciones, en UTC."""

    def setUp(self):
        self.ref = datetime(2026, 12, 28, tzinfo=colector.TZ)

    def test_lee_la_validez_en_hora_local(self):
        t = ("ACTUALIZACION AVISO DE MAL TIEMPO\n"
             "VALIDO DESDE DIC 28 1200 HORA LOCAL HASTA DIC 29 2300 HORA LOCAL.\n"
             "EMITIDO: 28 DIC 2026 A LAS 12:00 HORA LOCAL.")
        v = colector.validez(t, self.ref)
        self.assertIsNotNone(v, "antes no se leía ninguna validez en hora local")
        desde, hasta = v
        self.assertEqual(colector.iso(desde), "2026-12-28T15:00:00Z")
        self.assertEqual(colector.iso(hasta), "2026-12-30T02:00:00Z")

    def test_el_formato_utc_de_siempre_no_cambia(self):
        t = ("AVISO DE MAL TIEMPO\n"
             "VALIDO DESDE DIC 28 1500 HORA UTC HASTA DIC 30 0200 HORA UTC.\n"
             "EMITIDO: 28 DIC 2026")
        v = colector.validez(t, self.ref)
        self.assertIsNotNone(v)
        self.assertEqual(colector.iso(v[0]), "2026-12-28T15:00:00Z")
        self.assertEqual(colector.iso(v[1]), "2026-12-30T02:00:00Z")

    def test_utc_manda_cuando_el_aviso_trae_los_dos(self):
        t = ("VALIDO DESDE DIC 28 1500 HORA UTC HASTA DIC 30 0200 HORA UTC\n"
             "(EQUIVALE A DIC 28 1200 HORA LOCAL HASTA DIC 29 2300 HORA LOCAL)\n"
             "EMITIDO: 28 DIC 2026")
        desde, hasta = colector.validez(t, self.ref)
        self.assertEqual(colector.iso(desde), "2026-12-28T15:00:00Z")
        self.assertEqual(colector.iso(hasta), "2026-12-30T02:00:00Z")


class MarcaDeOcr(unittest.TestCase):
    def test_el_recolector_declara_el_origen_y_avisa(self):
        fuente = (RAIZ / "scripts/colector.py").read_text(encoding="utf-8")
        self.assertIn('a["ocr"] = True', fuente)
        plano = " ".join(fuente.split())
        self.assertIn("El aviso llegó como imagen, sin texto", plano)
        self.assertIn("Confírmalos en el PDF oficial.", plano)

    def test_el_mapa_lo_dice_en_la_ficha(self):
        js = (RAIZ / "build/avisos_mapa.js").read_text(encoding="utf-8")
        self.assertIn("aviso.ocr", js)
        self.assertIn("Leído con OCR", js)
        css = (RAIZ / "build/avisos_mapa.css").read_text(encoding="utf-8")
        self.assertIn(".av-resumen-ocr", css)

    def test_se_subio_la_version_del_lector(self):
        fuente = (RAIZ / "scripts/colector.py").read_text(encoding="utf-8")
        self.assertIn("LECTOR_AVISOS_VERSION = 5", fuente,
                      "sin subir la versión, los avisos ya cacheados no se vuelven a leer")


class SectorDelAviso(unittest.TestCase):
    def test_el_sector_de_puerto_montt_se_ubica(self):
        """La geometría nunca fue el problema: los dos faros están en la tabla."""
        self.assertEqual(colector.ubicar("Faro Corona hasta Faro San Pedro."), ("banda", (41.8, 47.72)))
        self.assertFalse(colector.es_interior("Faro Corona hasta Faro San Pedro."))


class MotivoDeRevision(unittest.TestCase):
    def test_ya_no_afirma_que_es_un_escaneo(self):
        fuente = (RAIZ / "scripts/colector.py").read_text(encoding="utf-8")
        self.assertNotIn("posible imagen escaneada", fuente,
                         "atribuir a un escaneo lo que es un extractor que no sabe leer manda a buscar al lugar equivocado")
        self.assertIn("Ningún extractor sacó texto del PDF", fuente)

    def test_pdfminer_esta_en_las_dependencias(self):
        req = (RAIZ / "requirements.txt").read_text(encoding="utf-8")
        self.assertRegex(req, r"(?m)^pdfminer\.six")


if __name__ == "__main__":
    unittest.main()
