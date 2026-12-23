#!/usr/bin/env python3
"""Guarda archivos de datos en main sin tocar la carpeta desde la que se arma el sitio.

Antes se usaba `git pull --rebase --autostash`: git apartaba los datos recién leídos y, si el rebase chocaba, no los
devolvía. El sitio se construía entonces con la versión confirmada en el repositorio. Así se publicaron el 23-12-2026
los avisos del 10-12-2026. Aquí el cambio se prepara sobre el último main en una carpeta temporal (git worktree).

- .jsonl: son archivos que solo crecen. A lo que haya en main se le agregan las líneas nuevas, sin repetir su clave.
- Otros: se copian solo si main no los cambió desde la versión con que partió esta ejecución. Si los cambió, se dejan
  para la próxima ejecución.

Uso:  python scripts/guardar_en_repo.py "mensaje" archivo [archivo ...]
"""
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
# Qué identifica a cada registro (los mismos campos con que cada script evita archivar dos veces).
CLAVES = {"profesional": ("codigo", "emitido"), "pares": ("codigo", "emitido"), "borradores": ("fecha_base",),
          "mos_ecmwf": ("clave",), "mos_ww3": ("clave",), "boyas_obs": ("boya", "fecha")}
AUTOR = ["-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com"]
INTENTOS = 4


def git(*a, cwd=RAIZ, ok=True):
    return subprocess.run(["git", *a], cwd=cwd, check=ok, capture_output=True)


def en(ref, rel):
    r = git("show", f"{ref}:{rel}", ok=False)
    return r.stdout if r.returncode == 0 else None


def clave(linea, campos):
    try:
        d = json.loads(linea)
        k = tuple(d.get(c) for c in campos)
        return k if campos and None not in k else linea
    except ValueError:
        return linea


def fusionar(remoto, base, local, campos):
    """Texto de main más las líneas que esta ejecución agregó y que main todavía no tiene."""
    lineas = lambda b: [x for x in (b or b"").decode("utf-8").splitlines() if x.strip()]
    r, antes = lineas(remoto), set(lineas(base))
    vistos = {clave(x, campos) for x in r}
    nuevas = []
    for x in lineas(local):
        k = clave(x, campos)
        if x not in antes and k not in vistos:
            vistos.add(k)
            nuevas.append(x)
    if not nuevas:
        return remoto
    return ("\n".join(r + nuevas) + "\n").encode("utf-8")


def intento(mensaje, archivos):
    """True si no queda nada por guardar; False si main avanzó y hay que repetir."""
    git("fetch", "--quiet", "origin", "+refs/heads/main:refs/remotes/origin/main")
    tmp = Path(tempfile.mkdtemp(prefix="guardar_"))
    arbol = tmp / "main"
    try:
        git("worktree", "add", "--quiet", "--detach", str(arbol), "origin/main")
        for rel in archivos:
            p = RAIZ / rel
            if not p.exists():
                continue
            local, base, remoto = p.read_bytes(), en("HEAD", rel), en("origin/main", rel)
            if local == base:
                continue
            if rel.endswith(".jsonl"):
                nuevo = fusionar(remoto, base, local, CLAVES.get(p.stem, ()))
            elif remoto == base:
                nuevo = local
            else:
                print(f"{rel}: main lo cambió durante esta ejecución; se deja para la próxima")
                continue
            if nuevo is None or nuevo == remoto:
                continue
            (arbol / rel).parent.mkdir(parents=True, exist_ok=True)
            (arbol / rel).write_bytes(nuevo)
            git("add", "--", rel, cwd=arbol)
        if git("diff", "--cached", "--quiet", cwd=arbol, ok=False).returncode == 0:
            print("Nada nuevo que guardar")
            return True
        git(*AUTOR, "commit", "--quiet", "-m", mensaje, cwd=arbol)
        r = git("push", "--quiet", "origin", "HEAD:main", cwd=arbol, ok=False)
        if r.returncode == 0:
            print("Guardado en main:", git("log", "-1", "--format=%h %s", cwd=arbol).stdout.decode().strip())
            return True
        print("main avanzó o rechazó el envío:", r.stderr.decode(errors="replace").strip()[-300:])
        return False
    finally:
        git("worktree", "remove", "--force", str(arbol), ok=False)
        shutil.rmtree(tmp, ignore_errors=True)


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return 2
    for i in range(INTENTOS):
        if i:
            time.sleep(4)
        if intento(sys.argv[1], sys.argv[2:]):
            return 0
    print("::warning::No se pudo guardar en el repositorio; el sitio se publica igual con los datos de esta ejecución")
    return 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except subprocess.CalledProcessError as e:
        print("::warning::Falló git al guardar:", (e.stderr or b"").decode(errors="replace").strip()[-300:])
        sys.exit(1)
