# Asistente MeteoIA con IA local (prototipo)

Responde preguntas en lenguaje natural con los mismos datos de MeteoIA, usando un modelo de lenguaje que corre en el Mac de la casa (Ollama). No usa la API pagada ni servicios de pago.

El modelo **no calcula el pronóstico**: interpreta la pregunta, llama a una herramienta y redacta la respuesta solo con lo que esta devuelve, citando la fuente y la hora.

| Herramienta | Qué entrega | Datos |
|---|---|---|
| `condicion_punto` | Viento, racha, lluvia, visibilidad y oleaje por período (madrugada, mañana, tarde, noche) en un lugar, de hoy a 5 días | Open-Meteo: viento ECMWF IFS (GFS si falta); oleaje del modelo marino |
| `avisos_vigentes` | Avisos vigentes y próximos que cubren un lugar | `data/avisos.json` del sitio |
| `pronostico_bahia` | Pronóstico escrito WRF + IA de una bahía | `data/wrf_ia.json` |
| `comparar_rutas` | Entre cualquier par de puertos SITPORT o lugares del Derrotero: usa las alternativas de las rutas tipo cuando existen y, si no, traza la ruta por mar con el mismo método del módulo Ruta (`mac/ruta_mar.py`, traducción de `build/ruta_mar.js`, a 5 mn de la costa). Entrega distancia, duración, llegada, ola y viento máximos con hora y lugar, puntos sobre los umbrales del módulo Ruta (22/34 kt, 2,5/4 m), avisos en la traza y restricciones por velocidad | `build/rutas_tipo.js`, `data/geo/land.json` + Open-Meteo |

Los lugares se buscan en el nomenclátor del Derrotero (`data/derrotero_lugares.json`), las estaciones costeras y los puertos de las rutas tipo. El estado del mar se nombra con la escala de la Armada.

## Instalación (Mac mini)

```bash
curl -fsSL https://raw.githubusercontent.com/feliperifo-a11y/meteo_naval/main/mac/instalar_asistente.sh | bash
```

Instala Ollama como servicio (solo `127.0.0.1`), descarga el modelo (`qwen3:4b` con 8 GB de RAM; `qwen3:8b` con 16 GB o más) y deja el asistente en `http://127.0.0.1:8765` y en la IP de Tailscale del equipo, si existe.

Memoria: el modelo queda cargado 30 min tras cada consulta en equipos de 8 GB y 3 min en equipos de 16 GB o más, que también corren WRF, para no competir con la corrida. La siguiente pregunta tarda unos segundos más en cargar el modelo. Se fija con `MN_KEEP_ALIVE` (por ejemplo `... | MN_KEEP_ALIVE=10m bash`) y `/salud` muestra el valor vigente.

Prueba sin modelo: `python3 asistente_local.py --probar`. Una pregunta por terminal: `python3 asistente_local.py --pregunta "…"`.

## Publicación en la página Desarrollo (botón ASISTENTE IA)

1. **Cloudflare Access primero.** En Cloudflare Zero Trust → Access → Applications → Add an application → Self-hosted: dominio `asistente.meteoia.cl`, política *Allow* con los correos autorizados e inicio de sesión por código al correo (One-time PIN).
2. **Túnel** en el Mac mini: `curl -fsSL https://raw.githubusercontent.com/feliperifo-a11y/meteo_naval/main/mac/instalar_tunel.sh | bash`. Pide autorizar la cuenta de Cloudflare en el navegador (una vez), crea el túnel `meteoia-asistente`, el registro DNS y el servicio. Al final verifica que el subdominio exija inicio de sesión; si responde sin protección, apaga el túnel.
3. **Panel** (`build/asistente_ia.js` y `.css`): consulta `https://asistente.meteoia.cl` con la cookie de Access (`credentials: 'include'`). La pregunta va como `text/plain` para no generar la petición previa OPTIONS, que Access bloquea. Sin sesión o con el Mac apagado, el panel muestra el enlace para iniciar sesión y el resto de la página no se ve afectado. Las posiciones consultadas se marcan en el mapa.

## Límites del prototipo

- Un usuario a la vez; en un M1 de 8 GB cada respuesta tarda del orden de 10 a 30 s.
- No está publicado en internet. Para integrarlo a la página Desarrollo falta un túnel de Cloudflare protegido con Cloudflare Access.
- Las rutas solo existen entre los puertos de las rutas tipo; las trazas son referenciales y no reemplazan la carta náutica ni el Derrotero.
- Información referencial: no reemplaza los pronósticos ni los avisos oficiales de la Armada de Chile.

## MIA en la portada (acceso público)

MIA es la mascota de la portada (`index.html`) que abre un chat con este mismo asistente. Archivos: `build/mia.js`, `build/mia.css` (se incorporan con `scripts/construir_index.py`), `app/mia.webp` (animación), `app/mia.png` (versión fija para quien prefiere menos movimiento) y `app/mia_avatar.png`.

Para que cualquier visitante pueda preguntar, `asistente.meteoia.cl` debe responder sin inicio de sesión:

1. En Cloudflare Zero Trust → Access → Applications, eliminar la aplicación de `asistente.meteoia.cl` o cambiar su política a **Bypass · Everyone**.
2. Si el túnel no está instalado, instalarlo en modo público: `curl -fsSL https://raw.githubusercontent.com/feliperifo-a11y/meteo_naval/main/mac/instalar_tunel.sh | MN_PUBLICO=1 bash`.
3. Comprobar `https://asistente.meteoia.cl/salud` desde un navegador sin sesión: debe entregar `{"ok": true, …}`.

El servidor sigue limitando 5 consultas por minuto y 40 por día por persona (IP que entrega Cloudflare), atiende una consulta a la vez y solo responde sobre meteorología marítima. Con el Mac apagado, MIA informa que está descansando y el resto de la portada no se ve afectado. `?mia` en la dirección abre el chat directamente.

## WhatsApp (MIA como bot de atención)

MIA responde por WhatsApp con la plataforma oficial de Meta (Cloud API). Meta envía cada mensaje a `https://asistente.meteoia.cl/whatsapp` (mismo túnel) y MIA contesta con la API de Meta.

- Texto: misma lógica que el chat del sitio (herramientas, respuestas cortas, despedida). Ubicación compartida: condición del mar hoy en ese punto. Audio, fotos y otros: responde que por ahora lee texto y ubicaciones.
- Seguridad: cada llamada de Meta se verifica con la firma `X-Hub-Signature-256` (clave secreta de la app); cada mensaje se responde una sola vez aunque Meta reintente.
- Límites: 5 por minuto y 30 por día por número (`MN_WA_LIMITE_DIA`). Meta da 1.000 mensajes de servicio gratis al mes por número de teléfono; desde el 1 de octubre de 2026 cobra los siguientes, y si no hay medio de pago, deja de entregar.
- Credenciales: `configurar_whatsapp.sh` las pide en la Terminal y las guarda solo en el Mac (`whatsapp.json`, permisos 600).
