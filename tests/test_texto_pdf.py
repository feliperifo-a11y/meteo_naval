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
import sys
import types
import unittest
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
