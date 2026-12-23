"""Un choque al guardar en main no puede cambiar los datos que se publican (incidente del 23-12-2026)."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'
VIEJO, HOY = '2026-12-10T14:27:15Z', '2026-12-23T22:14:37Z'
PARES = 'data/evaluacion/pares.jsonl'


def par(codigo, emitido='2026-12-23T16:00', archivado='x'):
    return json.dumps({'codigo': codigo, 'emitido': emitido, 'archivado': archivado})


class Guardar(unittest.TestCase):
    def setUp(self):
        self.t = Path(tempfile.mkdtemp()); self.addCleanup(shutil.rmtree, self.t, True)
        self.env = {**os.environ, 'RUNNER_TEMP': str(self.t / 'tmp'), 'GIT_CONFIG_GLOBAL': os.devnull, 'LC_ALL': 'C',
                    **{f'GIT_{q}_{c}': v for q in ('AUTHOR', 'COMMITTER') for c, v in (('NAME', 'p'), ('EMAIL', 'p@p'))}}
        (self.t / 'tmp').mkdir()
        self.git(self.t, 'init', '-q', '--bare', '-b', 'main', 'origen.git')
        self.otra, self.ej = self.t / 'otra', self.t / 'ejecucion'
        self.git(self.t, 'clone', '-q', 'origen.git', 'otra')
        (self.otra / 'data/evaluacion').mkdir(parents=True)
        shutil.copytree(SCRIPTS, self.otra / 'scripts', ignore=lambda d, n: [x for x in n if x not in ('guardar_en_repo.py', 'vigencia_datos.py')])
        for f in ('avisos', 'estaciones'): self.dato(self.otra, f, VIEJO)
        (self.otra / 'data/trombas_avisos.json').write_text('{"avisos":{}}')
        (self.otra / PARES).write_text(par('base') + '\n')
        self.subir('inicio')
        self.git(self.t, 'clone', '-q', 'origen.git', 'ejecucion')

    def git(self, cwd, *a, ok=True):
        r = subprocess.run(['git', *a], cwd=cwd, env=self.env, capture_output=True, text=True)
        if ok and r.returncode: self.fail(r.stderr)
        return r

    def dato(self, repo, f, hora): (repo / f'data/{f}.json').write_text(json.dumps({'actualizado': hora}))
    def hora(self, f='avisos'): return json.loads((self.ej / f'data/{f}.json').read_text())['actualizado']
    def subir(self, m): self.git(self.otra, 'add', '-A'); self.git(self.otra, 'commit', '-qm', m); self.git(self.otra, 'push', '-q', 'origin', 'HEAD:main')
    def py(self, *a): return subprocess.run([sys.executable, *a], cwd=self.ej, env=self.env, capture_output=True, text=True)
    def en_main(self, f): self.git(self.ej, 'fetch', '-q', 'origin'); return self.git(self.ej, 'show', f'origin/main:{f}').stdout
    def agregar(self, repo, *ls):
        with (repo / PARES).open('a') as f: f.write(''.join(x + '\n' for x in ls))

    def chocar(self):
        """La ejecución lee avisos de hoy y otra publicación agrega antes sus propias líneas al mismo archivo."""
        for f in ('avisos', 'estaciones'): self.dato(self.ej, f, HOY)
        self.assertEqual(self.py('scripts/vigencia_datos.py', 'copiar').returncode, 0)
        self.agregar(self.otra, par('comun', archivado='otra'), par('de_otra')); self.subir('otra publicación')
        self.agregar(self.ej, par('comun', archivado='ejecucion'), par('de_esta'))

    def test_metodo_anterior_retrocedia_y_el_control_lo_repone(self):
        self.chocar()
        self.git(self.ej, 'add', PARES); self.git(self.ej, 'commit', '-qm', 'archivo')
        self.assertNotEqual(self.git(self.ej, 'pull', '--rebase', '--autostash', '-q', 'origin', 'main', ok=False).returncode, 0)
        self.assertEqual(self.hora(), VIEJO)
        r = self.py('scripts/vigencia_datos.py', 'verificar')
        self.assertEqual(r.returncode, 0, r.stdout); self.assertIn('::warning::', r.stdout)
        self.assertEqual((self.hora(), self.hora('estaciones')), (HOY, HOY))

    def test_guardar_no_toca_los_datos_y_fusiona_sin_repetir(self):
        self.chocar(); antes = self.git(self.ej, 'rev-parse', 'HEAD').stdout
        r = self.py('scripts/guardar_en_repo.py', 'archivo', PARES, 'data/evaluacion/no_existe.jsonl')
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual([json.loads(x)['codigo'] for x in self.en_main(PARES).splitlines()], ['base', 'comun', 'de_otra', 'de_esta'])
        self.assertEqual((self.hora(), self.hora('estaciones')), (HOY, HOY))
        self.assertEqual(json.loads(self.en_main('data/avisos.json'))['actualizado'], VIEJO)   # solo guarda lo pedido
        self.assertEqual(self.git(self.ej, 'rev-parse', 'HEAD').stdout, antes)
        self.assertEqual(len(self.git(self.ej, 'worktree', 'list').stdout.splitlines()), 1)
        n = self.git(self.ej, 'rev-list', '--count', 'origin/main').stdout
        self.assertIn('Nada nuevo', self.py('scripts/guardar_en_repo.py', 'archivo', PARES).stdout)
        self.en_main(PARES); self.assertEqual(self.git(self.ej, 'rev-list', '--count', 'origin/main').stdout, n)

    def test_json_cambiado_en_main_no_se_pisa(self):
        f = 'data/trombas_avisos.json'
        (self.ej / f).write_text('{"avisos":{"a":1}}')
        self.assertEqual(self.py('scripts/guardar_en_repo.py', 'm', f).returncode, 0)
        self.assertEqual(self.en_main(f), '{"avisos":{"a":1}}')
        (self.ej / f).write_text('{"avisos":{"b":1}}')
        self.assertIn('se deja para la próxima', self.py('scripts/guardar_en_repo.py', 'm', f).stdout)
        self.assertEqual(self.en_main(f), '{"avisos":{"a":1}}')

    def test_envio_rechazado_avisa_y_no_toca_nada(self):
        self.chocar(); g = self.t / 'origen.git/hooks/pre-receive'; g.write_text('#!/bin/sh\nexit 1\n'); g.chmod(0o755)
        s = self.ej / 'scripts/guardar_en_repo.py'; s.write_text(s.read_text().replace('time.sleep(4)', 'pass'))
        r = self.py('scripts/guardar_en_repo.py', 'm', PARES)
        self.assertEqual(r.returncode, 1); self.assertIn('::warning::', r.stdout); self.assertEqual(self.hora(), HOY)

    def test_sin_copia_no_se_publica(self):
        r = self.py('scripts/vigencia_datos.py', 'verificar')
        self.assertEqual(r.returncode, 1); self.assertIn('::error::', r.stdout)


if __name__ == '__main__':
    unittest.main()
