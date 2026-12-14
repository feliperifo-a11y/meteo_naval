# Enseñarle a la IA a trazar frentes con las cartas del Servicio

Se reentrena **FrontFinder v2.0.1** (NOAA / AI2ES), la red que hoy dibuja la capa «Frentes IA» de MeteoIA, con las
cartas de superficie de 2026 trazadas por los analistas. La red ya reconoce frentes en el hemisferio norte; aquí aprende
el hemisferio sur y el criterio local.

| Qué | De dónde |
|---|---|
| Frentes del analista (lo que debe aprender) | 903 cartas digitales en color de 2026 del disco Toshiba, extraídas por color → `~/meteoia-ml/datos/frentes/etiquetas_2026/frentes_2026.json` |
| Campos meteorológicos (lo que mira) | GFS 0,25° de la corrida 6 horas antes, plazo f006: el mismo campo sobre el que se dibujó cada carta. Archivo público de NOAA en AWS, sin cuenta |
| Modelo de partida | FrontFinder v2.0.1, pesos públicos en Hugging Face |

Todo queda en `~/meteoia-ml/datos/frentes/ml/` (muestras, modelos, evaluación). Nada se publica.

## Una sola vez

```bash
bash ~/meteo_naval/ml/frentes_chile/instalar.sh
```

## Pasos

```bash
P=~/meteoia-ml/frentes-venv/bin/python
cd ~/meteo_naval/ml/frentes_chile
$P preparar.py          # 1. baja el GFS de cada carta y arma las muestras (≈ 1 a 2 h, retoma si se corta)
$P entrenar.py          # 2. reentrena (varias horas en el M1; conviene dejarlo de noche)
$P evaluar.py           # 3. compara original vs. reentrenado en octubre, que no se usa para entrenar
```

Para una prueba corta antes de lo largo: `$P preparar.py --max 20`, `$P entrenar.py --epocas 2 --max 15`, `$P evaluar.py --max 5`.

## Cómo se separan los datos

- **Entrenamiento:** enero a septiembre, salvo los días 5, 15 y 25.
- **Validación:** los días 5, 15 y 25 de enero a septiembre (elige la mejor época y detiene el entrenamiento a tiempo).
- **Prueba:** octubre completo. Ningún modelo lo ve antes de `evaluar.py`, así que su resultado es una medida honesta.

## Detalles del método

- Entrada de 27 canales, en el orden del entrenamiento original: θe, u, v y q en 1000, 925, 850, 700, 500 y 300 hPa;
  viento a 10 m y geopotencial de superficie (recortado al rango que vio la red, porque los Andes lo superan).
- Hemisferio sur: la grilla se refleja respecto del ecuador (y se invierte el viento meridional), como al usar la red en MeteoIA.
- Pérdida: «neighborhood Brier score» con tolerancia de 25 km, la misma de los autores, solo dentro del área dibujada de
  la carta. Las clases que las cartas no traen (línea seca, vaguada, vaguada tropical, inestabilidad) tienen peso 0.
- Se congela el codificador y se ajusta el resto, como en la configuración de fine-tuning de los autores (`--todo` ajusta todo).
- Evaluación por objetos a 100 y 250 km: POD, FAR y CSI, para cualquier frente y por tipo, con el mejor umbral de cada modelo.

## Limitaciones conocidas

- Un año de cartas (2026) y un solo analista por turno: la red aprende ese criterio, con sus variaciones.
- Casi no hay frentes estacionarios en las cartas digitales: esa clase no mejorará.
- Las 10 cartas de `revisar_encuadre.txt` quedan fuera hasta revisarlas.
