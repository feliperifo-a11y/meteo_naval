#!/bin/bash
# Publica las salidas del piloto SWAN en meteoia.cl (capa "Oleaje SWAN" de la página Desarrollo).
#
#   scripts/swan/publicar_swan.sh <AAAAMMDDHH>
#
# Copia ~/wrf/swan/salidas/<ciclo>/ a data/nubes_mia/swan/ (el workflow del sitio sirve data/nubes_mia entera y
# el token de este equipo no puede editar workflows), solo los plazos cada PASO_H horas para no inflar el
# repositorio: cada 3 h hasta +120 h y cada 12 h hasta +240 h (~9 MB por ciclo), y hace commit + push a main con el mismo mecanismo que
# ~/wrf/scripts/paso5_publicar.sh (token del Llavero vía askpass_meteo; reintenta rebasando sobre origin/main).
# Usa un clon propio (~/wrf/swan/repo) para no tocar el clon de producción ~/wrf/meteo_naval.
# Registro: ~/wrf/swan/logs/publicar.log
set -u
set -o pipefail
CICLO="${1:?uso: publicar_swan.sh AAAAMMDDHH}"
SWAN="$HOME/wrf/swan"
REPO="$SWAN/repo"
SAL="$SWAN/salidas/$CICLO"
DEST="data/nubes_mia/swan"
PASO_H=3        # hasta HORAS_DETALLE
PASO_TEND_H=12  # tendencia (días 6–10), decisión 2026-12-19
# Bahías que se publican (Talcahuano aprobado por Felipe 2026-12-21). Una bahía sin salidas de este ciclo (p. ej.
# Talcahuano, que corre en la pasada siguiente a Valparaíso) conserva lo último publicado: la capa empareja por fecha válida.
BAHIAS_PUBLICAR="valparaiso talcahuano"
URL="https://github.com/feliperifo-a11y/meteo_naval.git"
LOG="$SWAN/logs/publicar.log"
msg() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG"; }
falla() { msg "ERROR: $*"; exit 1; }

[ -f "$SAL/puntos.json" ] || falla "no hay salidas de $CICLO"
pgrep -f paso5_publicar.sh >/dev/null && falla "paso5_publicar.sh está publicando; se reintenta en la próxima pasada"

chmod +x "$HOME/wrf/scripts/askpass_meteo" 2>/dev/null
export GIT_ASKPASS="$HOME/wrf/scripts/askpass_meteo" GIT_TERMINAL_PROMPT=0

if [ ! -d "$REPO/.git" ]; then
  msg "Clonando meteo_naval en $REPO"
  git clone --quiet --depth 50 "$URL" "$REPO" || falla "no pude clonar"
  # misma identidad de autor que el clon de producción (paso5_publicar.sh)
  for k in user.name user.email; do git -C "$REPO" config "$k" "$(git -C "$HOME/wrf/meteo_naval" config "$k")"; done
fi
cd "$REPO" || falla "sin clon"
git fetch --quiet --depth 50 origin main || falla "no pude consultar el remoto"
git reset --quiet --hard origin/main

# copia: índice filtrado a PASO_H horas + binarios de esos plazos; borra lo que ya no corresponde
MALLAS="" ; PUNTOS=""
for b in $BAHIAS_PUBLICAR; do
  case "$b" in
    valparaiso) m="regional valparaiso";        p="puntos.json" ;;
    talcahuano) m="talcahuano bahia_concepcion"; p="puntos_talcahuano.json" ;;
    *) continue ;;
  esac
  if [ ! -f "$SAL/$p" ]; then
    [ "$b" = valparaiso ] && falla "no hay salidas de Valparaíso de $CICLO"
    msg "$b: sin salidas de $CICLO, se mantiene lo publicado antes"; continue
  fi
  MALLAS="$MALLAS $m"; PUNTOS="$PUNTOS $p"
done
for dom in $MALLAS; do rm -rf "${REPO:?}/${DEST:?}/$dom"; done
for p in $PUNTOS; do rm -f "$DEST/$p"; done
for dom in $MALLAS; do
  mkdir -p "$DEST/$dom"
  "$SWAN/venv/bin/python" - "$SAL/$dom/indice.json" "$DEST/$dom/indice.json" "$PASO_H" "$PASO_TEND_H" <<'EOF' || falla "índice $dom"
import json, sys
src, dst, paso, paso_t = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
d = json.load(open(src))
det = d.get("horas_detalle", 10**6)
d["plazos"] = [p for p in d["plazos"] if p["fhr"] % (paso if p["fhr"] <= det else paso_t) == 0]
d["paso_publicado_h"] = paso
d["paso_tendencia_h"] = paso_t
json.dump(d, open(dst, "w"), ensure_ascii=False, separators=(",", ":"))
EOF
  for f in $("$SWAN/venv/bin/python" -c "import json,sys;print(' '.join(p['archivo'] for p in json.load(open(sys.argv[1]))['plazos']))" "$DEST/$dom/indice.json"); do
    cp "$SAL/$dom/$f" "$DEST/$dom/$f" || falla "falta $dom/$f"
  done
done
for p in $PUNTOS; do cp "$SAL/$p" "$DEST/$p"; done

git add -A "$DEST"
if git diff --cached --quiet; then msg "SWAN $CICLO: sin cambios que publicar"; exit 0; fi
git commit --quiet -m "SWAN piloto $CICLO: oleaje costa central, Valparaíso y Talcahuano (Mac mini M6)" || falla "commit"

for intento in 1 2 3 4; do
  if err="$(git push --quiet origin HEAD:main 2>&1)"; then
    msg "SWAN $CICLO publicado ($(du -sh "$DEST" | cut -f1))"; exit 0
  fi
  msg "push rechazado (intento $intento): $(echo "$err" | tail -2 | tr '\n' ' ')"
  git fetch --quiet --depth 50 origin main
  git rebase --quiet origin/main || { git rebase --abort 2>/dev/null; falla "conflicto al rebasar"; }
  sleep $(( intento * 10 ))
done
falla "el push falló"
