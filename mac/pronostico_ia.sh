#!/bin/bash
# PRONÓSTICOS WRF + IA desde este Mac, con la suscripción de Claude (Claude Code), sin costo de API.
# Desde el 14-12-2026 el pronóstico se redacta desde el WRF propio (WRF 4.8.1 que corre el Mac mini M6 con el GFS 0,25°),
# ya no desde los meteogramas del Servicio. El Mac mini publica en el repositorio data/wrf_local.json con la serie horaria
# de cada bahía; este script corre cada hora (minuto 30) y la IA trabaja únicamente cuando aparece una corrida nueva:
#   1. descarga data/wrf_local.json y, si la corrida es nueva, arma por bahía un resumen diario y una tabla cada 3 h;
#   2. le pide a Claude Code (sesión iniciada con su cuenta de Claude) el pronóstico escrito, por zona;
#   3. fija las temperaturas y la precipitación con los valores del modelo y sube el resultado como data/wrf_ia.json.
# Lo ejecuta launchd cada hora a los :30 (si el Mac dormía, al despertar). Se actualiza solo desde el repositorio.
# Prueba sin subir nada: MN_PRUEBA=1 MN_FORZAR=1 bash pronostico_ia.sh
set -u
unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN      # siempre la suscripción, nunca la API pagada
REPO="feliperifo-a11y/meteo_naval"
DIR="$HOME/Library/Application Support/meteo_naval"
TRAB="$DIR/ia"; YO="$DIR/pronostico_ia.sh"
[ -n "${MN_PRUEBA:-}" ] && TRAB="$DIR/ia_prueba"   # la prueba no toca las marcas ni el archivo de la corrida real
CLAUDE="${MN_CLAUDE:-$HOME/.local/bin/claude}"
RAW="https://raw.githubusercontent.com/$REPO/main/data"
mkdir -p "$TRAB/tab"
ts() { date '+%Y-%m-%d %H:%M:%S'; }

# 0. Autoactualización
if [ -z "${MN_ACTUALIZADO:-}" ] && [ -z "${MN_PRUEBA:-}" ]; then
  if curl -fsS --max-time 20 "https://raw.githubusercontent.com/$REPO/main/mac/pronostico_ia.sh" -o "$DIR/nuevo_ia.sh" 2>/dev/null \
     && bash -n "$DIR/nuevo_ia.sh" 2>/dev/null && ! cmp -s "$DIR/nuevo_ia.sh" "$YO"; then
    mv "$DIR/nuevo_ia.sh" "$YO" && chmod +x "$YO"; echo "$(ts) Script IA actualizado"; MN_ACTUALIZADO=1 exec /bin/bash "$YO"
  fi
  rm -f "$DIR/nuevo_ia.sh"
fi
[ -x "$CLAUDE" ] || CLAUDE=$(command -v claude || true)
[ -n "$CLAUDE" ] || { echo "$(ts) ERROR: Claude Code no está instalado"; exit 1; }

# 0b. Borrador de boletín «estilo especialista» (paso aislado, una vez al día entre 09 y 16 h; si falla no afecta lo que sigue)
if [ -z "${MN_PRUEBA:-}" ] && curl -fsS --max-time 20 "https://raw.githubusercontent.com/$REPO/main/mac/borrador_boletin.sh" -o "$DIR/borrador_boletin.sh" 2>/dev/null \
   && bash -n "$DIR/borrador_boletin.sh" 2>/dev/null; then
  TRAB="$TRAB" CLAUDE="$CLAUDE" REPO="$REPO" /bin/bash "$DIR/borrador_boletin.sh" || echo "$(ts) Borrador: terminó con error (sin efecto en WRF + IA)"
fi

# 0c. Traducción al inglés de los textos publicados (paso aislado; trabaja solo si hay textos sin traducir)
traducir_en() {
  [ -z "${MN_PRUEBA:-}" ] || return 0
  curl -fsS --max-time 20 "https://raw.githubusercontent.com/$REPO/main/mac/traducir_en.sh" -o "$DIR/traducir_en.sh" 2>/dev/null && bash -n "$DIR/traducir_en.sh" 2>/dev/null || return 0
  TRAB="$TRAB" CLAUDE="$CLAUDE" REPO="$REPO" /bin/bash "$DIR/traducir_en.sh" || echo "$(ts) Inglés: terminó con error (sin efecto en WRF + IA)"
}
traducir_en

# 1. ¿Hay corrida nueva del WRF propio? (data/wrf_local.json, que publica el Mac mini M6)
curl -fsS --max-time 60 "$RAW/wrf_local.json?t=$(date +%s)" -o "$TRAB/wrf_local.json.nuevo" 2>/dev/null \
  && mv "$TRAB/wrf_local.json.nuevo" "$TRAB/wrf_local.json" \
  || { rm -f "$TRAB/wrf_local.json.nuevo"; echo "$(ts) Sin acceso a wrf_local.json"; exit 0; }
# Serie horaria del dominio antártico (12 + 4 km), que el Mac mini publica unos 40 min después de Chile.
# Es opcional: si no está, se redacta solo Chile y las bases antárticas esperan a la hora siguiente.
curl -fsS --max-time 60 "$RAW/nubes_mia/antartica/wrf_antartica_local.json?t=$(date +%s)" -o "$TRAB/wrf_antartica_local.json.nuevo" 2>/dev/null \
  && mv "$TRAB/wrf_antartica_local.json.nuevo" "$TRAB/wrf_antartica_local.json" \
  || rm -f "$TRAB/wrf_antartica_local.json.nuevo"
touch "$TRAB/marcas.txt"; rm -f "$TRAB/tab/"*.txt
osascript -l JavaScript - "$TRAB" "${MN_FORZAR:-0}" <<'JS' > "$TRAB/preparar.log" 2>&1
ObjC.import('Foundation');
function leer(p) { const s = $.NSString.stringWithContentsOfFileEncodingError(p, 4, null); return s.isNil() ? null : s.js; }
function escribir(p, t) { $(t).writeToFileAtomicallyEncodingError(p, true, 4, null); }
function run(argv) { return preparar(argv[0], argv[1] === '1'); }
// Por bahía: resumen diario (hora de Chile, UTC-3) calculado de la serie horaria y tabla cada 3 h para la IA.
function preparar(T, forzar) {
  // Nombre de la bahía en wrf_local.json → zona y código que usa el sitio (los mismos de las páginas de bahías)
  const SITIO = { 'Arica': ['Zona Norte', 'ARICA_norte_d03'], 'Iquique': ['Zona Norte', 'IQUIQUE_norte_d03'], 'Patache': ['Zona Norte', 'PATACHE_norte_d03'], 'Tocopilla': ['Zona Norte', 'TOCOPILLA_norte_d04'], 'Antofagasta': ['Zona Norte', 'ANTOFAGASTA_norte_d04'], 'Chañaral': ['Zona Central', 'CHANARAL_norte_d05'], 'Caldera': ['Zona Central', 'CALDERA_norte_d05'], 'Huasco': ['Zona Central', 'HUASCO_centro_d06'], 'Coquimbo': ['Zona Central', 'COQUIMBO_centro_d07'], 'Los Vilos': ['Zona Central', 'LOSVILOS_centro_d08'], 'Quintero': ['Zona Central', 'QUINTERO_centro_d08'], 'Valparaíso': ['Zona Central', 'VALPARAISO_centro_d08'], 'San Antonio': ['Zona Central', 'SANANTONIO_centro_d08'], 'Juan Fernández': ['Zona Central', 'ISLAROBINSONCRUSOE_1dom_d01'], 'Constitución': ['Zona Central Sur', 'CONSTITUCION_centro_d06'], 'Lirquén': ['Zona Central Sur', 'LIRQUEN_centro_d09'], 'Talcahuano': ['Zona Central Sur', 'TALCAHUANO_centro_d09'], 'San Vicente': ['Zona Central Sur', 'SANVICENTE_centro_d09'], 'Coronel': ['Zona Central Sur', 'CORONEL_centro_d09'], 'Lota': ['Zona Central Sur', 'LOTA_centro_d09'], 'Lebu': ['Zona Central Sur', 'LEBU_centro_d09'], 'Isla Mocha': ['Zona Central Sur', 'ISLAMOCHA_centro_d06'], 'Puerto Saavedra': ['Zona Central Sur', 'PUERTOSAAVEDRA_centro_d06'], 'Valdivia': ['Zona Central Sur', 'VALDIVIA_centro_d10'], 'Corral': ['Zona Central Sur', 'CORRAL_centro_d10'], 'Puerto Montt': ['Zona Sur', 'PUERTOMONTT_sur_d12'], 'Golfo Coronado': ['Zona Sur', 'GCORONADO_sur_d12'], 'Ancud': ['Zona Sur', 'ANCUD_sur_d12'], 'Castro': ['Zona Sur', 'CASTRO_sur_d12'], 'Quellón': ['Zona Sur', 'QUELLON_sur_d12'], 'Golfo Corcovado': ['Zona Sur', 'GOLFOCORCOVADO_sur_d12'], 'Isla Guafo': ['Zona Sur', 'ISLAGUAFO_sur_d12'], 'Canal Moraleda': ['Zona Sur', 'CMORALEDA_sur_d11'], 'Puerto Chacabuco': ['Zona Sur', 'PUERTOCHACABUCO_sur_d11'], 'Golfo de Penas': ['Zona Sur', 'GOLFOPENAS_sur_d11'], 'Faro Evangelistas': ['Zona Austral', 'FAROEVANGELISTA_sur_d13'], 'Paso Tamar': ['Zona Austral', 'PASOTAMAR_sur_d13'], 'Puerto Natales': ['Zona Austral', 'PUERTONATALES_sur_d11'], 'Primera Angostura': ['Zona Austral', 'PRIMERANGOSTURA_sur_d11'], 'Seno Otway': ['Zona Austral', 'SENOOTWAY_sur_d14'], 'Punta Arenas': ['Zona Austral', 'PUNTAARENAS_sur_d14'], 'Cabo Froward': ['Zona Austral', 'FROWARD_sur_d11'], 'Paso Brecknock': ['Zona Austral', 'BRECKNOCK_sur_d15'], 'Paso Tortuoso': ['Zona Austral', 'TORTUOSO_sur_d11'], 'Puerto Williams': ['Zona Austral', 'PUERTOWILLIAMS_sur_d11'], 'Cabo de Hornos': ['Zona Austral', 'CABODEHORNOS_sur_d11'] };
  const L = JSON.parse(leer(T + '/wrf_local.json') || '{}');
  if (!L.ciclo || !(L.bahias || []).length) return 'cambios 0 (wrf_local.json sin corrida)';
  // Bases antárticas: vienen del dominio antártico, que tiene su propio ciclo (se marca por bahía).
  const ANT = { 'Bahía Fildes': 'A_FILDES_Antartica_d02', 'Base Prat': 'A_BASEPRAT_Antartica_d02', 'Isla Decepción': 'A_DECEPCION_Antartica_d02',
    'Bahía Whisky': 'A_BAHIAWHISKY_Antartica_d02', 'Base O’Higgins': 'A_BASEOHIGGINS_Antartica_d02', 'Paso Antarctic': 'A_ANTARCTIC_Antartica_d02',
    'Caleta Snow': 'A_CALETASNOW_Antartica_d02', 'Estrecho Gerlache': 'A_GERLACHE_Antartica_d02', 'Bahía Paraíso': 'A_BAHIAPARAISO_Antartica_d02',
    'Base Yelcho': 'A_BAHIASOUTH_Antartica_d02', 'Base Esperanza': 'A_ESPERANZA_Antartica', 'Base Marambio': 'A_MARAMBIO_Antartica',
    'Estación Palmer': 'A_PALMER_Antartica', 'Base Carvajal': 'A_CARVAJAL_Antartica', 'Estación Rothera': 'A_ROTHERA_Antartica' };
  Object.keys(ANT).forEach(n => SITIO[n] = ['Zona Antártica', ANT[n]]);
  L.bahias.forEach(b => b._ciclo = L.ciclo);
  try { const A = JSON.parse(leer(T + '/wrf_antartica_local.json') || '{}');
    if (A.ciclo) (A.bahias || []).forEach(b => { if (ANT[b.nombre]) L.bahias.push(Object.assign({}, b, { _ciclo: A.ciclo })); }); } catch (e) {}
  const ciclos = {};
  const marcas = {}; (leer(T + '/marcas.txt') || '').split('\n').filter(Boolean).forEach(l => { const i = l.indexOf('|'); marcas[l.slice(0, i)] = l.slice(i + 1); });
  const pad = n => String(n).padStart(2, '0'), r1 = x => x == null ? '–' : String(Math.round(x * 10) / 10).replace('.', ',');
  const ROSA = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const rumbo = g => g == null ? '–' : ROSA[Math.round(((g % 360) + 360) % 360 / 22.5) % 16];
  const chile = s => new Date(Date.parse(String(s).replace(' ', 'T') + 'Z') - 3 * 3600e3);   // usar getUTC*
  const fecha = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  const ini = L.ciclo.replace(/^(\d{4})(\d\d)(\d\d)(\d\d).*$/, '$1-$2-$3T$4');
  const filas = [], cambios = [], dias = {};
  let regional = '';
  const fuera = [];
  for (const b0 of L.bahias) {
    const s = SITIO[b0.nombre]; if (!b0.codigo && !s) { fuera.push(b0.nombre); continue; }
    const b = Object.assign({}, b0, { codigo: b0.codigo || s[1], zona: s ? s[0] : b0.zona });
    ciclos[b.codigo] = b._ciclo;
    const iniB = b._ciclo.replace(/^(\d{4})(\d\d)(\d\d)(\d\d).*$/, '$1-$2-$3T$4');
    const p = b.punto || {}, apto = p.confiable !== false && p.sobre_mar !== false;
    filas.push([b.zona, b.nombre, b.codigo, b.resolucion || '', apto ? 1 : 0].join('|'));
    const H = (b.horas || []).slice().sort((x, y) => x.hora < y.hora ? -1 : 1);
    const g = {};
    H.forEach((h, i) => { const f = fecha(chile(h.hora)); (g[f] = g[f] || []).push(Object.assign({ i }, h)); });
    dias[b.codigo] = Object.keys(g).sort().filter(f => g[f].length >= 6).map(f => {
      const x = g[f], T2 = x.map(h => h.temp_c).filter(v => v != null), V = x.map(h => h.viento_kt).filter(v => v != null);
      const R = x.filter(h => h.i > 0 && h.racha_kt > 0).map(h => h.racha_kt);   // la hora 0 trae racha 0
      const sum = k => Math.round(x.reduce((s, h) => s + (h[k] || 0), 0) * 10) / 10;
      return { fecha: f, horas: x.length, temp_min: T2.length ? Math.round(Math.min(...T2)) : null, temp_max: T2.length ? Math.round(Math.max(...T2)) : null,
               viento_max_kt: V.length ? Math.round(Math.max(...V)) : null, racha_max_kt: R.length ? Math.round(Math.max(...R)) : null,
               precip_mm: sum('precip_mm'), nieve_mm: sum('nieve_mm') };
    });
    if (!regional && (b.regional || []).length) regional = 'Anticiclón del Pacífico según el modelo (hora UTC: centro, presión): ' +
      b.regional.filter(r => r.anticiclon).map(r => `${r.hora.slice(8, 10)}/${r.hora.slice(11, 13)}Z ${Math.abs(r.anticiclon.lat).toFixed(1)}°S ${Math.abs(r.anticiclon.lon).toFixed(1)}°W ${Math.round(r.anticiclon.hpa)} hPa`).join('; ');
    if (!apto || !dias[b.codigo].length) continue;
    if (forzar || marcas[b.codigo] !== b._ciclo) cambios.push([b.zona, b.nombre, b.codigo].join('|'));
    const t = [`### ${b.nombre} (codigo ${b.codigo}) · malla ${b.resolucion || '–'} · punto del modelo ${Math.abs(p.lat || 0).toFixed(2)}°S ${Math.abs(p.lon || 0).toFixed(2)}°W, a ${r1(p.dist_km)} km de la bahía`,
      `inicializacion_utc: ${iniB}`,
      'Resumen diario (hora de Chile; temperaturas y precipitación definitivas, calculadas de la serie horaria):'];
    dias[b.codigo].forEach(d => t.push(`- ${d.fecha} (${d.horas} h): T mín ${d.temp_min} °C, T máx ${d.temp_max} °C, viento máx ${d.viento_max_kt} kt, racha máx ${d.racha_max_kt == null ? '–' : d.racha_max_kt + ' kt'}, precipitación ${r1(d.precip_mm)} mm` + (d.nieve_mm > 0 ? `, nieve ${r1(d.nieve_mm)} mm` : '')));
    t.push('Serie cada 3 h (hora de Chile) | viento 10 m: dirección (grados y rumbo) e intensidad kt | racha kt | T 2 m °C | HR % | presión NMM hPa | nubes baja/media/alta % | pp 3 h mm | z500 m | T850 °C | viento 500 hPa');
    H.forEach((h, i) => {
      const d = chile(h.hora); if (d.getUTCHours() % 3) return;
      const pp = H.slice(Math.max(0, i - 2), i + 1).reduce((s, q) => s + (q.precip_mm || 0), 0), nb = h.nubosidad || {}, a = h.altura || {};
      t.push(`${pad(d.getUTCDate())}/${pad(d.getUTCHours())}h | ${h.viento_dir == null ? '–' : Math.round(h.viento_dir)}° ${rumbo(h.viento_dir)} ${r1(h.viento_kt)} | ${i > 0 && h.racha_kt > 0 ? r1(h.racha_kt) : '–'} | ${r1(h.temp_c)} | ${h.humedad ?? '–'} | ${r1(h.presion_hpa)} | ${nb.baja ?? '–'}/${nb.media ?? '–'}/${nb.alta ?? '–'} | ${r1(pp)} | ${a.z500 ?? '–'} | ${r1(a.t850)} | ${a.d500 == null ? '–' : rumbo(a.d500)} ${a.v500 ?? '–'} kt`);
    });
    escribir(T + '/tab/' + b.codigo + '.txt', t.join('\n') + '\n');
  }
  escribir(T + '/bahias.txt', filas.join('\n') + '\n');
  escribir(T + '/cambios.txt', cambios.length ? cambios.join('\n') + '\n' : '');
  escribir(T + '/dias.json', JSON.stringify(dias));
  escribir(T + '/ciclos.json', JSON.stringify(ciclos));
  escribir(T + '/regional.txt', regional);
  return 'cambios ' + cambios.length + ' (corrida ' + L.ciclo + (fuera.length ? '; sin código en el sitio: ' + fuera.join(', ') : '') + ')';
}
JS
N=$(tail -1 "$TRAB/preparar.log" | sed -nE 's/^cambios ([0-9]+).*/\1/p'); N=${N:-0}
[ "$N" -gt 0 ] || { echo "$(ts) Sin corrida nueva ($(tail -1 "$TRAB/preparar.log"))"; exit 0; }
echo "$(ts) WRF propio: $(tail -1 "$TRAB/preparar.log")"

INSTR='Eres meteorólogo marino. Para cada bahía recibes la salida del modelo WRF 4.8.1 (ARW) propio, corrido en un equipo local con condiciones iniciales del GFS 0,25°: malla de 3 km entre Coquimbo y Puerto Chacabuco y de 12 km en el resto; en la Península Antártica, dominio propio de 12 km con malla de 4 km en las Shetland del Sur y el estrecho de Gerlache. Cada bahía trae un resumen diario calculado de la serie horaria y una tabla cada 3 horas en hora de Chile (UTC-3): viento a 10 m (dirección desde donde sopla, en grados y rumbo, e intensidad en nudos), racha, temperatura y humedad relativa a 2 m, presión a nivel del mar, fracción de nubes baja, media y alta, precipitación acumulada en 3 horas, altura de 500 hPa, temperatura de 850 hPa y viento en 500 hPa. Al comienzo va la posición del anticiclón del Pacífico según el modelo.
Para cada bahía, y solo para los días que trae su resumen diario:
- situacion_sinoptica: una o dos frases deducidas de los datos (tendencia de presión, altura de 500 hPa, temperatura de 850 hPa, viento en altura, precipitación y posición del anticiclón); usa dorsal o vaguada en altura, baja segregada, sistema frontal, vaguada costera o alta presión solo si los datos lo respaldan; si la señal es débil, dilo.
- nubosidad: exactamente "Cubierto", "Nublado", "Parcial" o "Despejado", según la fracción de nubes del día (la mayor de las tres capas); nubosidad_detalle opcional y breve (ej. "nubosidad baja en la mañana").
- viento: dirección en rosa de 8 o 16 rumbos, desde donde sopla, e intensidad en rangos de nudos al estilo boletín (ej. "S/SW 10/15 kt, aumentando a 15/20 kt en la tarde"), con los valores de la tabla; el límite superior del rango no debe pasar del viento máximo del día; menciona rachas solo si la tabla las muestra claramente sobre el viento sostenido.
- precipitacion: solo si el resumen del día trae precipitación mayor que 0, con su total (ej. "Lloviznas débiles, 1,6 mm"); si es 0, cadena vacía.
- inicializacion_utc: la que indica cada bahía.
Las temperaturas máxima y mínima no se redactan: se toman del resumen diario.
No inventes datos que la tabla no muestre. Español técnico y breve.'

ESQUEMA='{"type":"object","properties":{"bahias":{"type":"array","items":{"type":"object","properties":{"codigo":{"type":"string"},"inicializacion_utc":{"type":"string"},"situacion_sinoptica":{"type":"string"},"dias":{"type":"array","items":{"type":"object","properties":{"fecha":{"type":"string"},"nubosidad":{"type":"string","enum":["Cubierto","Nublado","Parcial","Despejado"]},"nubosidad_detalle":{"type":"string"},"viento":{"type":"string"},"precipitacion":{"type":"string"}},"required":["fecha","nubosidad","viento"]}}},"required":["codigo","situacion_sinoptica","dias"]}}},"required":["bahias"]}'

# Climatología del Derrotero por bahía (la publica GitHub con el sitio): contexto regional para la IA, no datos del modelo
curl -fsS --max-time 30 "https://meteoia.cl/data/clima_derrotero_wrf.json?t=$(date +%s)" -o "$TRAB/clima_wrf.json" 2>/dev/null \
  || curl -fsS --max-time 30 "https://feliperifo-a11y.github.io/meteo_naval/data/clima_derrotero_wrf.json" -o "$TRAB/clima_wrf.json" 2>/dev/null \
  || rm -f "$TRAB/clima_wrf.json"
clima_de() {   # códigos de las bahías del grupo → texto breve por zona del Derrotero
  [ -s "$TRAB/clima_wrf.json" ] || return 0
  osascript -l JavaScript - "$TRAB/clima_wrf.json" "$@" <<'JS' 2>/dev/null
ObjC.import('Foundation');
function run(argv) {
  const s = $.NSString.stringWithContentsOfFileEncodingError(argv[0], 4, null); if (s.isNil()) return '';
  const d = JSON.parse(s.js), grupos = [], idx = {};
  argv.slice(1).forEach(c => { const z = (d.bahias || {})[c]; if (!z) return;
    const k = z.zona + '|' + (z.observaciones_del_mes || []).join('|');
    if (idx[k] == null) { idx[k] = grupos.length; grupos.push({ z, cods: [] }); } grupos[idx[k]].cods.push(c); });
  return grupos.map(g => { const z = g.z; return '- ' + z.zona + ' (' + z.volumen + '; códigos ' + g.cods.join(', ') + '): ' + z.resumen + ' Vientos: ' + z.vientos + ' Temporales: ' + z.temporales +
    (z.senales_de_mal_tiempo ? ' Señales: ' + z.senales_de_mal_tiempo : '') + ((z.observaciones_del_mes || []).length ? ' Para este mes: ' + z.observaciones_del_mes.join(' ') : ''); }).join('\n');
}
JS
}

# 3. Una consulta por zona, en grupos de hasta 6 bahías (pocas consultas = menos uso del cupo)
rm -f "$TRAB/res_"*.json
cut -d'|' -f1 "$TRAB/cambios.txt" | awk '!v[$0]++' > "$TRAB/zonas.txt"
while IFS= read -r zona; do
  grep "^$zona|" "$TRAB/cambios.txt" | cut -d'|' -f3 > "$TRAB/lista.txt"
  slug=$(echo "$zona" | tr ' ' '_' | iconv -f UTF-8 -t ASCII//TRANSLIT 2>/dev/null | tr -cd 'A-Za-z_'); g=0
  while [ -s "$TRAB/lista.txt" ]; do
    g=$((g+1)); COD=$(head -6 "$TRAB/lista.txt"); tail -n +7 "$TRAB/lista.txt" > "$TRAB/lista2.txt"; mv "$TRAB/lista2.txt" "$TRAB/lista.txt"
    DATOS=$(for c in $COD; do cat "$TRAB/tab/$c.txt"; echo; done)
    CLIMA=$(clima_de $COD)
    [ -n "$CLIMA" ] && CLIMA="

Contexto climatológico del Derrotero de la Costa de Chile para estas bahías (no son datos del modelo). Úsalo solo para interpretar y redactar la situación sinóptica con criterio regional, por ejemplo la evolución típica de un temporal; no agregues viento, precipitación ni fenómenos que los datos no muestren:
$CLIMA"
    ( cd "$TRAB" && "$CLAUDE" -p "$INSTR

$(cat "$TRAB/regional.txt")

$DATOS${CLIMA:-}" --output-format json --json-schema "$ESQUEMA" < /dev/null > "$TRAB/res_${slug}_$g.json" 2> "$TRAB/err_${slug}_$g.txt" ) \
      && echo "$(ts) IA: $zona ($g) listo" || echo "$(ts) IA: $zona ($g) falló ($(cat "$TRAB/err_${slug}_$g.txt" "$TRAB/res_${slug}_$g.json" 2>/dev/null | tr -d '\n' | head -c 300))"
  done
done < "$TRAB/zonas.txt"

# 4. Fusión con el archivo anterior (JavaScript de macOS) y subida
ACTUAL="$TRAB/wrf_ia.json"
[ -s "$ACTUAL" ] || curl -fsS --max-time 30 "$RAW/wrf_ia.json" -o "$ACTUAL" 2>/dev/null || echo '{}' > "$ACTUAL"
osascript -l JavaScript - "$TRAB" <<'JS' > "$TRAB/fusion.log" 2>&1
ObjC.import('Foundation');
function leer(p) { const s = $.NSString.stringWithContentsOfFileEncodingError(p, 4, null); return s.isNil() ? null : s.js; }
function escribir(p, t) { $(t).writeToFileAtomicallyEncodingError(p, true, 4, null); }
function listar(p) { return (ObjC.unwrap($.NSFileManager.defaultManager.contentsOfDirectoryAtPathError(p, null)) || []).map(x => ObjC.unwrap(x)); }
function run(argv) { return fusionar(argv[0]); }
// Arma data/wrf_ia.json con las bahías del WRF propio. Temperaturas, precipitación y máximos de viento salen del modelo,
// no del texto de la IA. Una bahía que falla conserva el pronóstico anterior (si también es del WRF propio) y lo dice.
function fusionar(T) {
  const ahora = new Date().toISOString().replace(/\.\d+Z$/, 'Z'), MODELO_IA = 'Claude (suscripción, Claude Code)';
  const L = JSON.parse(leer(T + '/wrf_local.json') || '{}');
  let act = {}; try { act = JSON.parse(leer(T + '/wrf_ia.json') || '{}'); } catch (e) {}
  const previo = {}; if (act.origen === 'wrf_propio') (act.bahias || []).forEach(b => previo[b.codigo] = b);   // nunca se mezcla con el Servicio
  const dias = JSON.parse(leer(T + '/dias.json') || '{}');
  const ptos = {}; (L.bahias || []).forEach(b => ptos[b.nombre] = b.punto || null);
  try { (JSON.parse(leer(T + '/wrf_antartica_local.json') || '{}').bahias || []).forEach(b => { if (!(b.nombre in ptos)) ptos[b.nombre] = b.punto || null; }); } catch (e) {}
  const ciclos = JSON.parse(leer(T + '/ciclos.json') || '{}');
  const cambios = (leer(T + '/cambios.txt') || '').trim().split('\n').filter(Boolean).map(l => l.split('|')[2]);
  const nuevos = {};
  listar(T).filter(f => /^res_.*\.json$/.test(f)).forEach(f => {
    try { const r = JSON.parse(leer(T + '/' + f)); const so = r.structured_output || (typeof r.result === 'string' ? JSON.parse(r.result) : null);
      (so && so.bahias || []).forEach(b => { nuevos[b.codigo] = b; }); } catch (e) {}
  });
  const marcas = {}; (leer(T + '/marcas.txt') || '').split('\n').filter(Boolean).forEach(l => { const i = l.indexOf('|'); marcas[l.slice(0, i)] = l.slice(i + 1); });
  const BAH = (leer(T + '/bahias.txt') || '').trim().split('\n').filter(Boolean).map(l => l.split('|'));
  let ok = 0;
  const bahias = BAH.map(([zona, nombre, cod, res, apto]) => {
    const base = { zona, nombre, codigo: cod, resolucion: res || null, punto: ptos[nombre] || null };
    if (apto !== '1') return { ...base, error: 'no se publica: la malla de 12 km no resuelve el agua en este lugar' };
    const n = nuevos[cod], D = dias[cod] || [];
    if (n && D.length) {
      const porFecha = {}; (n.dias || []).forEach(d => porFecha[d.fecha] = d);
      const ds = D.filter(d => porFecha[d.fecha]).map(d => { const x = porFecha[d.fecha];
        return { fecha: d.fecha, nubosidad: x.nubosidad, nubosidad_detalle: x.nubosidad_detalle || '', viento: x.viento,
                 precipitacion: d.precip_mm > 0 ? (x.precipitacion || `${String(d.precip_mm).replace('.', ',')} mm`) : '',
                 precip_mm: d.precip_mm, temp_max: d.temp_max, temp_min: d.temp_min, viento_max_kt: d.viento_max_kt, racha_max_kt: d.racha_max_kt }; });
      const cb = ciclos[cod] || L.ciclo;
      if (ds.length) { ok++; marcas[cod] = cb;
        return { ...base, ciclo: cb, pronostico: { inicializacion_utc: n.inicializacion_utc || cb.replace(/^(\d{4})(\d\d)(\d\d)(\d\d).*$/, '$1-$2-$3T$4'),
          situacion_sinoptica: n.situacion_sinoptica, dias: ds }, generado: ahora, modelo_ia: MODELO_IA, error: null }; }
    }
    const p = previo[cod] || {}, falla = cambios.includes(cod);
    return { ...p, ...base, error: falla ? (p.pronostico ? 'pronóstico de la corrida anterior' : 'no se pudo generar') : (p.error || null) };
  });
  if (!ok) return 'nuevos 0';   // nada nuevo: no se reescribe ni se sube; se reintenta en la próxima hora
  escribir(T + '/marcas.txt', Object.entries(marcas).map(([k, v]) => k + '|' + v).join('\n') + '\n');
  escribir(T + '/wrf_ia.json', JSON.stringify({ actualizado: ahora, modelo_ia: MODELO_IA, origen: 'wrf_propio', ciclo: L.ciclo, plazo_h: L.plazo_h || null,
    resolucion: L.resolucion || null, fuente: [L.modelo, L.condiciones_iniciales && 'condiciones iniciales ' + L.condiciones_iniciales, L.corrido_en].filter(Boolean).join(' · '),
    estado: { nuevos: ok }, bahias }));
  return 'nuevos ' + ok;
}
JS
echo "$(ts) Fusión: $(tail -1 "$TRAB/fusion.log")"
NUEVOS=$(tail -1 "$TRAB/fusion.log" | sed -nE 's/^nuevos ([0-9]+).*/\1/p'); NUEVOS=${NUEVOS:-0}
[ -n "${MN_PRUEBA:-}" ] && { echo "$(ts) PRUEBA: resultado en $ACTUAL"; exit 0; }
[ "$NUEVOS" -gt 0 ] || { echo "$(ts) Nada nuevo que subir"; exit 0; }

TOKEN=$(security find-generic-password -s meteo_naval_github -a meteo_naval -w 2>/dev/null) || { echo "$(ts) ERROR: sin token de GitHub"; exit 1; }
API="https://api.github.com/repos/$REPO/contents/data/wrf_ia.json"
H1="Authorization: Bearer $TOKEN"; H2="Accept: application/vnd.github+json"
SHA=$(curl -fs --max-time 30 -H "$H1" -H "$H2" "$API?ref=main" | grep -m1 '"sha"' | sed -E 's/.*"sha": *"([^"]+)".*/\1/')
printf '{"message":"Pronósticos WRF + IA %s (equipo local)","branch":"main","content":"%s"%s}' "$(date -u +%Y-%m-%dT%H:%MZ)" \
  "$(base64 -i "$ACTUAL" | tr -d '\n')" "${SHA:+,\"sha\":\"$SHA\"}" > "$TRAB/cuerpo.json"
COD=$(curl -sS --max-time 60 -o "$TRAB/respuesta.json" -w '%{http_code}' -X PUT -H "$H1" -H "$H2" --data-binary @"$TRAB/cuerpo.json" "$API")
[ "$COD" = "200" ] || [ "$COD" = "201" ] && echo "$(ts) OK: pronósticos subidos" || echo "$(ts) ERROR: GitHub respondió $COD"
traducir_en   # los textos de la corrida nueva
