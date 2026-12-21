# SWAN · piloto bahía de Valparaíso

Oleaje SWAN anidado en NOAA GFS-Wave (WAVEWATCH III 0,25°) y forzado con el viento del WRF propio (d02, 3 km).
Piloto en desarrollo: **no forma parte del flujo de producción** (`actualizar.yml`, portada, WRF) hasta que se apruebe la validación.

| Etapa | Estado |
|---|---|
| 1. Compilación | Lista (2026-12-17) |
| 2. Mallas y batimetría | Lista, pendiente de aprobación (2026-12-19) |
| 3. Borde espectral desde particiones GFS-Wave | Lista; parámetros aprobados por Felipe (2026-12-19) |
| 4. Viento WRF → SWAN | Lista, pendiente de revisión (2026-12-19) |
| 5. Corrida 72 h | Programada a diario (launchd `cl.meteoia.swan`, aprobado 2026-12-19) |
| 6. Salidas (malla, puntos, Leaflet, escala Armada) | Lista, pendiente de revisión (2026-12-19) |
| 7. Validación | Preliminar (2026-12-19): coherente mar afuera; costa y bahía sin mediciones |
| 8. Integración en Desarrollo / WRF + IA | Capa «Oleaje SWAN» publicada en Desarrollo como piloto en validación (pedido de Felipe, 2026-12-19). Alimentación de wrf_ia.py: pendiente de validación |

## Dónde está cada cosa

- Código: este directorio (`scripts/swan/`), en el worktree `~/wrf/meteo_naval_swan`, rama local `swan`.
  No se trabaja en `~/wrf/meteo_naval` porque `paso5_publicar.sh` hace `git reset --hard` ahí.
- Trabajo (fuera del repositorio): `~/wrf/swan/` (variable `SWAN_RAIZ`)
  - `src/` fuentes y compilaciones · `bin/` ejecutables · `batimetria/` · `mallas/` · `borde/` · `viento/`
    · `corridas/` · `logs/` · `pruebas/` · `venv/` (Python 3.9 propio, para no tocar `~/wrf/venv` de producción)

## 1. Compilación

```bash
bash scripts/swan/compilar_swan.sh
```

- SWAN 41.51 (cabecera de salida: 41.51AB), fuente oficial TU Delft
  (<https://swanmodel.sourceforge.io/download/download.htm>), verificada por SHA-256.
- gfortran 16.2 (Homebrew) + OpenMPI 5.0.11, salida NetCDF (netcdf-fortran de Homebrew), `-O2`.
- Deja `bin/swan_mpi.exe` (producción) y `bin/swan_omp.exe`. Compila en ~50 s.
- Correcciones al paquete oficial que hace el script: (a) con `NETCDFROOT` activo, `macros.inc` define variables
  recursivas (`X = $(X) …`) que GNU make rechaza: se cambian a `+=`; (b) `swanrun` busca `swan.exe` en el PATH,
  así que los ejecutables se llaman directamente.
- Prueba: casos oficiales *shoal* (a21sho01, a21sho03) y *refrac* (a11refr) con MPI (4 procesos) y OpenMP (4 hilos).
  Diferencia máxima contra las tablas de referencia del paquete (hechas con 41.10): 0,0006 m en Hs.

## 2. Mallas y batimetría

```bash
~/wrf/swan/venv/bin/python scripts/swan/mallas.py                 # regional y valparaiso
~/wrf/swan/venv/bin/python scripts/swan/mallas.py regional:0.05   # variante de resolución (pruebas)
~/wrf/swan/venv/bin/python scripts/swan/prueba_costo.py regional valparaiso/2 --np 4,8
```

Configuración en `dominios.json`. Cada malla deja `batimetria/<dominio>.bot`, `mallas/<dominio>_cgrid.swn`
(líneas CGRID/INPGRID/READINP), `mallas/<dominio>.json` y un mapa de control `mallas/<dominio>.png`.

### Proyección

Coordenadas **esféricas WGS84** (`COORDINATES SPHERICAL CCM` de SWAN) en las dos mallas:

- GFS-Wave y el recorte GEBCO vienen en latitud/longitud: el borde espectral y la batimetría se leen sin reproyectar.
- El WRF (Lambert) se interpola una sola vez a la malla lat/lon de SWAN (etapa 4).
- Regional y anidada en el mismo sistema: el anidamiento (`NESTOUT` → `BOUN NEST`) no necesita transformar coordenadas.
- Distorsión aceptable: entre 31° S y 35° S el ancho E-O de una celda cambia 4,5 % (cos 31° / cos 35°).
  En la malla de Valparaíso (0,3°) la variación es despreciable.

### Malla regional · costa central

| | |
|---|---|
| Límites | 75,0° W – 71,2° W · 35,0° S – 31,0° S |
| Paso | nominal 0,03°; efectivo 0,029921° × 0,030075° (3,8° / 127 y 4,0° / 133) ≈ 2,8 × 3,3 km · 128 × 134 nodos, 14 782 de mar |
| Batimetría | GEBCO_2026, promedio de las celdas de 15" que caen en cada celda |

**Corrección 2026-12-19 (etapa 4).** `mallas.py` usaba el paso nominal en la grilla de fondo, pero SWAN define
CGRID por su largo: 3,8° en 127 mallas da 0,029921°, no 0,03°. Los nodos de cálculo quedaban hasta 0,01°
(~1 km) corridos respecto del fondo y del viento. Ahora el paso se ajusta para que la malla termine exacto en los
límites, y fondo, viento y CGRID comparten nodos. Las mallas se regeneraron. La tabla de costo no cambia (mismo
número de nodos).

Justificación de los límites:

- **Oeste 75,0° W**: dentro del interior del nido WRF d02 (su borde útil, descontando 5 celdas de relajación,
  está entre 75,08° W y 75,22° W entre 31° y 36° S). Así todo el dominio SWAN tiene viento de 3 km.
  Queda ~315 km mar adentro de Valparaíso, con 3 730–4 680 m de profundidad en todo el borde: el espectro de
  GFS-Wave entra en agua profunda, sin efectos de fondo que GFS-Wave no resuelva.
- **Norte 31,0° S y sur 35,0° S**: Valparaíso queda a ~220 km de cada borde lateral, para que los errores
  del borde (GFS-Wave a 0,25°) no lleguen a la bahía como frente artificial.
- **Este 71,2° W**: tierra en toda la latitud del dominio; solo asegura que la costa quede adentro.
- GFS-Wave (0,25°) aporta ~16 puntos en cada borde lateral y 17 en el borde oeste.

### Malla anidada · bahía de Valparaíso

| | |
|---|---|
| Límites | 71,82° W – 71,50° W · 33,12° S – 32,82° S |
| Paso | nominal 0,003°; efectivo 0,0029907° × 0,003° ≈ 280 m × 333 m · 108 × 101 nodos, 8 098 de mar (provisional, ver costo) |
| Batimetría | GEBCO_2026, interpolación bilineal |

- Cubre de Punta Curaumilla a Concón, con la boya SHOA Concón (32,864° S; 71,659° W) y la posición de la bahía
  de Valparaíso que usa WRF + IA (33,030° S; 71,625° W).
- Borde oeste a 71,82° W, en 153–1 500 m de profundidad (mediana 538 m): el mar de fondo entra desde la malla
  regional antes de sentir el fondo.
- **Limitación**: GEBCO tiene 15" (≈ 390 × 460 m a esta latitud). Bajo ~450 m la malla solo interpola GEBCO
  y la costa sale escalonada. La resolución real de 200–300 m llega con la batimetría de cartas SHOA.

### Batimetría

- GEBCO_2026 Grid (15"), bajado por OPeNDAP desde CEDA/BODC
  (`https://dap.ceda.ac.uk/thredds/dodsC/bodc/gebco/global/gebco_2026/ice_surface_elevation/netcdf/GEBCO_2026.nc`),
  recorte 75,2–71,0° W / 35,2–30,8° S en `batimetria/gebco_2026_costa_central.nc` (se baja una vez).
  Variable `elevation` (m, *height_above_mean_sea_level*: referida al nivel medio del mar).
- Cita: GEBCO Bathymetric Compilation Group 2026, *The GEBCO_2026 Grid*, doi:10.5285/4f68d5c7-45eb-f999-e063-7086abc036fa.
  Dominio público; GEBCO indica que no debe usarse para navegación.
- **Cambio a cartas SHOA**: `mallas.py` ya tiene `leer_shoa()`. Basta dejar el archivo en
  `batimetria/shoa_valparaiso.xyz` y cambiar `"batimetria": "shoa"` en `dominios.json`. Donde haya datos SHOA
  reemplazan a GEBCO; fuera de ellos se usa GEBCO. El formato (columnas lon lat profundidad, WGS84) es un
  **supuesto** hasta ver los archivos. Ojo con el datum: las cartas SHOA vienen referidas al nivel de reducción
  de sondas y GEBCO al nivel medio del mar; al combinarlas hay que llevarlas al mismo nivel.

### Espectro

36 direcciones (10°) y frecuencias de 0,035 a 1,0 Hz con Δf/f ≈ 0,1 (35 bandas), según las recomendaciones
del manual de SWAN 41.51.

### Costo de cómputo

`prueba_costo.py`: 6 h no estacionarias con viento uniforme y borde TPAR fijo (solo para medir tiempo), extrapoladas
a 72 h. Mac mini M6, MPI, máquina libre (sin WRF). Pruebas del 2026-12-17 (regional) y 2026-12-19 (Valparaíso).

| Malla | Paso | Nodos de mar | Δt | Esquema | 72 h, 4 núcleos | 72 h, 8 núcleos |
|---|---|---|---|---|---|---|
| Regional | 0,05° (4,7 km) | 5 359 | 10 min | S&L | 1,4 min | 1,3 min |
| **Regional** | **0,03° (2,8 km)** | 14 740 | 10 min | S&L | **3,9 min** | 3,5 min |
| Regional | 0,02° (1,9 km) | 33 126 | 10 min | S&L | 9,3 min | 8,1 min |
| Valparaíso | 0,0045° (420 m) | 3 627 | 5 min | BSBT | 1,7 min | — |
| Valparaíso | 0,0045° (420 m) | 3 627 | 2 min | S&L | 5,8 min | — |
| **Valparaíso** | **0,003° (280 m)** | 8 069 | **5 min** | **BSBT** | **3,9 min** | — |
| Valparaíso | 0,003° (280 m) | 8 069 | 1 min | S&L | 26,3 min | — |

- 8 núcleos casi no mejora sobre 4: la corrida usa 4 y deja núcleos libres.
- En la malla fina, el esquema de orden superior S&L no corre con CFL > 10 (SWAN lo rechaza). La banda más baja
  (0,035 Hz, cg ≈ 22 m/s en 1 500 m de agua) lo exige: 280 m necesita Δt ≤ 1 min y 420 m Δt ≤ 2 min.
  Con 420 m / 3 min y 280 m / 2 min SWAN aborta.
- **Elegido (provisional, hasta la validación)**: regional 0,03° con S&L y Δt 10 min; Valparaíso 280 m con
  `PROP BSBT` y Δt 5 min, ~8 min en total para 72 h. BSBT es de primer orden y más difusivo, pero en una malla
  de ~30 km la distancia de propagación es corta; es la opción que propone el mismo mensaje de SWAN para
  dominios pequeños. En la validación se comparará contra 280 m S&L Δt 1 min (26 min) para medir si la
  difusión cambia Hs en la bahía.
- 280 m y no 420 m aunque GEBCO no resuelva más de ~450 m: la malla queda lista para las cartas SHOA sin rehacer
  el anidamiento, y el costo extra es de 2 min.
- **Ninguna corrida SWAN se lanza mientras corre el WRF diario** (`prueba_costo.py` lo verifica y corta cada
  corrida a los 15 min). El 2026-12-17 una prueba abortada con 8 procesos quedó colgada y atrasó el WRF ~4 h.

## 3. Borde espectral desde las particiones de GFS-Wave

```bash
~/wrf/swan/venv/bin/python scripts/swan/borde_gfswave.py 2026121900     # sin ciclo: el 00 UTC de hoy
```

- Descarga de NOMADS (`filter_gfswave.pl`) solo el recorte de la malla regional ±0,25° y las variables HTSGW,
  WVHGT/WVPER/WVDIR y SWELL/SWPER/SWDIR 1..3, de 0 a 72 h cada 3 h: ~10 KB por plazo, ~2 min en total.
- **Qué trae cada campo** (verificado en el código de WAVEWATCH III, `model/src/ww3_grib.F90`, rama develop):
  WVPER y SWPER se llaman «mean period» en el GRIB2 pero contienen el **período pico** de la partición (PTP);
  WVDIR y SWDIR son la **dirección media** de la partición (PDIR), náutica de procedencia. La partición 0 es el
  mar de viento y las 1..3 los mares de fondo.
- Los lados oeste (75,0° W), norte (31,0° S) y sur (35,0° S) de la malla regional caen sobre líneas de la grilla de
  0,25°, así que cada punto del borde es un punto de GFS-Wave: no se interpolan particiones entre puntos
  (la partición 1 de un punto no tiene por qué ser la misma ola que la partición 1 del vecino).
  43 puntos de mar (17 oeste, 16 norte, 16 sur, menos los que GFS-Wave marca como tierra).
- En cada punto y plazo, cada partición se convierte en un espectro:
  - Frecuencia: JONSWAP con su período pico; σ = 0,07 / 0,09.
  - Dirección: tipo Mitsuyasu, cos^(2s)((θ − θm)/2), con s = smax·(f/fp)^5 bajo el pico y smax·(f/fp)^−2,5 sobre él
    (Mitsuyasu et al., 1975).
  - Se normaliza numéricamente en la misma malla espectral de SWAN (36 direcciones, 36 frecuencias de 0,035 a
    0,986 Hz), así que su varianza discreta es exactamente Hs²/16.
  Las particiones se suman y se escribe un archivo SPEC2D por punto (`borde/<ciclo>/<lado>_<nn>.sp2`)
  y las líneas `BOUNDSPEC SIDE … VARIABLE FILE` en `borde/<ciclo>/boundspec.swn`.

| Parámetro | Mar de viento | Mar de fondo | Fuente |
|---|---|---|---|
| γ JONSWAP | 3,3 | 3,3 | Hasselmann et al. (1973). Para mar de fondo es **supuesto**: GFS-Wave no entrega el ancho espectral de la partición. |
| smax | 10 | 75 | Goda y Suzuki (1975), Goda (1985): 10 mar de viento; 25 mar de fondo con corta distancia de decaimiento; 75 con larga. Se usa 75 para los tres mares de fondo (aprobado por Felipe, 2026-12-19). |

### Verificación del Hs (ciclo 2026121900, 43 puntos × 25 plazos = 1 075 casos)

| Comparación | Resultado |
|---|---|
| Hs integrado del espectro vs √(Σ Hs² de las particiones) | idéntico (diferencia máx. 0,000 m): la construcción conserva la energía de cada partición |
| Hs integrado vs HTSGW de GFS-Wave | sesgo −0,048 m (−3,1 %), RMSE 0,062 m, máx. −0,18 m (11 %), p95 8,3 % |
| SWAN, una celda adentro del borde, vs espectro de entrada (corrida de 24 h sin viento) | primeras 6 h: < 0,01 m; después baja ~0,05–0,08 m porque sin viento el mar de viento se disipa |

- El faltante contra HTSGW aparece en los 1 074 casos con tres mares de fondo (no en el único caso con dos):
  WW3 encontró más de cuatro sistemas y el GRIB solo publica tres mares de fondo. La energía de los
  sistemas restantes equivale en promedio a una ola de 0,34 m.
- Ningún período pico quedó bajo la frecuencia mínima de la malla (Tp > 28,6 s).
- La prueba en SWAN (`pruebas/borde/`) se hizo con `OFF QUAD`: SWAN rechaza cuadrupletes con viento nulo.
  La corrida real tendrá viento.

## 4. Viento WRF → SWAN

`viento_swan.py [AAAAMMDDHH]` (por defecto el último WRF completo en `~/wrf/corridas`) escribe en
`~/wrf/swan/viento/<ciclo>/`:

- `viento.dat`: 73 horas seguidas (0–72 h); en cada hora U y luego V a 10 m (m/s), filas de sur a norte (IDLA=3),
  en los nodos de la malla regional. Un solo archivo porque SWAN corta a ~36 caracteres los nombres listados
  en un archivo `SERIES`.
- `inpgrid.swn`: líneas `INPGRID WIND ... NONSTATIONARY ... 1 HR` y `READINP WIND` para el INPUT.
- `meta.json`: fuente de cada hora («WRF d02» o «GFS 0,25 (sin WRF)»), velocidades y verificación.

La anidada de Valparaíso usa el mismo archivo: SWAN interpola el viento de 3 km a su malla.

| Horas | Fuente | Tratamiento |
|---|---|---|
| 0–48 | WRF d02 (3 km), `wrfout_d02_*` horarios del ciclo | U10/V10 rotados a ejes terrestres con SINALPHA/COSALPHA (U = u·cosα − v·senα; V = v·cosα + u·senα; rotación local ±1,6°). Interpolación bilineal en el plano Lambert de WRF (lat₁ −22°, lat₂ −50°, lon −73°, Tierra esférica de 6 370 km). La proyección reproduce las coordenadas de WRF con error < 3,2 m. |
| 49–72 | GFS 0,25°, UGRD/VGRD 10 m horarios, mismo ciclo, NOMADS `filter_gfs_0p25.pl` | Interpolación bilineal en lat/lon. Marcado «sin WRF» (decisión aprobada). La cadena WRF solo baja GFS hasta f048, así que estas horas se bajan aparte (~1 MB en total, ~40 s). |

Verificación (ciclo 2026121900):

| Comparación | Resultado |
|---|---|
| Interpolado vs punto WRF más cercano (605 puntos de mar, distancia máx. 2 km) | diferencia vectorial media 0,03–0,05 m/s, p95 0,10–0,13 m/s |
| Velocidad antes y después de la rotación | idéntica (la rotación solo cambia la dirección) |
| WRF vs GFS a las 6 h y 24 h (independiente; viento > 4 m/s) | dirección: mediana de diferencia −0,8° y 3,3°; velocidad +0,2 y +0,4 m/s |
| Empalme en la hora 48 (GFS − WRF) | sesgo de velocidad +0,25 m/s, RMSE 1,2 m/s, diferencia vectorial media 1,4 m/s (p95 2,4) |
| Viento leído por SWAN vs archivo | máx. 0,002 m/s |

### Prueba SWAN regional 72 h (viento + borde, física completa)

`pruebas/viento/`: GEN3 (con cuadrupletes), fricción JONSWAP 0,038, rompiente, S&L, Δt 10 min, 4 procesos MPI,
arranque en cero. **237 s** para las 72 h. Escribe también el borde espectral horario de la anidada (`NESTOUT`).

- Los avisos «diferencia de Hs en el borde ≥ 10 %» solo aparecen las primeras 5 h (arranque en cero).
- Con `INIT ZERO` el mar de fondo tarda ~12 h en cruzar los ~300 km hasta la costa: a las 12 h la boya Concón
  marca 1,0 m contra 1,6 m de GFS-Wave. **La corrida operacional necesita arranque en caliente** (`HOTFILE` del
  ciclo anterior a las +24 h); queda para la etapa 5.
- Entre las 24 y 72 h, cerca de la costa SWAN da 0,1–0,7 m más que GFS-Wave (San Antonio es el caso mayor). Puede
  deberse al viento WRF costero o a que GFS-Wave a 0,25° no resuelve la costa. Se juzga en la validación, no aquí.

**Corrección del borde (encontrada en esta prueba).** SWAN mide la distancia `[len]` de `BOUNDSPEC SIDE ... VARIABLE`
desde el **primer punto de mar** del lado, no desde la esquina (`swanpre2.ftn`). En el lado norte la esquina este
es tierra, así que todos los espectros quedaban corridos ~0,45° y SWAN descartaba el último («Length of segment
short, boundary values ignored»). `borde_gfswave.py` ahora resta ese desfase (`origen_lado`). El aviso desapareció.

## 5. Corrida de pronóstico 72 h

```bash
~/wrf/meteo_naval_swan/scripts/swan/correr_swan.sh            # último WRF completo
~/wrf/meteo_naval_swan/scripts/swan/correr_swan.sh 2026121900 # ciclo dado
```

Pasos: (1) borde GFS-Wave, (2) viento WRF/GFS, (3) SWAN regional, (4) SWAN Valparaíso, (5) salidas (etapa 6). `armar_swan.py` arma
cada INPUT en `~/wrf/swan/corridas/<ciclo>/<dominio>/`. Log en `~/wrf/swan/logs/swan_<ciclo>.log`.

| | Regional | Valparaíso |
|---|---|---|
| Borde | espectral GFS-Wave (etapa 3) | `BOUN NEST` desde la regional (`NESTOUT` cada 30 min) |
| Propagación | S&L, Δt 10 min | `PROP BSBT`, Δt 5 min |
| Física | `GEN3 WESTH`, cuadrupletes, `FRIC JONSWAP CONSTANT 0.038`, `BREA CONSTANT` | ídem + `TRIAD` |
| Salidas | `regional.nc`, `puntos.tbl` cada 1 h: Hs, Tps, Tm01, Dir, Hswell, viento, profundidad | `valparaiso.nc`, `puntos.tbl` |

- `GEN3` sin opción en SWAN 41.51 es `WESTH` (Yan 1987 + van der Westhuysen et al. 2007), verificado en
  `swanpre1.ftn`. Se escribe explícito. Fricción 0,038 m²/s³: Zijlema et al. (2012). Rompiente: Battjes y
  Janssen (1978), α = 1, γ = 0,73 (valores por omisión de SWAN).
- **Arranque en caliente**: cada corrida guarda el estado a las +24 h (`HOTFILE`, binario, un archivo por proceso)
  en `~/wrf/swan/hot/<dominio>_<AAAAMMDDHH>`. El ciclo siguiente parte de ahí (`INIT HOTSTART MULTIPLE`). Si falta, arranca en
  cero y el log lo dice. Se guardan los dos instantes más recientes por dominio (~265 MB).
- **Resguardos**: no corre si el WRF diario corre (lo revisa antes de cada SWAN). Usa un candado contra dos
  instancias, un tope de 15 min por SWAN con kill del grupo de procesos, y 4 procesos MPI. Este número es fijo:
  los hotfiles solo se leen con la misma descomposición.
- Salida: 0 bien · 2 WRF corriendo u otra instancia · 3 faltan datos · 4 falló SWAN · 5 tope de tiempo.

Corridas de prueba (2026-12-19):

| Ciclo | Arranque | Borde | Viento | Regional | Valparaíso | Total |
|---|---|---|---|---|---|---|
| 2026121800 | frío | 113 s (descarga) | 42 s | 240 s | 236 s | 631 s |
| 2026121900 | caliente desde el 18 | 1 s (GRIB ya bajados) | 1 s | 241 s | 236 s | 478 s |

En operación, con descargas, son ~10–11 min. Revisión:

- Arranque en caliente: Hs en Concón a las 0 h del ciclo 19 = 1,69 m, igual al ciclo 18 a +24 h. Sin avisos de
  borde, que con arranque en frío duraban 5 h.
- Concón (146 m de agua, expuesta): la anidada y la regional coinciden (diferencias ≤ 0,01 m).
- Bahía de Valparaíso, punto WRF + IA (50 m): la anidada da 0,15–0,33 m con dirección ~320–345° (oleaje que
  entra refractado desde el norte). La regional da 0,4–0,8 m porque a 3 km no resuelve el abrigo de Punta Ángeles. Esta es la
  razón de ser de la malla fina. Se valida en la etapa 7.
- Disco: ~117 MB por ciclo (corridas) + 265 MB de hotfiles. **Pendiente**: definir cuánto se guarda de
  `corridas/` (por ahora no se borra nada).
- **Pendiente**: programarlo después del WRF Chile + Antártica. Es configuración persistente; se pide aparte.

## 6. Salidas para MeteoIA

`salidas_swan.py <ciclo>` (paso 5 de `correr_swan.sh`, < 1 s) escribe en `~/wrf/swan/salidas/<ciclo>/`:

- `regional/` y `valparaiso/`: `indice.json` + `fFFF.bin` (0–72 h, horario), **el mismo formato que la capa
  WW3 de Desarrollo** (`scripts/ww3.py`, `build/ww3.js`). Un byte por valor, campos consecutivos, filas de norte
  a sur, 255 = sin dato. El índice agrega la fuente del viento de cada plazo («WRF d02» o «GFS 0,25 (sin WRF)»),
  la fuente y la batimetría (GEBCO, no apta para navegación) y la escala Armada.
- `puntos.json`: series horarias con Hs, estado del mar (escala Armada), Tp, Tm01, dirección, Hs de mar de
  viento y de fondo, período y dirección del mar de fondo principal, y viento (kt) con su fuente. Puntos:
  Los Vilos, Quintero, Valparaíso y San Antonio (`IA_POS` de `build/ia_comun.js`), más las boyas SHOA Concón y
  San Antonio. Cada punto usa la malla más fina que lo contiene y el nodo de mar más cercano; se informan el nodo,
  la distancia (0,1–1,1 km) y la profundidad.

| Campo | Origen en SWAN | Codificación |
|---|---|---|
| hs | HSIGN | 0,05 m (para no confundir los límites 0,5 / 1,25 / 2,5 de la escala) |
| tp | TPS (período pico suavizado) | 0,1 s |
| tm | TM01 | 0,1 s |
| dm | DIR (dirección media de procedencia) | 2° |
| hw | particiones con fracción de viento ≥ 0,333 | 0,05 m |
| hsw | demás particiones | 0,05 m |
| tsw, dsw | partición de mar de fondo más alta (PTRTP, PTDIR) | 0,1 s · 2° |

**Mar de viento y mar de fondo.** SWAN 41.51 particiona el espectro con el mismo método de cuencas de
WAVEWATCH III (`SwanSpectPart.ftn`, umbral de fracción de viento 0,333). Es el mismo criterio de las particiones
de GFS-Wave que alimentan el borde. Se piden la partición 1 + 3 (`QUANTITY PTHSIGN NOSWLL=3`, como el GRIB de
GFS-Wave). SWAN no permite estas variables en NetCDF (no tienen nombre CF), así que van a `particion.mat`. Las 4
particiones suman en energía ~2,3 % más que HSIGN (p5–p95 0,99–1,02 en Hs). Por eso hw y hsw se escalan para
que hw² + hsw² = Hs², y la altura total publicada es siempre HSIGN. La separación de `HSWELL` con corte fijo en
0,1 Hz se dejó de usar.

Verificación (ciclo 2026121900):

| Comparación | Resultado |
|---|---|
| Binario decodificado vs NetCDF de SWAN | máx. 0,025 m (media cuantización) |
| hw² + hsw² vs Hs² | máx. 0,057 m (cuantización) |
| Mar afuera vs GFS-Wave (3 puntos × 4 plazos) | Hs ±0,2 m; período y dirección del mar de fondo coinciden en la mayoría |

- Sensibilidad conocida: con viento WRF más intenso que el GFS, un mar de ~9 s puede quedar como mar de viento
  en SWAN y como mar de fondo en GFS-Wave. El criterio es el mismo, pero el viento no.
- Vista previa local, no publicada (`~/Desktop/Claude/swan_vista_previa.html`, plazos cada 3 h): carga los datos
  con el código de `build/ww3.js` sin cambios de fondo. Orientación, costa, animación y ficha correctas; consola sin errores.
- Tamaño por ciclo: regional 10,0 MB + Valparaíso 6,4 MB (73 plazos). **Decisión pendiente para la etapa 8**:
  como las salidas del M6 se suben al repositorio, conviene publicar cada 3 h (~5,5 MB) o solo la anidada cada
  hora.
- Para la etapa 8 la capa necesitará un JS propio (derivado de `ww3.js`). Debe mostrar la fuente correcta y el
  estado Armada en la ficha, rotular las horas «sin WRF», usar la celda real en vez de «0,5°» y una escala de
  color más fina para la bahía (0–3 m).

## Supuestos (sin fuente propia; revisar)

| Supuesto | Dónde | Comentario |
|---|---|---|
| Profundidad mínima 0,5 m: menos que eso es tierra | `dominios.json` | Evita celdas secas sin marea. Revisar con SHOA. |
| Nivel del mar fijo en 0 (sin marea astronómica ni meteorológica) | corrida | GEBCO al nivel medio del mar. |
| Formato XYZ y datum de las cartas SHOA | `mallas.py: leer_shoa()` | Hasta recibir los archivos. |
| Profundidad de la boya Concón: GEBCO da 146 m en su celda | — | Verificar con la ficha de fondeo SHOA. |
| γ = 3,3 para mar de fondo | `dominios.json` → borde | Sin dato de ancho espectral por partición. |
| smax = 75 para los tres mares de fondo | `dominios.json` → borde | Aprobado por Felipe 2026-12-19 (alternativa 25 si la validación lo pide). |
| Viento GFS 0,25° entre 48 y 72 h (el WRF corre 48 h) | etapa 4 | Decidido con Felipe; se marcará "sin WRF" en las salidas. |

## 7. Validación (preliminar)

`validar_swan.py <ciclos>` → `~/wrf/swan/validacion/<fecha>/` (`resultados.json`, pares, gráficos,
`informe.md`). Fuentes: altímetros de NOAA CoastWatch / LSA (`validacion/altimetria/<misión>_<AAAAMMDD>.nc`,
procesado RADS, descarga anónima; aprobada por Felipe 2026-12-19) y GFS-Wave sin anidar.

Resultado (ciclos 17–19 dic): mar afuera SWAN − GFS-Wave +0,03 m (RMSE 0,07). Contra altímetros (31 pares,
Sentinel-3B): SWAN +0,04 / 0,14 m, GFS-Wave +0,01 / 0,11 m. Costa expuesta SWAN +0,29 m sobre GFS-Wave; bahía
−0,91 m. Esas dos diferencias no se pueden verificar sin mediciones. Detalle en el informe.

Hallazgos:
- **Arranque en frío**: subestima hasta ~24 h (−0,3 a −0,5 m a +14,5 h). `validar_swan.py` excluye 24 h.
- **Error corregido en `correr_swan.sh`**: la limpieza de hotfiles conservaba los dos más recientes por nombre;
  al correr un ciclo viejo borraba el estado que acababa de escribir. Ahora ordena por fecha de archivo.
- Supuestos de la comparación: 10 km de distancia mínima a la costa y superobservaciones de 25 km.

**Sensibilidad numérica (bahía, ciclo 19):** S&L con 1 min contra BSBT con 5 min: RMSE 0,03 m en la bahía, 0,01 m en el punto IA
de Valparaíso, costo 1554 s contra 236 s. Se mantiene BSBT con 5 min.

## Validación: falta de mediciones

`data/evaluacion/boyas_obs.jsonl` nunca se creó: `www.shoa.cl/boyas/` responde 403 a cualquier cliente
automático (desde GitHub Actions y desde el Mac mini). Sin otra vía de acceso a las mediciones de Concón y
San Antonio, la etapa 7 solo podrá comparar contra GFS-Wave sin anidar (`data/evaluacion/mos_ww3.jsonl`).

## Operación diaria (desde 2026-12-19)

| Tarea | Agente launchd | Cuándo | Qué hace | Registro |
|---|---|---|---|---|
| Corrida y publicación SWAN | `cl.meteoia.swan` → `diario_swan.sh` | Cada 30 min, prioridad baja (nice 10) | Espera a que no haya ningún proceso WRF (incluidas pruebas) ni `pronostico_diario.sh`; toma el último ciclo con `wrfout_d02` a +48 h; corre `correr_swan.sh` (máx. 2 intentos por ciclo) y `publicar_swan.sh`; aplica la retención | `~/wrf/swan/logs/diario.log`, `swan_<ciclo>.log`, `publicar.log` |
| Altimetría y validación | `cl.meteoia.altimetria` → `archivar_altimetria.py` | 13:00 hora local | Baja los archivos que falten de los últimos 10 días (8 misiones, CoastWatch) y corre `validar_swan.py` con los ciclos de los últimos 30 días | `~/wrf/swan/logs/altimetria.log`, `~/wrf/swan/validacion/<fecha>/` |

Con el WRF diario a las 02:00 terminando cerca de las 07:45, SWAN queda publicado alrededor de las 08:10 (hora de Chile).

**Publicación.** `publicar_swan.sh` copia los plazos cada 3 h (25 por malla, ~5,6 MB) a `data/nubes_mia/swan/` en un clon propio
(`~/wrf/swan/repo`), hace commit y push a `main` con el token del Llavero (`~/wrf/scripts/askpass_meteo`), igual que `paso5_publicar.sh`.
No toca el clon de producción `~/wrf/meteo_naval`. Se usa `data/nubes_mia/` porque el workflow ya sirve esa carpeta entera.
La capa está en `build/swan.js` y se carga desde `build/plantilla.html` (Desarrollo).

**Retención** (solo archivos del piloto): `corridas/<ciclo>` completas 3 días; después se borran `particion.mat`, `nest_*.sp2` y PRINT y
quedan los `.nc` hasta 60 días. `viento.dat` 3 días. `borde/`, `salidas/`, `viento/gfs/` 60 días. Hotfiles: los 2 más recientes por malla.
Altimetría: sin borrado (~3,7 MB por día).

Para pausar: `launchctl bootout gui/$(id -u)/cl.meteoia.swan` (o `.altimetria`). Para reanudar: `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/cl.meteoia.swan.plist`.

## Horizonte de 10 días (desde 2026-12-19, decisión de Felipe)

`correr_swan.sh` corre 240 h por omisión (`HORAS=240`; con `HORAS=72` vuelve al horizonte anterior).

| Plazo | Viento | Borde | Publicación | Rótulo en la capa |
|---|---|---|---|---|
| 0–48 h | WRF d02 3 km | GFS-Wave cada 3 h | cada 3 h | — |
| 49–120 h | GFS 0,25° horario | GFS-Wave cada 3 h | cada 3 h | «sin WRF» |
| 121–240 h | GFS 0,25° cada 3 h, interpolado linealmente a 1 h | GFS-Wave cada 3 h | cada 12 h | «sin WRF» y «tendencia, baja confianza» |

Por qué se rotulan como tendencia los días 6–10: el viento es solo GFS y su error a ese plazo domina; el detalle de 300 m de
la bahía no agrega información confiable. `HORAS_DETALLE = 120` en `salidas_swan.py` marca cada plazo posterior con
`"tendencia": true` en el índice. La validación con altímetros sigue usando 0–72 h para comparar ciclos entre sí.

Publicación: 41 + 10 plazos por malla, ~12 MB por ciclo en el historial de git (~4,4 GB al año; medido 2026-12-19). Tope de tiempo por malla: 40 min.

## Talcahuano · bahía de Concepción (desde 2026-12-20, piloto sin publicar)

Pedido de Felipe 2026-12-20: «lo más simple posible y con menos gasto de espacio o memoria». Mismo flujo y mismas
salidas que Valparaíso, con dos mallas en vez de tres niveles:

| Malla | Extensión | Paso | Nodos (mar) | Borde | Propagación |
|---|---|---|---|---|---|
| `talcahuano` (exterior) | 36,9946–36,4484°S · 73,4437–72,7637°W | 0,0056° × 0,0045° ≈ 500 m | 122 × 122 (8 226) | particiones GFS-Wave (W, S, N) | BSBT, Δt 5 min, triadas |
| `bahia_concepcion` (interior) | 36,750–36,570°S · 73,115–72,930°W | 0,00168° × 0,00135° ≈ 150 m | 111 × 134 (8 799) | anidado en la exterior (BOUN NEST, cada 1 h) | BSBT, Δt 5 min, triadas |

- **Extensión exterior** = rectángulo lat/lon inscrito en el dominio WRF d04 de 1 km (`~/wrf/estaticos/geo_em.d04.nc`,
  60 × 60 puntos de masa, esquinas de celda 37,000–36,443°S · 73,453–72,756°W): todos los nodos tienen viento WRF.
- **Interior** sin bahía de San Vicente (decisión de Felipe). Para incluirla: `lat_min` −36,78 y `lon_min` −73,19 en
  `dominios.json`, y correr `mallas.py bahia_concepcion`.
- **Borde desde GFS-Wave directo y no desde una malla regional.** La regional de costa central (31–35°S) no llega a
  Talcahuano; armar otra regional (0,03°, ~4 min/72 h) agregaría un nivel, otra descarga y otro hotfile para
  propagar 25–60 km sobre la plataforma, donde GFS-Wave (0,25°, profundidades de 100–150 m en el borde oeste) ya
  representa bien el mar de fondo: a esas profundidades un oleaje de 14 s apenas siente el fondo (kh 2,1–3,1,
  coeficiente de asomeramiento 0,96–0,99; 18 s: kh 1,4–1,9, 0,92–0,95). Lo que sí cambia el oleaje ocurre dentro de la malla. La malla exterior de 500 m cumple el papel de la regional. Los lados no caen sobre la grilla
  de 0,25°: cada lado toma la línea de GFS-Wave más cercana (≤ 5,7 km) y sus puntos ±0,125°.
- **Viento**: WRF d04 (1 km) 0–48 h, buscado en `<corrida>/finos/`; si el ciclo no tiene d04 se usa el d02 (queda en
  `viento/<ciclo>/talcahuano/meta.json`, campo `wrf`). Malla de viento de ≈ 1 km (62 × 62): 4 veces menos disco que a
  500 m y sin perder detalle (el WRF no tiene más). GFS 0,25° de 49 a 240 h, como Valparaíso.
- **Ahorro de disco**: salidas de malla cada 3 h (no cada 1 h); al terminar se borran particiones, borde anidado,
  viento y espectros de borde (se regeneran desde los wrfout y NOMADS); un solo hotfile por malla.

Uso: `correr_swan.sh <ciclo> talcahuano` (sin segundo argumento corre Valparaíso, igual que antes).
Salidas: `~/wrf/swan/salidas/<ciclo>/{talcahuano,bahia_concepcion}/` y `puntos_talcahuano.json` (Talcahuano,
Lirquén, San Vicente, Boca Grande, Boca Chica). Publicación: agregar `talcahuano` a `BAHIAS_PUBLICAR` en
`publicar_swan.sh` y commit de `build/swan.js` + `build/plantilla.html`. Operación diaria: `touch ~/wrf/swan/estado/talcahuano_activo`.
**Las dos cosas solo con aprobación de Felipe.**

### Batimetría GEBCO PROVISIONAL y su reemplazo por SHOA

`gebco_2026_talcahuano.nc` (recorte 73,6–72,6°W · 37,1–36,35°S). Para pasar a SHOA: dejar las cartas como XYZ
(lon lat profundidad, WGS84, profundidad positiva) en `~/wrf/swan/batimetria/shoa_talcahuano.xyz`, cambiar
`"batimetria": "gebco"` por `"shoa"` en `talcahuano` y `bahia_concepcion` y correr `mallas.py talcahuano bahia_concepcion`.
Donde no haya datos SHOA se mantiene GEBCO. Datum (NRS vs nivel medio) por confirmar al ver las cartas.

Origen de cada celda según la grilla TID de GEBCO_2026 (`gebco_2026_tid_talcahuano.nc`), por sector de la malla interior:

| Sector | Prof. mediana | Fuente indirecta (gravimetría satelital u otra) | Nodos < 10 m |
|---|---|---|---|
| Bahía centro | 24 m | 6 % (el resto, sondajes de carta ENC) | 0 % |
| Boca Grande | 34 m | 15 % | 6 % |
| Boca Chica | 12 m | 36 % | 28 % |
| Talcahuano puerto / ASMAR (SO) | 8 m | 0 % | 64 % |
| Penco – Lirquén (S/SE) | 12 m | 33 % | 40 % |
| Tomé – costa este | 17 m | 65 % | 19 % |
| Exterior: Coliumo–Dichato | — | 87 % | — |
| Exterior: Hualpén / desembocadura Biobío | — | 47 % | — |
| Exterior: golfo de Arauco norte | — | 46 % | — |

Aunque el 82 % de la bahía viene de cartas, GEBCO las promedia a 15″ (≈ 370 × 460 m): a 150 m la malla solo
interpola, y la Boca Chica (≈ 1,3 km) queda con 3 celdas GEBCO de ancho. 32 nodos de mar de la malla interior son
tierra en la TID (línea de costa corrida).

### Tiempo de corrida y disco (ciclo 2026122000, 240 h, 4 procesos MPI, arranque en frío, viento d02 porque el d04 entra el 2026122100)

| Paso | Tiempo |
|---|---|
| Borde GFS-Wave (81 plazos, 8 puntos) | 342 s la primera vez (casi todo descarga de NOMADS); 1 s si ya está bajado |
| Viento WRF + GFS (62 × 62, 241 h) | 173 s la primera vez (descarga GFS); 1 s si ya está bajado |
| SWAN `talcahuano` 500 m | **828 s (13,8 min)** |
| SWAN `bahia_concepcion` 150 m | **847 s (14,1 min)** |
| Salidas | 1 s |
| Total con descargas | ≈ 37 min (cadena de SWAN 28 min) |

Disco por ciclo después de la limpieza: corridas 40 MB (.nc cada 3 h) + salidas 19 MB; hotfiles 98 MB fijos (uno por malla).
Corrida con el tope de 256 archivos abiertos de launchd: el `ulimit -n 8192` de `correr_swan.sh` funciona.
