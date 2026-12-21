#!/bin/bash
# Disparador diario del piloto SWAN (lo llama launchd cl.meteoia.swan cada 30 min). Corre y publica.
#
# Corre correr_swan.sh una vez por ciclo, cuando la cadena WRF diaria (Chile + Antártica, pronostico_diario.sh)
# ya terminó y el ciclo WRF está completo (wrfout_d02 hasta +48 h). Si el WRF o cualquier corrida WRF de prueba
# está corriendo, no hace nada y vuelve a mirar en 30 min. Máximo 2 intentos por ciclo.
# Después de una corrida buena aplica la retención (ver abajo). Registro: ~/wrf/swan/logs/diario.log
set -u
AQUI="$(cd "$(dirname "$0")" && pwd)"
SWAN="$HOME/wrf/swan"
CORRIDAS_WRF="$HOME/wrf/corridas"
PY="$SWAN/venv/bin/python"
LOG="$SWAN/logs/diario.log"
PATRON='wrf.exe|real.exe|metgrid.exe|geogrid.exe|ungrib.exe|pronostico_diario.sh|paso3_correr.sh'
mkdir -p "$SWAN/logs" "$SWAN/estado"
log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"; }

pgrep -f "$PATRON" >/dev/null 2>&1 && exit 0          # WRF en curso: silencio, se reintenta en 30 min
[ -d "$SWAN/corridas/.candado" ] && exit 0              # otra corrida SWAN en curso

# último ciclo WRF completo
CICLO=""
for d in $(ls -1 "$CORRIDAS_WRF" 2>/dev/null | grep -E '^[0-9]{10}$' | sort -r); do
  f48=$("$PY" -c "import datetime as t;c=t.datetime.strptime('$d','%Y%m%d%H');print((c+t.timedelta(hours=48)).strftime('%Y-%m-%d_%H'))")
  [ -f "$CORRIDAS_WRF/$d/wrfout_d02_${f48}:00:00" ] && { CICLO="$d"; break; }
done
[ -z "$CICLO" ] && exit 0

# Talcahuano (piloto 2026-12-20): solo si existe estado/talcahuano_activo (lo crea Felipe al aprobar). Corre después
# de Valparaíso, en la pasada siguiente, con su propio contador de intentos; publica solo si publicar_swan.sh lo lista.
talcahuano() {
  [ -f "$SWAN/estado/talcahuano_activo" ] || return 0
  [ -f "$SWAN/salidas/$CICLO/puntos_talcahuano.json" ] && return 0
  local f="$SWAN/estado/intentos_${CICLO}_talcahuano" n rc
  n=$(cat "$f" 2>/dev/null || echo 0); [ "$n" -ge 2 ] && return 0
  echo $((n + 1)) > "$f"
  log "ciclo $CICLO: Talcahuano, intento $((n + 1)) de correr_swan.sh"
  "$AQUI/correr_swan.sh" "$CICLO" talcahuano > /dev/null 2>&1; rc=$?
  log "ciclo $CICLO: Talcahuano terminó con código $rc (logs/swan_${CICLO}_talcahuano.log)"
  [ "$rc" -eq 0 ] && "$AQUI/publicar_swan.sh" "$CICLO" > /dev/null 2>&1 && log "ciclo $CICLO: publicado tras Talcahuano"
}

if [ -f "$SWAN/salidas/$CICLO/puntos.json" ]; then        # corrida hecha: solo falta publicar si no se pudo
  if ! grep -q "SWAN $CICLO publicado\|SWAN $CICLO: sin cambios" "$SWAN/logs/publicar.log" 2>/dev/null; then
    "$AQUI/publicar_swan.sh" "$CICLO" > /dev/null 2>&1 && log "ciclo $CICLO: publicado (reintento)"
  fi
  talcahuano
  exit 0
fi

INT="$SWAN/estado/intentos_$CICLO"
n=$(cat "$INT" 2>/dev/null || echo 0)
[ "$n" -ge 2 ] && exit 0
echo $((n + 1)) > "$INT"
log "ciclo $CICLO: intento $((n + 1)) de correr_swan.sh"
"$AQUI/correr_swan.sh" "$CICLO" > /dev/null 2>&1
rc=$?
log "ciclo $CICLO: correr_swan.sh terminó con código $rc (detalle en logs/swan_$CICLO.log)"
[ "$rc" -ne 0 ] && exit "$rc"
if "$AQUI/publicar_swan.sh" "$CICLO" > /dev/null 2>&1; then log "ciclo $CICLO: publicado en meteoia.cl (Desarrollo)"
else log "ciclo $CICLO: AVISO, no se pudo publicar (ver logs/publicar.log); se reintenta en la próxima pasada"
fi

# ---------------------------------------------------------------- retención
# Solo archivos que genera el piloto. Por ciclo: corridas/ ~245 MB, viento/ 13 MB, borde/ 9 MB, salidas/ 16 MB.
#  - corridas/<ciclo>: completas 3 días; después se borran particion.mat, nest_*.sp2 y PRINT/swaninit
#    y quedan los .nc (Hs para la validación) hasta 60 días.
#  - viento/<ciclo>/viento.dat: 3 días (se regenera desde los wrfout mientras existan).
#  - borde/, salidas/, validacion/: 60 días.
limpiar() {  # limpiar <ruta> <descripción>
  [ -e "$1" ] || return 0
  log "  retención: borro $2 $(du -sh "$1" 2>/dev/null | cut -f1)"
  rm -rf "${1:?}"
}
hoy=$(date +%s)
for d in $(ls -1 "$SWAN/corridas" 2>/dev/null | grep -E '^[0-9]{10}$'); do
  edad=$(( (hoy - $(date -j -f %Y%m%d%H "$d" +%s)) / 86400 ))
  if [ "$edad" -gt 60 ]; then limpiar "$SWAN/corridas/$d" "corridas/$d"
  elif [ "$edad" -gt 3 ]; then
    for dom in regional valparaiso; do
      for f in "$SWAN/corridas/$d/$dom"/particion.mat "$SWAN/corridas/$d/$dom"/nest_valparaiso.sp2; do
        limpiar "$f" "${f#$SWAN/}"
      done
      rm -f "$SWAN/corridas/$d/$dom"/PRINT-* "$SWAN/corridas/$d/$dom"/swaninit
    done
  fi
done
for d in $(ls -1 "$SWAN/viento" 2>/dev/null | grep -E '^[0-9]{10}$'); do
  edad=$(( (hoy - $(date -j -f %Y%m%d%H "$d" +%s)) / 86400 ))
  [ "$edad" -gt 3 ] && limpiar "$SWAN/viento/$d/viento.dat" "viento/$d/viento.dat"
  [ "$edad" -gt 60 ] && limpiar "$SWAN/viento/$d" "viento/$d"
done
for base in borde salidas viento/gfs; do
  for d in $(ls -1 "$SWAN/$base" 2>/dev/null | grep -E '^[0-9]{10}$'); do
    edad=$(( (hoy - $(date -j -f %Y%m%d%H "$d" +%s)) / 86400 ))
    [ "$edad" -gt 60 ] && limpiar "$SWAN/$base/$d" "$base/$d"
  done
done
find "$SWAN/estado" -name 'intentos_*' -mtime +10 -delete 2>/dev/null
log "ciclo $CICLO: listo. Disco: $(df -h "$HOME" | tail -1 | awk '{print $4" libres"}')"
