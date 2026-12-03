#!/bin/bash
# Conecta MIA con WhatsApp (plataforma oficial de Meta). Pide los datos de la app de Meta, los guarda solo en este Mac
# (whatsapp.json, permisos 600; no se suben a ningún repositorio) y reinicia el asistente.
# Uso:  curl -fsSL https://raw.githubusercontent.com/feliperifo-a11y/meteo_naval/main/mac/configurar_whatsapp.sh | bash
set -e
DEST="$HOME/Library/Application Support/meteo_naval/asistente"
[ -f "$DEST/asistente_local.py" ] || { echo "No encuentro el asistente en $DEST. Instálelo primero."; exit 1; }
PY=""
for c in /usr/local/bin/python3 /opt/homebrew/bin/python3 /Library/Frameworks/Python.framework/Versions/Current/bin/python3; do
  [ -x "$c" ] && { PY="$c"; break; }
done
[ -n "$PY" ] || { echo "Falta Python 3."; exit 1; }

echo "Datos de la app de Meta (developers.facebook.com → su app → WhatsApp → Configuración de la API):"
read -r -p "  Identificador del número de teléfono (Phone number ID): " PNID </dev/tty
read -r -s -p "  Token de acceso permanente (no se muestra al escribir): " TOKEN </dev/tty; echo
read -r -s -p "  Clave secreta de la app (Configuración de la app → Básica → App secret): " SECRETO </dev/tty; echo
VERIFY=$("$PY" -c "import secrets; print('mia-' + secrets.token_urlsafe(18))")

PNID="$PNID" TOKEN="$TOKEN" SECRETO="$SECRETO" VERIFY="$VERIFY" "$PY" - "$DEST/whatsapp.json" <<'P'
import json, os, sys
d = {"phone_number_id": os.environ["PNID"].strip(), "token": os.environ["TOKEN"].strip(),
     "app_secret": os.environ["SECRETO"].strip(), "verify_token": os.environ["VERIFY"]}
assert all(d.values()), "Falta algún dato"
f = sys.argv[1]
with open(f, "w", encoding="utf-8") as h:
    json.dump(d, h)
os.chmod(f, 0o600)
P
launchctl kickstart -k "gui/$(id -u)/cl.meteonaval.asistente"
sleep 5
echo
echo "Listo. Ahora, en Meta (WhatsApp → Configuración → Webhook), ingrese:"
echo "  URL de devolución de llamada:  https://asistente.meteoia.cl/whatsapp"
echo "  Token de verificación:         $VERIFY"
echo "y suscriba el campo \"messages\"."
curl -s http://127.0.0.1:8765/salud; echo
