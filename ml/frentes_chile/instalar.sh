#!/bin/bash
# Prepara en este Mac el entorno para enseñarle a FrontFinder a trazar frentes con las cartas del Servicio.
# Crea un entorno Python propio (no toca los demás) en ~/meteoia-ml/frentes-venv.
# Uso:  bash ~/meteo_naval/ml/frentes_chile/instalar.sh
set -e
VENV="$HOME/meteoia-ml/frentes-venv"
PY=""
for c in python3.12 python3.11 /opt/homebrew/bin/python3.12 /opt/homebrew/bin/python3.11 python3; do
  if command -v "$c" >/dev/null 2>&1; then
    v=$("$c" -c 'import sys;print(sys.version_info[0]*100+sys.version_info[1])')
    if [ "$v" -ge 310 ] && [ "$v" -le 312 ]; then PY="$c"; break; fi
  fi
done
if [ -z "$PY" ]; then
  echo "Hace falta Python 3.10, 3.11 o 3.12 (TensorFlow aún no funciona bien con versiones más nuevas)."
  echo "Instálalo con Homebrew:  brew install python@3.12   y vuelve a correr este instalador."
  exit 1
fi
echo "1/3 Creando el entorno con $($PY --version)…"
"$PY" -m venv "$VENV"
"$VENV/bin/pip" install -q --upgrade pip
echo "2/3 Instalando TensorFlow, Keras y FrontFinder (unos minutos)…"
"$VENV/bin/pip" install -q "tensorflow>=2.16,<2.21" "keras>=3" xarray scipy scikit-image matplotlib requests \
  eccodes eccodeslib huggingface_hub
"$VENV/bin/pip" install -q --no-deps "fronts @ git+https://github.com/ai2es/fronts@d85bd4385b6b0f2ab5d9cf91b4965ca572975448"
echo "3/3 Comprobando…"
"$VENV/bin/python" - <<'P'
import tensorflow as tf, keras, eccodes
import fronts.layers
from fronts.model import SharedTargetModel
print("TensorFlow", tf.__version__, "· Keras", keras.__version__, "· ecCodes", eccodes.codes_get_api_version(), "· fronts OK")
P
echo
echo "Listo. Los pasos se corren con:  $VENV/bin/python ~/meteo_naval/ml/frentes_chile/<paso>.py"
