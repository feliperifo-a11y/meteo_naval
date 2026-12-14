#!/usr/bin/env python3
"""Paso 2: reentrena FrontFinder con las cartas del Servicio (aprendizaje por transferencia, «fine-tuning»).

Se parte de FrontFinder v2.0.1 (NOAA / AI2ES), que ya sabe reconocer frentes en el hemisferio norte, y se ajusta con
las cartas chilenas de 2026 para que aprenda el hemisferio sur y el criterio de los analistas.

  · Pérdida: la misma del entrenamiento original, «neighborhood Brier score» con tolerancia de 25 km (fronts.layers.losses),
    aplicada solo dentro del área dibujada de la carta. Las clases que las cartas no trazan (línea seca, vaguada,
    vaguada tropical, eje de inestabilidad) llevan peso 0, para no enseñarle a la red que nunca existen.
  · Por defecto se congela el codificador (capas «En…») y se ajustan el decodificador y las salidas, como en la
    configuración de fine-tuning de los autores. Con --todo se ajusta la red completa.
  · Separación por fecha para evaluar con honestidad: octubre queda fuera (prueba, ver evaluar.py); de enero a
    septiembre, uno de cada diez días va a validación y el resto a entrenamiento.
  · Guarda los pesos del mejor modelo (menor pérdida de validación) y un registro por época.

Uso:  python entrenar.py                     (≈ 15 a 25 épocas con parada temprana)
      python entrenar.py --epocas 2 --max 20 (prueba corta)
"""
import argparse
import csv
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from comun import LATS, MODELOS, MUESTRAS, N_CLASES, cargar_frontfinder, entrada_modelo  # noqa: E402

PESOS = [1.0, 1.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0]   # fondo, CF, WF, SF, OF, DL, TROF, TT, INST


def separar(archivos):
    tr, va, te = [], [], []
    for f in archivos:
        mes, dia = int(f.stem[4:6]), int(f.stem[6:8])
        if mes >= 10:
            te.append(f)
        elif dia % 10 == 5:
            va.append(f)
        else:
            tr.append(f)
    return tr, va, te


def cargar(f):
    z = np.load(f)
    x = entrada_modelo(z["x"])
    y = np.eye(N_CLASES, dtype=np.float32)[z["y"][::-1]]           # one-hot, reflejado igual que la entrada
    m = z["m"][::-1, :, None].astype(np.float32)
    return x, np.concatenate([y, m], -1)                         # el último canal lleva la máscara


def generador(archivos, mezclar):
    def gen():
        orden = np.random.permutation(len(archivos)) if mezclar else range(len(archivos))
        for i in orden:
            yield cargar(archivos[i])
    return gen


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--epocas", type=int, default=30)
    ap.add_argument("--lote", type=int, default=2)
    ap.add_argument("--tasa", type=float, default=1e-4)
    ap.add_argument("--todo", action="store_true", help="ajustar también el codificador")
    ap.add_argument("--max", type=int, help="usar solo N muestras de entrenamiento (prueba)")
    ap.add_argument("--modelo", help="ruta local de v2.0.1.keras (si no, se baja de Hugging Face)")
    ap.add_argument("--nombre", default="frontfinder_chile")
    a = ap.parse_args()

    import keras
    import tensorflow as tf
    from fronts.layers.losses import neighborhood_brier_score

    archivos = sorted(MUESTRAS.glob("20??????.npz")) + sorted(MUESTRAS.glob("20????????.npz"))
    archivos = sorted(set(archivos))
    tr, va, te = separar(archivos)
    if a.max:
        tr, va = tr[:a.max], va[:max(2, a.max // 5)]
    print(f"Muestras: {len(tr)} entrenamiento · {len(va)} validación · {len(te)} prueba (octubre, no se usan aquí)", flush=True)
    if not tr or not va:
        sys.exit("Faltan muestras: corre primero preparar.py")

    modelo = cargar_frontfinder(a.modelo)
    if not a.todo:
        n = 0
        for capa in modelo.layers:
            if capa.name.startswith("En"):
                capa.trainable = False
                n += 1
        print(f"Codificador congelado: {n} capas", flush=True)

    lat_nh = np.abs(LATS[::-1])                                  # filas tras reflejar: de 65,75° a 6° (como hemisferio norte)
    nbs = neighborhood_brier_score(latitudes=lat_nh, resolution_deg=0.25, tolerance_km=25.0, class_weights=PESOS)

    def perdida(y_true, y_pred):
        y, m = y_true[..., :N_CLASES], y_true[..., N_CLASES:]
        return nbs(y * m, y_pred * m)

    modelo.compile(optimizer=keras.optimizers.Adam(learning_rate=a.tasa, clipnorm=1.0), loss=perdida)

    x0, y0 = cargar(tr[0])
    firma = (tf.TensorSpec(x0.shape, tf.float32), tf.TensorSpec(y0.shape, tf.float32))
    ds_tr = tf.data.Dataset.from_generator(generador(tr, True), output_signature=firma).batch(a.lote).prefetch(2)
    ds_va = tf.data.Dataset.from_generator(generador(va, False), output_signature=firma).batch(a.lote).prefetch(2)

    MODELOS.mkdir(parents=True, exist_ok=True)
    ruta = MODELOS / f"{a.nombre}.weights.h5"                   # pesos ajustados (se cargan sobre v2.0.1)
    registro = MODELOS / f"{a.nombre}_registro.csv"
    cb = [keras.callbacks.ModelCheckpoint(str(ruta), monitor="val_loss", save_best_only=True, save_weights_only=True),
          keras.callbacks.EarlyStopping(monitor="val_loss", patience=5, restore_best_weights=True),
          keras.callbacks.ReduceLROnPlateau(monitor="val_loss", factor=0.2, patience=2, min_lr=1e-6),
          keras.callbacks.CSVLogger(str(registro))]
    t0 = time.time()
    # Referencia: pérdida de validación del modelo original, antes de ajustar nada
    base = modelo.evaluate(ds_va, verbose=0)
    print(f"Pérdida de validación del FrontFinder original: {float(np.ravel(base)[0]):.5f}", flush=True)
    modelo.fit(ds_tr, validation_data=ds_va, epochs=a.epocas, callbacks=cb, verbose=2)
    print(f"Listo en {(time.time() - t0) / 60:.0f} min · mejor modelo: {ruta}")
    with open(registro) as f:
        filas = list(csv.DictReader(f))
    if filas:
        mejor = min(filas, key=lambda r: float(r["val_loss"]))
        print(f"Mejor época {int(mejor['epoch']) + 1}: pérdida de validación {float(mejor['val_loss']):.5f} "
              f"(original {float(np.ravel(base)[0]):.5f})")


if __name__ == "__main__":
    main()
