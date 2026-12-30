# Seguridad de meteoia.cl

GitHub Pages no permite definir cabeceras HTTP. Como el dominio pasa por Cloudflare, las cabeceras se agregan allí.
Esta guía reúne la configuración y el orden en que conviene aplicarla.

## Estado aplicado (17 de diciembre de 2026)

| Ajuste | Estado |
|---|---|
| Regla de cabeceras "Cabeceras de seguridad MeteoIA" (meteoia.cl y www) | Aplicada, CSP en modo bloqueo desde el 17-dic-2026 |
| SSL/TLS | Full (strict) |
| Always Use HTTPS | Activado |
| TLS mínimo | 1.2 |
| HSTS | 6 meses, *Include subdomains*, sin *Preload* |
| DNSSEC | Pendiente (requiere registro DS en NIC Chile) |
| CSP en modo bloqueo | Activa (17-dic-2026), con `upgrade-insecure-requests` |

Revisión con navegador automático después de aplicar la CSP: portada, IA, Pronósticos, Hielos, MONAN, Rutas, Carta
y Desarrollo cargan sin avisos de la política.

El 17 de diciembre de 2026, tras una semana en Report-Only, se revisaron portada, IA, Pronósticos, Hielos, Carta,
CASO SAR, Rutas, WRF + IA, MONAN, Desarrollo y Minera José Ignacio sin ninguna violación, y la política pasó a modo
bloqueo. Para volver atrás basta con renombrar la cabecera a `Content-Security-Policy-Report-Only` en la misma regla.

## 1. Cabeceras de seguridad (Cloudflare)

Panel de Cloudflare → meteoia.cl → **Rules → Transform Rules → Modify Response Header → Create rule**.

- Nombre: `Cabeceras de seguridad MeteoIA`
- Condición: *All incoming requests* (o `Hostname` igual a `meteoia.cl` y `www.meteoia.cl`)
- Acción: **Set static** para cada cabecera de la tabla.

| Cabecera | Valor |
|---|---|
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `X-Frame-Options` | `DENY` |
| `Permissions-Policy` | `geolocation=(self), camera=(), microphone=(), payment=(), usb=()` |
| `Content-Security-Policy` | *(ver sección 2)* |

`X-Frame-Options: DENY` impide que otro sitio muestre MeteoIA dentro de un marco. No afecta a `app/mia_embed.js`
en trombasmarinas.cl, que se carga como script y no como marco.

No se agrega `Cross-Origin-Resource-Policy`: trombasmarinas.cl carga imágenes y el script de MIA desde meteoia.cl.

## 2. Política de contenido (Content-Security-Policy)

La política declara de qué dominios puede cargar el navegador scripts, datos, imágenes y estilos. Si alguien lograra
inyectar código en la página, el navegador no lo dejaría enviar información a un servidor ajeno ni cargar scripts externos.

Valor (una sola línea en Cloudflare):

```
default-src 'self'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://gc.zgo.at; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://server.arcgisonline.com https://*.tile.openstreetmap.org https://gibs.earthdata.nasa.gov https://meteoia.goatcounter.com; connect-src 'self' https://api.open-meteo.com https://marine-api.open-meteo.com https://ensemble-api.open-meteo.com https://gibs.earthdata.nasa.gov https://orion.directemar.cl https://www.shoa.cl https://asistente.meteoia.cl https://trombasmarinas.cl https://meteoia.goatcounter.com https://abacus.jasoncameron.dev https://cloudflareinsights.com https://static.cloudflareinsights.com; media-src 'self'; font-src 'self' data:; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests
```

Origen de cada dominio (revisado en `build/` el 9 de diciembre de 2026 y en el sitio en vivo el 10 de diciembre):

| Directiva | Dominio | Uso |
|---|---|---|
| script-src | static.cloudflareinsights.com, gc.zgo.at | Cloudflare Web Analytics y GoatCounter (`build/estadisticas.js`) |
| img-src | server.arcgisonline.com, *.tile.openstreetmap.org | Mapas base de Leaflet |
| img-src, connect-src | gibs.earthdata.nasa.gov | TSM y anomalía MUR (`build/sst.js`) |
| connect-src | api / marine-api / ensemble-api.open-meteo.com | Pronóstico puntual y CASO SAR |
| connect-src | orion.directemar.cl | Estado de puertos SITPORT |
| connect-src | www.shoa.cl | Boyas SHOA en la portada |
| connect-src | asistente.meteoia.cl | MIA y asistente de Desarrollo |
| connect-src | trombasmarinas.cl | Campos MONAN (`build/plantilla_monan.html`) |
| connect-src | meteoia.goatcounter.com, abacus.jasoncameron.dev | Contadores de visitas |
| connect-src | cloudflareinsights.com | Envío de métricas de Cloudflare Web Analytics |

**Limitación:** las plantillas usan scripts y atributos `style`/`onclick` dentro del HTML, así que la política
necesita `'unsafe-inline'`. Eso reduce la protección contra código inyectado en la misma página, pero la política sigue
impidiendo cargar scripts de otros dominios y enviar datos fuera de la lista. Para quitar `'unsafe-inline'` habría que
mover esos scripts a archivos `.js` o calcular sus hashes en `construir_index.py`.

### Procedimiento

1. Publicar la política como `Content-Security-Policy-Report-Only`. El sitio no cambia y el navegador solo anota en la
   consola lo que habría bloqueado.
2. Recorrer las cinco páginas (portada, Desarrollo, IA, Pronósticos, Hielos), MONAN y la página de rutas, activar cada
   capa y abrir MIA. Revisar la consola (F12) y buscar mensajes `[Report Only] Refused to…`.
3. Agregar a la política cualquier dominio legítimo que aparezca. Cada capa nueva con datos externos también debe
   agregarse aquí.
4. Tras una semana sin avisos, cambiar el nombre de la cabecera a `Content-Security-Policy` y agregar al final
   `; upgrade-insecure-requests` (el navegador la ignora en modo Report-Only).

## 3. HTTPS (Cloudflare)

**SSL/TLS → Overview:** modo *Full (strict)*.

**SSL/TLS → Edge Certificates:**

- *Always Use HTTPS*: activado.
- *Minimum TLS Version*: 1.2.
- *HTTP Strict Transport Security (HSTS)*: activar con `max-age` de 6 meses e *Include subdomains*. No activar *Preload*
  hasta comprobar que todos los subdominios (incluido asistente.meteoia.cl) responden por HTTPS: es difícil de revertir.

**DNS → Settings:** activar DNSSEC y agregar en NIC Chile el registro DS que entrega Cloudflare.

## 4. Páginas Desarrollo y Puertos mineros

Desde el 20 de diciembre de 2026, `dashboard.html` (Desarrollo) y `minera.html` (puertos mineros) son públicas: no se
cifran con StatiCrypt ni pasan por Cloudflare Access. Los casos del módulo CASO SAR se guardan solo en el navegador de
cada usuario, así que la página no expone casos.

Para volver a proteger `minera.html`:

- **Cloudflare Access:** Zero Trust → Access controls → Applications → agregar la ruta `meteoia.cl/minera.html` con la
  política «Autorizados».
- **StatiCrypt (opcional, segunda capa):** crear la variable de repositorio `CIFRAR_MINERA` con valor `1`; la clave es
  el secreto `DESARROLLO_CLAVE`. Debe ser aleatoria y de 16 caracteres o más: el archivo cifrado es público y permite
  probar contraseñas sin límite.

## 5. GitHub

- **Verificación en dos pasos** en la cuenta (Settings → Password and authentication), con app o llave física.
- **Settings → Rules → Rulesets:** regla para `main` que bloquee *force push* y borrado. No exigir pull request: el
  ciclo de publicación y el equipo local envían directamente a `main`.
- **Settings → Code security:** activar *Secret scanning*, *Push protection* y *Dependabot alerts*.
- Las acciones de los flujos están fijadas por commit. `.github/dependabot.yml` propone su actualización una vez al mes.
- Revisar el historial completo con `gitleaks detect` por si alguna clave quedó en un commit antiguo. Si aparece una,
  revocarla y generar otra: borrarla del historial no basta.

## 6. Claves de servicios

- Anthropic (consola → Limits): definir un tope de gasto mensual para la clave usada por `wrf_ia.py`.
- GoatCounter: mantener la clave con permiso de solo lectura de estadísticas.
- Renovar las claves una vez al año o cuando alguien deje de tener acceso al repositorio.

## 7. Asistente local (`mac/asistente_local.py`)

Solo acepta consultas con credenciales desde los dominios de `ORIGENES`. Para probar el sitio en `localhost`, iniciar el
asistente con `MN_ORIGENES_LOCALES=1`.
