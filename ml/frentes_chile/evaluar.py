#!/usr/bin/env python3
"""Paso 3: ¿aprendió? Compara FrontFinder original y el reentrenado contra los frentes del analista en octubre de 2026,
un mes que ninguno de los dos vio durante el ajuste.

Medidas (por objeto, sobre las líneas adelgazadas a un punto de grilla), con tolerancia de 100 y 250 km:
  POD  fracción de la línea del analista que el modelo detecta a menos de la tolerancia (probabilidad de detección)
  FAR  fracción de la línea del modelo sin frente del analista cerca (falsas alarmas)
  CSI  índice de éxito crítico, que combina ambas: 1 / (1/POD + 1/(1−FAR) − 1)
Se evalúa «cualquier frente» y además el tipo (el acierto exige la misma clase). Para comparar con justicia, a cada
modelo se le busca el umbral de probabilidad que maximiza su CSI a 250 km.
Solo cuenta el área dibujada de la carta.

Salida: evaluacion/resumen.json, evaluacion/resumen.md y láminas de 6 casos (analista · original · reentrenado).
Uso:  python evaluar.py [--pesos ruta.weights.h5]
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree
from skimage.morphology import skeletonize

sys.path.insert(0, str(Path(__file__).resolve().parent))
from comun import EVALUACION, LATS, LONS, MODELOS, MUESTRAS, cargar_frontfinder, predecir  # noqa: E402
from entrenar import separar  # noqa: E402

TIPOS = {1: "frío", 2: "cálido", 3: "estacionario", 4: "ocluido"}
UMBRALES = [0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.6]
LO, LA = np.meshgrid(LONS, LATS)


def xyz(i, j):
    la, lo = np.radians(LA[i, j]), np.radians(LO[i, j])
    return np.c_[np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)] * 6371.0


def lineas(clase, m):
    """Esqueleto por clase (dict clase → índices) dentro de la máscara."""
    out = {}
    for k in TIPOS:
        s = skeletonize((clase == k) & m)
        out[k] = np.nonzero(s)
    return out


def emparejar(ref, pred, d_km):
    """(aciertos del analista, total analista, aciertos del modelo, total modelo)."""
    ri, rj = ref
    pi, pj = pred
    if len(ri) == 0 or len(pi) == 0:
        return 0, len(ri), 0, len(pi)
    a, b = xyz(ri, rj), xyz(pi, pj)
    hit_r = cKDTree(b).query(a, distance_upper_bound=d_km)[0] < np.inf
    hit_p = cKDTree(a).query(b, distance_upper_bound=d_km)[0] < np.inf
    return int(hit_r.sum()), len(ri), int(hit_p.sum()), len(pi)


def clase_predicha(p, umbral):
    fr = p[..., 1:5]                                            # CF, WF, SF, OF (vaguadas y otras no se evalúan)
    k = fr.argmax(-1) + 1
    return np.where(fr.max(-1) >= umbral, k, 0)


def puntaje(acum):
    hr, nr, hp, np_ = acum
    pod = hr / nr if nr else np.nan
    far = 1 - hp / np_ if np_ else np.nan
    csi = 1 / (1 / pod + 1 / (1 - far) - 1) if pod > 0 and far < 1 else 0.0
    return {"POD": round(float(pod), 3), "FAR": round(float(far), 3), "CSI": round(float(csi), 3)}


def evaluar(probs, refs, mascaras, umbral):
    res = {}
    for d in (100, 250):
        todo = np.zeros(4, int)
        por = {k: np.zeros(4, int) for k in TIPOS}
        for p, y, m in zip(probs, refs, mascaras):
            c = clase_predicha(p, umbral)
            lr, lp = lineas(y, m), lineas(c, m)
            ref_all = tuple(np.concatenate([lr[k][i] for k in TIPOS]) for i in (0, 1))
            pred_all = tuple(np.concatenate([lp[k][i] for k in TIPOS]) for i in (0, 1))
            todo += emparejar(ref_all, pred_all, d)
            for k in TIPOS:
                por[k] += emparejar(lr[k], lp[k], d)
        res[f"{d}km"] = {"cualquier_frente": puntaje(todo), **{TIPOS[k]: puntaje(por[k]) for k in TIPOS}}
    return res


def lamina(nombre, y, m, pa, pb, ua, ub, ruta):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.colors import ListedColormap
    cmap = ListedColormap(["#ffffff00", "#1f6fff", "#e0242b", "#2ca02c", "#9b2fbf"])
    fig, ax = plt.subplots(1, 3, figsize=(15, 5.2), dpi=100)
    for a, campo, tit in zip(ax, (y, clase_predicha(pa, ua), clase_predicha(pb, ub)),
                             ("Analista (carta)", f"FrontFinder original (umbral {ua})", f"Reentrenado con cartas chilenas (umbral {ub})")):
        a.imshow(np.where(m, 0.92, 0.75), cmap="gray", vmin=0, vmax=1, extent=[LONS[0], LONS[-1], LATS[-1], LATS[0]])
        a.imshow(np.where(m, campo, 0), cmap=cmap, vmin=0, vmax=4, interpolation="nearest",
                 extent=[LONS[0], LONS[-1], LATS[-1], LATS[0]])
        costa = Path.home() / "meteo_naval" / "data" / "geo" / "land.json"
        if costa.exists():
            for c in _costa(costa):
                a.plot(c[:, 1], c[:, 0], color="0.35", lw=0.6)
        a.set_xlim(LONS[0], LONS[-1]); a.set_ylim(LATS[-1], LATS[0]); a.set_title(tit, fontsize=10)
    fig.suptitle(f"{nombre} · azul frío · rojo cálido · verde estacionario · morado ocluido", fontsize=11)
    fig.tight_layout(); fig.savefig(ruta); plt.close(fig)


_COSTA = None


def _costa(ruta):
    global _COSTA
    if _COSTA is None:
        d = json.loads(Path(ruta).read_text())
        out = []
        for c in d:
            for poly in c["p"]:
                for r in poly:
                    pts, i, la, lo = [], 0, 0, 0
                    while i < len(r):
                        for k in range(2):
                            v = sh = 0
                            while True:
                                b = ord(r[i]) - 63; i += 1; v |= (b & 31) << sh; sh += 5
                                if b < 32:
                                    break
                            dd = ~(v >> 1) if v & 1 else v >> 1
                            if k == 0:
                                la += dd
                            else:
                                lo += dd
                        pts.append((la / 1e6, lo / 1e6))
                    p = np.array(pts)
                    if len(p) and (p[:, 0] < -3).any() and (p[:, 1] > -125).any() and (p[:, 1] < -48).any():
                        out.append(p)
        _COSTA = out
    return _COSTA


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pesos", default=str(MODELOS / "frontfinder_chile.weights.h5"))
    ap.add_argument("--modelo", help="ruta local de v2.0.1.keras")
    ap.add_argument("--max", type=int)
    a = ap.parse_args()
    archivos = sorted(MUESTRAS.glob("20*.npz"))
    _, _, te = separar(archivos)
    if a.max:
        te = te[:a.max]
    if not te:
        sys.exit("No hay muestras de octubre para evaluar")
    datos = [np.load(f) for f in te]
    refs = [d["y"] for d in datos]
    masc = [d["m"].astype(bool) for d in datos]

    original = cargar_frontfinder(a.modelo)
    p_or = [predecir(original, d["x"]) for d in datos]
    ajustado = cargar_frontfinder(a.modelo)
    ajustado.load_weights(a.pesos)
    p_aj = [predecir(ajustado, d["x"]) for d in datos]

    salida = {"cartas_evaluadas": len(te), "periodo": "octubre 2026 (no usado en el entrenamiento)", "modelos": {}}
    for nombre, probs in (("original", p_or), ("reentrenado", p_aj)):
        barrido = {u: evaluar(probs, refs, masc, u) for u in UMBRALES}
        mejor = max(barrido, key=lambda u: barrido[u]["250km"]["cualquier_frente"]["CSI"])
        salida["modelos"][nombre] = {"umbral": mejor, **barrido[mejor],
                                     "barrido_csi_250km": {str(u): barrido[u]["250km"]["cualquier_frente"]["CSI"] for u in UMBRALES}}
        print(nombre, "umbral", mejor, json.dumps(barrido[mejor]["250km"]["cualquier_frente"]), flush=True)

    EVALUACION.mkdir(parents=True, exist_ok=True)
    (EVALUACION / "resumen.json").write_text(json.dumps(salida, ensure_ascii=False, indent=1))
    lin = [f"# ¿Aprendió? FrontFinder original vs. reentrenado · {len(te)} cartas de octubre de 2026", ""]
    for d in ("100km", "250km"):
        lin += [f"## Tolerancia {d.replace('km', ' km')}", "", "| | POD original | POD reentrenado | FAR original | FAR reentrenado | CSI original | CSI reentrenado |",
                "|---|---|---|---|---|---|---|"]
        for clave in ["cualquier_frente"] + list(TIPOS.values()):
            o, r = salida["modelos"]["original"][d][clave], salida["modelos"]["reentrenado"][d][clave]
            lin.append(f"| {clave.replace('_', ' ')} | {o['POD']} | {r['POD']} | {o['FAR']} | {r['FAR']} | {o['CSI']} | {r['CSI']} |")
        lin.append("")
    (EVALUACION / "resumen.md").write_text("\n".join(lin))
    ua, ub = salida["modelos"]["original"]["umbral"], salida["modelos"]["reentrenado"]["umbral"]
    for k in np.linspace(0, len(te) - 1, min(6, len(te))).astype(int):
        lamina(str(datos[k]["valida"]), refs[k], masc[k], p_or[k], p_aj[k], ua, ub, EVALUACION / f"caso_{te[k].stem}.png")
    print("\n".join(lin))
    print("Resultados en", EVALUACION)


if __name__ == "__main__":
    main()
