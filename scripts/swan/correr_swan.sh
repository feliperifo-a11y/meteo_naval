#!/bin/bash
# Etapa 5 del piloto SWAN: pronóstico de oleaje 240 h (HORAS), costa central + bahía de Valparaíso.
#
#   scripts/swan/correr_swan.sh [AAAAMMDDHH] [valparaiso|talcahuano]
#
# Bahía (segundo argumento, por omisión valparaiso):
#   valparaiso  costa central 0,03° (borde GFS-Wave) -> bahía de Valparaíso 280 m; viento WRF d02
#   talcahuano  Talcahuano exterior 500 m (borde GFS-Wave) -> bahía de Concepción 150 m; viento WRF d04 (1 km).
#               Para ocupar poco disco borra al terminar lo intermedio (particiones, borde anidado, viento,
#               espectros de borde) y guarda un solo estado de arranque en caliente por malla.
#
# Sin argumento usa el último ciclo WRF completo (wrfout_d02 hasta +48 h) en ~/wrf/corridas.
# Pasos: borde GFS-Wave -> viento WRF/GFS -> SWAN regional -> SWAN Valparaíso -> salidas (~/wrf/swan/salidas/<ciclo>).
# Log: ~/wrf/swan/logs/swan_<ciclo>.log (también a la pantalla).
#
# Resguardos (incidente 2026-12-17: una prueba colgada frenó el WRF de producción):
#   - No corre si el WRF diario está corriendo; lo revisa antes de cada corrida de SWAN.
#   - Una sola instancia (candado ~/wrf/swan/corridas/.candado).
#   - Cada SWAN con tiempo tope; si se pasa, se mata todo su grupo de procesos.
#   - 4 procesos MPI (deja núcleos libres y los hotfiles exigen la misma cantidad).
#
# Códigos de salida: 0 bien · 2 WRF corriendo u otra instancia · 3 faltan datos · 4 falló SWAN · 5 tope de tiempo
set -u
set -o pipefail

AQUI="$(cd "$(dirname "$0")" && pwd)"
SWAN="$HOME/wrf/swan"
CORRIDAS_WRF="$HOME/wrf/corridas"
PY="$SWAN/venv/bin/python"
MPIRUN=/opt/homebrew/bin/mpirun
EXE="$SWAN/bin/swan_mpi.exe"
NP=4
export HORAS=${HORAS:-240}   # horizonte (decisión 2026-12-19: 10 días); armar_swan.py lo lee
TOPE_REGIONAL=$((40 * 60))   # segundos; 72 h tardaban ~4 min, 240 h ~13 min
TOPE_VALPO=$((40 * 60))
PATRON_WRF='wrf.exe|real.exe|metgrid.exe|geogrid.exe|ungrib.exe|pronostico_diario.sh'

# launchd arranca con un tope de 256 archivos abiertos y SWAN MPI, al juntar las salidas de los 4 procesos,
# abre más (falló así el ciclo 2026122000: "Too many open files"). Desde la terminal el tope es 1 048 576.
ulimit -n 8192 2>/dev/null || ulimit -n 4096
mkdir -p "$SWAN/logs" "$SWAN/corridas"
INICIO=$(date +%s)

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" | tee -a "${LOG:-/dev/null}"; }
fin() { log "FIN código $1 · total $(( $(date +%s) - INICIO )) s"; exit "$1"; }

wrf_corriendo() { pgrep -f "$PATRON_WRF" >/dev/null 2>&1; }

# ---------------------------------------------------------------- ciclo
if [ $# -ge 1 ]; then
  CICLO="$1"
else
  CICLO=""
  for d in $(ls -1 "$CORRIDAS_WRF" 2>/dev/null | grep -E '^[0-9]{10}$' | sort -r); do
    f48=$("$PY" -c "import datetime as t;c=t.datetime.strptime('$d','%Y%m%d%H');print((c+t.timedelta(hours=48)).strftime('%Y-%m-%d_%H'))")
    if [ -f "$CORRIDAS_WRF/$d/wrfout_d02_${f48}:00:00" ]; then CICLO="$d"; break; fi
  done
  [ -z "$CICLO" ] && { echo "No hay ciclo WRF completo en $CORRIDAS_WRF"; exit 3; }
fi
BAHIA="${2:-valparaiso}"
case "$BAHIA" in
  valparaiso) EXT=regional;   INT=valparaiso;       DOMARG=();                      SUF="";            HOT_GUARDAR=2 ;;
  talcahuano) EXT=talcahuano; INT=bahia_concepcion; DOMARG=(--dominio talcahuano);  SUF="_talcahuano"; HOT_GUARDAR=1 ;;
  *) echo "Bahía desconocida: $BAHIA"; exit 3 ;;
esac
LOG="$SWAN/logs/swan_${CICLO}${SUF}.log"
log "=== SWAN piloto · ciclo $CICLO · $BAHIA ==="

# ---------------------------------------------------------------- resguardos
if wrf_corriendo; then log "El WRF diario está corriendo: no se corre SWAN."; fin 2; fi
CANDADO="$SWAN/corridas/.candado"
if ! mkdir "$CANDADO" 2>/dev/null; then
  log "Otra corrida SWAN en curso (existe $CANDADO; si no hay ninguna, borrarlo a mano)."; fin 2
fi
echo $$ > "$CANDADO/pid"
trap 'rm -rf "$CANDADO"' EXIT

# Corre SWAN en $1 con tope $2 s. Grupo de procesos propio para poder matarlo entero.
correr() {
  local dir="$1" tope="$2" t0 pid rc
  if wrf_corriendo; then log "El WRF diario empezó: se detiene antes de $(basename "$dir")."; fin 2; fi
  cd "$dir" || fin 3
  rm -f PRINT-* Errfile-* norm_end ./*.nc ./*.mat puntos.tbl nest_*.sp2 swaninit
  t0=$(date +%s)
  set -m
  "$MPIRUN" -np "$NP" "$EXE" > salida.log 2>&1 &
  pid=$!
  set +m
  while kill -0 "$pid" 2>/dev/null; do
    if [ $(( $(date +%s) - t0 )) -gt "$tope" ]; then
      kill -9 -- "-$pid" 2>/dev/null; wait "$pid" 2>/dev/null
      log "  $(basename "$dir"): TOPE de $tope s superado, procesos detenidos."; fin 5
    fi
    sleep 5
  done
  wait "$pid"; rc=$?
  local errs; errs=$(cat Errfile-* 2>/dev/null | grep -v '^ *$' | head -5)
  if [ "$rc" -ne 0 ] || [ ! -f norm_end ]; then
    log "  $(basename "$dir"): SWAN falló (código $rc)."
    [ -n "$errs" ] && log "  $errs"
    grep -h -i "error" PRINT-* 2>/dev/null | head -5 | while read -r l; do log "  $l"; done
    fin 4
  fi
  log "  $(basename "$dir"): listo en $(( $(date +%s) - t0 )) s"
}

paso() {  # paso "<descripción>" comando...
  local desc="$1"; shift
  local t0; t0=$(date +%s)
  log "$desc"
  if ! "$@" >> "$LOG" 2>&1; then log "  falló: $desc"; fin 3; fi
  log "  listo en $(( $(date +%s) - t0 )) s"
}

# ---------------------------------------------------------------- pasos
paso "1/5 Borde espectral GFS-Wave ($EXT)" "$PY" -W ignore "$AQUI/borde_gfswave.py" "$CICLO" --horas "$HORAS" ${DOMARG[@]+"${DOMARG[@]}"}
paso "2/5 Viento WRF 0-48 h + GFS 49-$HORAS h ($EXT)" "$PY" -W ignore "$AQUI/viento_swan.py" "$CICLO" --horas "$HORAS" ${DOMARG[@]+"${DOMARG[@]}"}

log "3/5 SWAN $EXT"
"$PY" "$AQUI/armar_swan.py" "$CICLO" "$EXT" 2>&1 | tee -a "$LOG" || fin 3
correr "$SWAN/corridas/$CICLO/$EXT" "$TOPE_REGIONAL"

log "4/5 SWAN $INT"
"$PY" "$AQUI/armar_swan.py" "$CICLO" "$INT" 2>&1 | tee -a "$LOG" || fin 3
correr "$SWAN/corridas/$CICLO/$INT" "$TOPE_VALPO"

paso "5/5 Salidas para MeteoIA (malla, puntos, escala Armada)" "$PY" -W ignore "$AQUI/salidas_swan.py" "$CICLO" "$BAHIA"

if [ "$BAHIA" != valparaiso ]; then   # lo intermedio se regenera desde los wrfout/GFS; quedan .nc, tablas y salidas
  for dom in "$EXT" "$INT"; do
    rm -f "$SWAN/corridas/$CICLO/$dom"/{particion.mat,nest_*.sp2,swaninit} "$SWAN/corridas/$CICLO/$dom"/PRINT-* \
          "$SWAN/corridas/$CICLO/$dom"/*-[0-9][0-9][0-9]
  done
  rm -f "$SWAN/viento/$CICLO/$BAHIA/viento.dat" "$SWAN/borde/$CICLO/$BAHIA"/*.sp2 "$SWAN/borde/$CICLO/$BAHIA"/*.grib2
  rm -rf "$SWAN/viento/gfs/$CICLO/$BAHIA"
  log "  intermedios borrados; quedan $(du -sh "$SWAN/corridas/$CICLO/$EXT" "$SWAN/corridas/$CICLO/$INT" | cut -f1 | tr '\n' ' ')"
fi

# hotfiles: por dominio se guardan los dos instantes escritos más recientemente (por fecha de archivo, no por
# nombre: al recorrer ciclos viejos, el más nuevo por nombre no es el que necesita el ciclo siguiente)
for dom in "$EXT" "$INT"; do
  ls -1t "$SWAN/hot" 2>/dev/null | grep -E "^${dom}_[0-9]{10}-[0-9]{3}$" | sed -E 's/-[0-9]{3}$//' | awk '!v[$0]++' \
    | tail -n +$((HOT_GUARDAR + 1)) | while read -r h; do rm -f "$SWAN/hot/${h:?}"-[0-9][0-9][0-9]; log "  hotfile viejo borrado: $h"; done
done
fin 0
