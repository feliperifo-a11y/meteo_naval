// ============================ Caso SAR (fase 1): cuadro ambiental y ventanas de operación ============================
// Herramienta de apoyo en validación. El coordinador marca la posición del caso y obtiene, para ese punto: posición,
// subárea METAREA, distrito SAR y centros cercanos; condiciones actuales y pronóstico (Open-Meteo: ECMWF IFS 9 km y GFS para
// viento y visibilidad; Météo-France para oleaje, temperatura del agua y corrientes); observaciones cercanas; avisos que
// afectan la posición; horas de luz, y una línea de tiempo de 72 h por tipo de medio con umbrales editables.
const SAR_MEDIOS_BASE = [
  { id: 'menor', nombre: 'Embarcación menor (bote / semirrígido)', viento: 20, ola: 2.0, vis: null },
  { id: 'lancha', nombre: 'Lancha patrullera', viento: 30, ola: 3.0, vis: null },
  { id: 'opv', nombre: 'Patrullero / OPV', viento: 45, ola: 5.0, vis: null },
  { id: 'helo', nombre: 'Helicóptero', viento: 40, ola: null, vis: 1.5 }
];
// Límite superior realista del tiempo de supervivencia en el agua con ropa normal, desde la entrada al agua.
// Valores leídos del gráfico del Manual IAMSAR: vol. III ed. 2022, sección 12 (pág. 12-33), igual a vol. II ed. 2016, fig. N-14 (±1 h).
// El gráfico cubre de 2 a 20 °C. No es un tiempo de búsqueda recomendado (IAMSAR vol. II, 3.8.6).
const SAR_SUPERVIVENCIA = [[2, 7], [4, 8], [6, 10], [8, 12.5], [10, 15], [12, 18.3], [14, 22.2], [16, 27.2], [18, 33.5], [20, 40]];
function sarLimiteSupervivencia(t) {
  if (t == null || !isFinite(t)) return null;
  if (t > 20) return { sobre20: true };
  if (t < 2) return { horas: SAR_SUPERVIVENCIA[0][1], bajo2: true };
  for (let i = 1; i < SAR_SUPERVIVENCIA.length; i++) {
    const [t0, h0] = SAR_SUPERVIVENCIA[i - 1], [t1, h1] = SAR_SUPERVIVENCIA[i];
    if (t <= t1) return { horas: h0 + (h1 - h0) * (t - t0) / (t1 - t0) };
  }
  return { horas: 40 };
}
// Abatimiento (deriva causada por el viento) como fracción de la velocidad del viento, hacia sotavento.
// Personas en el agua: sin abatimiento (IAMSAR ed. 2022, vol. III, pág. 12-4). Balsas: gráfico de la pág. 12-5 (lectura aproximada).
const SAR_OBJETOS = {
  piw: { nombre: 'Persona en el agua', k: 0, nota: 'sin abatimiento (IAMSAR vol. III, 12-4)' },
  balsa: { nombre: 'Balsa salvavidas sin ancla flotante', k: 0.072 },
  balsa_lastre: { nombre: 'Balsa con sistema de lastre perfeccionado', k: 0.043 },
  balsa_ancla: { nombre: 'Balsa con ancla flotante', k: 0.032 },
  balsa_capota: { nombre: 'Balsa con ancla flotante y capota plegada', k: 0.022 },
  otro: { nombre: 'Otro objeto (indicar % del viento)', k: null }
};
// Desplaza una posición una distancia (mn) en un rumbo (°).
function sarMover(lat, lon, rumbo, mn) {
  const r = Math.PI / 180, d = mn / 3440.065, la1 = lat * r, lo1 = lon * r, b = rumbo * r;
  const la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(b));
  const lo2 = lo1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la1), Math.cos(d) - Math.sin(la1) * Math.sin(la2));
  return [la2 / r, lo2 / r];
}
const SAR_DISTRITOS = [[-26.0556, 'I'], [-34.6833, 'II'], [-40.2417, 'III'], [-48.8167, 'IV'], [-90, 'V']];
function sarMillas(a, b) {
  const r = Math.PI / 180, dla = (b[0] - a[0]) * r, dlo = (b[1] - a[1]) * r;
  const h = Math.sin(dla / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dlo / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.sqrt(h));
}
function sarRumbo(a, b) {
  const r = Math.PI / 180, y = Math.sin((b[1] - a[1]) * r) * Math.cos(b[0] * r);
  const x = Math.cos(a[0] * r) * Math.sin(b[0] * r) - Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos((b[1] - a[1]) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
function sarDM(v, pos, neg) {
  const dm = Math.round(Math.abs(v) * 600), g = Math.floor(dm / 600), m = (dm - g * 600) / 10;   // redondeo a 0,1′ sin dar 60,0′
  return `${g}°${m.toFixed(1).replace('.', ',').padStart(4, '0')}′ ${v < 0 ? neg : pos}`;
}
// Admite "-36.5", "36,5 S", "36 30.0 S", "36°30,0'S", "36 30 15 S".
// Minutos o segundos de 60 o más en alguna de las coordenadas del texto (admite latitud y longitud juntas).
function sarCoordSexagesimalMala(txt) {
  return String(txt).toUpperCase().replace(/,(?=\d)/g, '.').split(/[NSEWO\/;]/).some(p => (p.match(/\d+(?:\.\d+)?/g) || []).slice(1).some(n => Number(n) >= 60));
}
function sarLeerCoord(txt, esLat) {
  if (!txt) return NaN;
  const t = String(txt).trim().toUpperCase().replace(/,/g, '.');
  const neg = /[SWO]$/.test(t) || t.startsWith('-');
  const nums = (t.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  if (!nums.length) return NaN;
  if (sarCoordSexagesimalMala(t)) return NaN;   // 61 minutos o segundos: casi siempre un error de digitación
  let v = nums[0] + (nums[1] || 0) / 60 + (nums[2] || 0) / 3600;
  if (neg) v = -v;
  if (!/[NSEWO]$/.test(t) && !t.startsWith('-') && !t.startsWith('+')) v = esLat ? -Math.abs(v) : -Math.abs(v); // Chile: S y W por defecto
  return (esLat ? Math.abs(v) <= 90 : Math.abs(v) <= 180) ? v : NaN;
}
function sarDentroAnillo(p, anillo) {
  let dentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i], [xj, yj] = anillo[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}
function sarDentroGeom(lonlat, g) {
  if (!g) return false;
  if (g.type === 'FeatureCollection') return g.features.some(f => sarDentroGeom(lonlat, f.geometry));
  if (g.type === 'Feature') return sarDentroGeom(lonlat, g.geometry);
  if (g.type === 'GeometryCollection') return g.geometries.some(x => sarDentroGeom(lonlat, x));
  const polis = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polis.some(pl => sarDentroAnillo(lonlat, pl[0]) && !pl.slice(1).some(h => sarDentroAnillo(lonlat, h)));
}
// Dentro del polígono o a menos de "mn" millas (franjas costeras angostas, como las de marejadas).
function sarCercaGeom(lat, lon, g, mn) {
  if (sarDentroGeom([lon, lat], g)) return true;
  const dLa = mn / 60, dLo = mn / 60 / Math.cos(lat * Math.PI / 180);
  for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; if (sarDentroGeom([lon + dLo * Math.sin(a), lat + dLa * Math.cos(a)], g)) return true; }
  return false;
}
function sarHoraLocal(d) { return d.toLocaleString('sv-SE', { timeZone: 'America/Santiago' }).slice(0, 13).replace(' ', 'T') + ':00'; }
// Las horas del formulario y de los modelos son siempre de Chile continental, aunque el equipo use otra zona horaria.
function sarMsChile(txt) {
  if (!txt) return NaN;
  const base = Date.parse(txt.slice(0, 16) + ':00Z'); if (isNaN(base)) return NaN;
  const local = ms => Date.parse(new Date(ms).toLocaleString('sv-SE', { timeZone: 'America/Santiago' }).replace(' ', 'T') + 'Z');
  let ms = base; for (let i = 0; i < 2; i++) ms += base - local(ms);
  return ms;
}
function sarIsoChile(ms) { return new Date(ms).toLocaleString('sv-SE', { timeZone: 'America/Santiago' }).slice(0, 16).replace(' ', 'T'); }
// Denominación del estado del mar según la escala de la Armada (hasta 6 m, que es lo definido en el sitio).
function sarEstadoMar(m) { return m == null ? '' : m < 0.5 ? 'Rizada' : m < 1.25 ? 'Marejadilla' : m < 2.5 ? 'Marejada' : m < 4 ? 'Gruesa' : m <= 6 ? 'Muy gruesa' : ''; }
// Compara un bloque de 3 h con los umbrales del medio: peor relación entre valor y umbral, y la variable que restringe.
function sarNivelMedio(m, b) {
  const r = [], n = (v, d = 0) => Number(v).toFixed(d).replace('.', ',');
  if (m.viento) { const raf = m.id === 'helo' && b.rafaga != null, v = raf ? b.rafaga : b.viento; if (v != null) r.push([v / m.viento, `${raf ? 'ráfaga' : 'viento'}, ${n(v)} kt de ${n(m.viento)}`]); }
  if (m.ola && b.ola != null) r.push([b.ola / m.ola, `ola, ${n(b.ola, 1)} m de ${n(m.ola, 1)}`]);
  if (m.vis && b.vis != null) r.push([m.vis / Math.max(b.vis / 1000, 0.01), `visibilidad, ${n(b.vis / 1000, 1)} km (mínimo ${n(m.vis, 1)})`]);
  if (!r.length) return { k: 'sd', limita: 'sin datos' };
  const x = r.sort((p, q) => q[0] - p[0])[0];
  return { k: x[0] <= 0.8 ? 'ok' : x[0] <= 1 ? 'lim' : 'no', limita: x[1] };
}
// Textos del Derrotero en que la extracción perdió un número ("entre 15 y metros").
function sarTextoIncompleto(t) { return /(?:\by|(?<!par |cientos |decenas |centenares |miles )\bde) metros\b/i.test(t || ''); }
function sarFmtHora(iso) { return iso.slice(11, 16); }
function sarFmtDia(iso) { return new Date(iso.slice(0, 10) + 'T12:00:00').toLocaleDateString('es-CL', { weekday: 'short', day: '2-digit', month: 'short' }).replace(/\./g, ''); }
function sarCompas(g) { return g == null ? '–' : ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][Math.round(((g % 360) + 360) % 360 / 22.5) % 16]; }

// Avisos que cubren la posición (o pasan a menos de 5 mn) y, aparte, los publicados sin zona: el lector no pudo interpretar
// el documento, así que no se sabe si alcanzan la posición. Nunca se omiten en silencio.
function sarAvisosEn(lat, lon, lista, estado, ahora) {
  const avisos = [], sinZona = [];
  for (const { a } of lista) {
    const zonas = (a.zonas || []).filter(z => z.geom);
    if (!zonas.length) { sinZona.push(a); continue; }
    for (const z of zonas) { const e = estado(z, ahora); if (e.k !== 'X' && sarCercaGeom(lat, lon, z.geom, 5)) avisos.push({ a, z, e }); }
  }
  return { avisos, sinZona };
}

// Fases de emergencia según la Directiva SAR 2021 (Ord. N° 12600/287, anexo A, sección IV.B).
const SAR_FASES = {
  incertidumbre: { nombre: 'Incertidumbre', sigla: 'INCERFA', color: '#d9a400', def: 'Existen dudas acerca de la seguridad de una aeronave o de un buque y de las personas a bordo.' },
  alerta: { nombre: 'Alerta', sigla: 'ALERFA', color: '#ff7a00', def: 'Se teme por la seguridad de una aeronave o de un buque y de las personas a bordo.' },
  peligro: { nombre: 'Peligro', sigla: 'DETRESFA', color: '#d32f2f', def: 'Existen motivos justificados para creer que un buque u otra nave, incluida una aeronave o una persona, están amenazados por un peligro grave e inminente y necesitan auxilio inmediato.' }
};
const SAR_SIN_FASE = { nombre: 'Sin fase declarada', color: '#6b7a8c', def: 'El coordinador declara la fase en la etapa de acción inicial, según el grado de preocupación.' };
const sarFase = f => SAR_FASES[f] || SAR_SIN_FASE;
function sarIcono(color, n) {
  return L.divIcon({ className: 'sar-marca', iconSize: [34, 34], iconAnchor: [17, 17],
    html: `<svg width="34" height="34" viewBox="0 0 34 34"><circle cx="17" cy="17" r="13" fill="rgba(255,255,255,.35)" stroke="${color}" stroke-width="3"/><path d="M17 1v8M17 25v8M1 17h8M25 17h8" stroke="${color}" stroke-width="3"/><text x="17" y="21.5" text-anchor="middle" font-size="12" font-weight="700" font-family="system-ui,Arial" fill="${color}">${n}</text></svg>` });
}
// Casos guardados en este navegador (los lee también el mapa principal).
const SAR_CLAVE = 'meteoia_casos_sar';
function sarLeerCasos() {
  try {
    let l = JSON.parse(localStorage.getItem(SAR_CLAVE) || 'null');
    if (!Array.isArray(l)) l = [];
    const v = JSON.parse(localStorage.getItem('meteoia_caso_sar') || 'null');   // formato anterior: un solo caso
    if (v && isFinite(v.lat)) {
      const n = Math.max(0, ...l.map(c => c.n || 0)) + 1;
      l.push({ id: 'c' + Date.now().toString(36), nombre: 'Caso ' + n, n, fase: null, ...v });
      localStorage.setItem(SAR_CLAVE, JSON.stringify(l)); localStorage.removeItem('meteoia_caso_sar');
    }
    return l.filter(c => isFinite(c.lat) && isFinite(c.lon));
  } catch (e) { return []; }
}

function crearCasoSAR(L, map, ctx) {
  const { escH, nf } = ctx;
  let medios = SAR_MEDIOS_BASE.map(m => ({ ...m }));
  try { const g = JSON.parse(localStorage.getItem('meteoia_sar_medios') || 'null'); if (Array.isArray(g)) medios = SAR_MEDIOS_BASE.map(m => ({ ...m, ...(g.find(x => x.id === m.id) || {}) })); } catch (e) { /* sin almacenamiento */ }
  const guardarMedios = () => { try { localStorage.setItem('meteoia_sar_medios', JSON.stringify(medios)); } catch (e) { /* sin almacenamiento */ } };
  let casos = sarLeerCasos(), actual = null, marca = null, eligiendo = false, ultimo = null, token = 0, ocultas = null;
  const marcas = new Map(), capaCaso = L.layerGroup();
  const guardar = () => { try { localStorage.setItem(SAR_CLAVE, JSON.stringify(casos)); } catch (e) { /* sin almacenamiento */ } };
  const caso = () => casos.find(c => c.id === actual) || null;
  const siguienteN = () => Math.max(0, ...casos.map(c => c.n || 0)) + 1;

  const card = document.createElement('section');
  card.className = 'card sar-card'; card.id = 'casoSAR'; card.hidden = true;
  card.innerHTML = `<div class="sar-cab"><h2>Caso SAR</h2><span class="sar-etq">Herramienta de apoyo en validación</span><button type="button" class="sar-min" aria-label="Minimizar ficha" title="Minimizar / ampliar">▾</button><button type="button" class="sar-cerrar" aria-label="Cerrar ficha">✕</button></div>
    <nav class="sar-tabs" aria-label="Secciones del caso">${[['resumen', 'Resumen'], ['meteo', 'Meteo'], ['deriva', 'Deriva'], ['busqueda', 'Búsqueda'], ['abrigos', 'Abrigos'], ['sitrep', 'SITREP'], ['ficha', 'Editar ficha']].map(([k, t]) => `<button type="button" data-ir="${k}" aria-pressed="false">${t}</button>`).join('')}</nav>
    <div class="sar-casos"><label>Caso<select class="sar-lista" aria-label="Caso seleccionado"></select></label><button type="button" class="sar-nuevo">+ Nuevo caso</button></div>
    <div class="sar-vacio"><p><b>Aún no hay un caso ingresado</b></p><p>Ingresa un caso para ver las condiciones en la posición, la deriva, los medios y el SITREP.</p><button type="button" class="sar-nuevo2">+ Nuevo caso</button></div>
    <div class="sar-res" aria-live="polite"></div>`;
  // Ventana de ingreso y edición del caso. Nada se guarda hasta pulsar el botón final.
  const op = (v, t) => `<option value="${escH(v)}">${escH(t)}</option>`, centrosSAR = SAR.features.filter(f => f.properties.tipo === 'centro').map(f => f.properties.nombre).sort((a, b) => a.localeCompare(b, 'es'));
  const dlg = document.createElement('dialog'); dlg.className = 'sar-dlg'; dlg.setAttribute('aria-labelledby', 'sarDlgTit');
  dlg.innerHTML = `<form class="sar-dlg-f" novalidate>
    <header><div><h2 id="sarDlgTit"></h2><p>Ingresa los datos iniciales del incidente</p></div><button type="button" class="sar-dlg-x" aria-label="Cerrar">✕</button></header>
    <section><h3>Identificación del caso</h3><div class="sar-g sar-g2"><label>Nombre o identificación del caso<input name="nombre" maxlength="40" autocomplete="off" placeholder="Ej.: nave, matrícula o lugar"></label>
      <label>Objeto de la búsqueda<select name="objeto">${op('', 'Selecciona el objeto')}${Object.entries(SAR_OBJETOS).map(([k, o]) => op(k, o.nombre)).join('')}</select></label></div></section>
    <section><div class="sar-dlg-h"><h3>Fase de la emergencia</h3><button type="button" class="sar-sinfase" data-f="">Sin fase declarada</button></div>
      <div class="sar-dlg-fases" role="group" aria-label="Fase de la emergencia">${Object.entries(SAR_FASES).map(([k, f]) => `<button type="button" data-f="${k}" style="--c:${f.color}"><b>${f.nombre}</b><span>${f.sigla}</span></button>`).join('')}</div>
      <details class="sar-fases-info"><summary>¿Qué significa cada fase?</summary>${Object.values(SAR_FASES).map(f => `<p><b style="color:${f.color}">${f.nombre}</b> (${f.sigla}): ${f.def}</p>`).join('')}<p class="sar-nota">El coordinador de la misión SAR clasifica el suceso y declara la fase en la etapa de acción inicial, según el grado de preocupación por las personas o la nave. Fuente: Directiva SAR 2021, anexo A, sección IV.</p></details></section>
    <section><h3>Última posición conocida</h3><div class="sar-g sar-g3"><label>Latitud<input name="lat" placeholder="47 20,8 S" autocomplete="off"></label><label>Longitud<input name="lon" placeholder="75 16,7 W" autocomplete="off"></label><button type="button" class="sar-elegir">Elegir en el mapa</button></div></section>
    <section class="sar-g sar-g4"><label>Fecha y hora del incidente<input name="hora" type="datetime-local"></label><label>La hora está en<select name="zona">${op('chile', 'Hora de Chile')}${op('utc', 'UTC')}</select></label>
      <label>Personas en peligro<input name="personas" maxlength="30" autocomplete="off" placeholder="No informado"></label><label>Centro coordinador<select name="rcc"></select></label></section>
    <section><label><h3>Descripción del caso y acciones adoptadas</h3><textarea name="notas" rows="3" maxlength="2000" placeholder="Ingresa los antecedentes relevantes…"></textarea></label>
      <label class="sar-dlg-sim"><input type="checkbox" name="sim"> Es una simulación o un ejercicio</label></section>
    <p class="sar-ing-err" role="alert"></p>
    <footer><button type="button" class="sar-dlg-no">Cancelar</button><button type="button" class="sar-borrar">Borrar caso</button><small>Herramienta de apoyo en validación. Se guarda solo en este navegador: evita anotar datos personales.</small><button type="submit" class="sar-ok"></button></footer></form>`;
  document.body.appendChild(dlg);
  // La ficha va sobre el mapa, como panel lateral (en pantallas angostas, como panel inferior).
  const wrap = document.getElementById('mapWrap');
  wrap.appendChild(card);
  L.DomEvent.disableClickPropagation(card); L.DomEvent.disableScrollPropagation(card);
  // En casosar.html (html.soloSAR) la ficha es un panel junto al mapa, con avisos y condiciones arriba y los medios abajo.
  // En la página Desarrollo todo va dentro de la ficha flotante.
  const pagina = document.documentElement.classList.contains('soloSAR');
  const crear = (tag, clase) => { const e = document.createElement(tag); e.className = clase; return e; };
  const franja = crear('div', 'sar-franja'), tarj = crear('section', 'sar-tarjetas'), barraMed = crear('section', 'sar-medios'), tiempos = crear('div', 'sar-tiempos');
  tarj.setAttribute('aria-label', 'Condiciones en la posición'); barraMed.setAttribute('aria-label', 'Medios, próximas 72 horas'); tiempos.hidden = true;
  if (pagina) {
    const main = wrap.parentElement; main.classList.add('sar-pagina'); main.append(franja, tarj, card, barraMed); wrap.appendChild(tiempos);
    if (window.ResizeObserver) new ResizeObserver(() => {
      // Al abrir un medio el mapa se achica: si el caso estaba a la vista, sigue a la vista.
      const p = ultimo && [ultimo.lat, ultimo.lon], antes = p && map.getBounds().contains(p);
      map.invalidateSize({ animate: false });
      const q = p && map.latLngToContainerPoint(p), t = map.getSize(); if (antes && (q.y > t.y - 95 || q.y < 60 || q.x < 40 || q.x > t.x - 40)) encuadrar(p[0], p[1]);
    }).observe(wrap);
  } else { const r = card.querySelector('.sar-res'); r.before(franja, tarj); r.after(barraMed); }
  // Espacio del mapa que tapa la ficha: ninguno cuando va al lado.
  const anchoFicha = () => (!pagina && window.innerWidth > 1050 ? card.offsetWidth + 20 : 0), altoFicha = () => (pagina ? (window.innerWidth > 1050 ? 40 : 0) : window.innerWidth <= 1050 ? card.offsetHeight + 16 : 0);
  // Pestañas: solo muestran u ocultan; no redibujan el mapa ni pierden lo escrito.
  let vista = 'resumen', medioSel = null, horaSel = 0;
  const etqFase = crear('span', 'sar-fase-etq'), etqSim = crear('span', 'sar-sim-etq'), txtConsulta = crear('div', 'sub'); etqSim.textContent = 'Simulación'; etqSim.hidden = true;
  const botonesVista = [...card.querySelectorAll('.sar-tabs button')];
  function aplicarVista() {
    card.querySelectorAll('[data-v]').forEach(e => { e.hidden = e.dataset.v !== vista; });
    botonesVista.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ir === vista)));
    // Sin un caso ingresado las secciones no tienen qué mostrar: solo se ofrece ingresar uno.
    const vacio = !caso(); (pagina ? wrap.parentElement : card).classList.toggle('sar-sincaso', vacio); if (pagina) document.documentElement.classList.toggle('sarSinCaso', vacio);
  }
  function ponerVista(v) { if (v === 'ficha') { abrirFicha(true); return; } const cambia = v !== vista; vista = v; aplicarVista(); if (cambia) card.scrollTop = 0; }
  const irA = v => { if (v === 'ficha') { abrirFicha(true); return; } if (card.hidden) abrir(); ponerVista(v); if (pagina && window.innerWidth <= 1050) card.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  botonesVista.forEach(b => { b.onclick = () => ponerVista(b.dataset.ir); });
  for (const e of [franja, tarj]) e.addEventListener('click', ev => { const b = ev.target.closest('[data-ir]'); if (b) irA(b.dataset.ir); });
  const btnBorrarHd = crear('button', 'sar-borrar-h'); btnBorrarHd.type = 'button'; btnBorrarHd.textContent = 'Borrar'; btnBorrarHd.title = 'Borrar el caso seleccionado';
  // Encabezado de casosar.html: selector de caso, fase, simulación y accesos directos.
  function montarEncabezado(hd) {
    const der = hd.querySelector('.hDer'), tit = hd.querySelector('.tit'), sel = crear('div', 'sar-hd');
    hd.querySelector('.sub').replaceWith(txtConsulta);
    sel.append(lista.closest('label'), btnBorrarHd, etqFase, etqSim); tit.after(sel);
    const nuevo = card.querySelector('.sar-nuevo'), ed = botonesVista.find(b => b.dataset.ir === 'ficha'), sit = botonesVista.find(b => b.dataset.ir === 'sitrep');
    nuevo.className = 'btnV sar-nuevo-h'; ed.className = 'btnV'; sit.className = 'btnV sar-sit-h'; ed.onclick = () => irA('ficha'); sit.onclick = () => irA('sitrep');
    der.prepend(nuevo, ed, sit);
  }
  const grupoMapa = L.layerGroup().addTo(map);
  const form = dlg.querySelector('form'), F = form.elements, res = card.querySelector('.sar-res'), lista = card.querySelector('.sar-lista'), horaCaso = () => (caso() || {}).hora || '';
  // Instrucción al elegir: en pantallas táctiles, "Toca" y botón Cancelar (no hay tecla Esc).
  const tactil = matchMedia('(pointer: coarse)').matches;
  const aviso = document.createElement('div'); aviso.className = 'sar-aviso-mapa'; aviso.hidden = true;
  aviso.innerHTML = tactil ? '<span>Toca el mapa en la posición del caso</span><button type="button">Cancelar</button>' : 'Pulsa el mapa en la posición del caso (Esc para cancelar)';
  wrap.appendChild(aviso);
  L.DomEvent.disableClickPropagation(aviso);
  const btnCancelar = aviso.querySelector('button'); if (btnCancelar) btnCancelar.onclick = e => { e.stopPropagation(); terminarElegir(); };
  // Coordenadas que siguen al cursor mientras se elige la posición.
  const cursor = document.createElement('div'); cursor.className = 'sar-cursor'; cursor.hidden = true; wrap.appendChild(cursor);
  map.getContainer().addEventListener('mousemove', e => {
    if (!eligiendo) return;
    const ll = map.mouseEventToLatLng(e), r = wrap.getBoundingClientRect();
    cursor.textContent = `${sarDM(ll.lat, 'N', 'S')} · ${sarDM(ll.lng, 'E', 'W')}`;
    cursor.style.left = (e.clientX - r.left + 16) + 'px'; cursor.style.top = (e.clientY - r.top + 18) + 'px'; cursor.hidden = false;
  });
  map.getContainer().addEventListener('mouseleave', () => { cursor.hidden = true; });
  // ---- Lista de casos, nombre y fase
  function pintarCabecera() {
    const c = caso();
    lista.innerHTML = casos.map(x => `<option value="${x.id}">${escH(x.nombre)} · ${sarFase(x.fase).nombre}</option>`).join('');
    lista.value = c ? c.id : ''; lista.disabled = casos.length < 2;
    const fase = c?.fase || null, f = sarFase(fase);
    card.style.setProperty('--fase', f.color); etqSim.hidden = !c?.sim;
    etqFase.textContent = f.sigla ? `${f.nombre} (${f.sigla})` : f.nombre; etqFase.style.background = f.color; etqFase.style.color = fase === 'incertidumbre' || fase === 'alerta' ? '#1a1400' : '#fff';
  }
  function pintarMarca(c) {
    let m = marcas.get(c.id); const f = sarFase(c.fase);
    if (!m) {
      m = L.marker([c.lat, c.lon], { draggable: true, zIndexOffset: 2000, icon: sarIcono(f.color, c.n) }).addTo(capaCaso);
      m.on('dragend', () => { const p = m.getLatLng(); seleccionar(c.id, false); fijar(p.lat, p.lng); });
      m.on('click', () => seleccionar(c.id, true));
      marcas.set(c.id, m);
    } else { m.setLatLng([c.lat, c.lon]); m.setIcon(sarIcono(f.color, c.n)); }
    if (!(c.id === actual && !card.hidden)) { m.unbindTooltip(); m.bindTooltip(`${escH(c.nombre)} · ${f.nombre}`, { direction: 'top', offset: [0, -16] }); }
  }
  function seleccionar(id, analizarYa) {
    actual = id; const c = caso(); if (!c) return;
    mostrarFicha();
    marca = marcas.get(id); casos.forEach(pintarMarca); pintarCabecera();
    aplicarVista();
    if (analizarYa) analizar(c.lat, c.lon, true);
  }
  lista.onchange = () => { if (lista.value) seleccionar(lista.value, true); };
  // ---- Ventana de ingreso: caso nuevo o edición del actual
  const provisoria = L.layerGroup().addTo(map), errIng = t => { dlg.querySelector('.sar-ing-err').textContent = t; };
  let editando = false, faseDlg = null, tocado = false, avisoHora = false;
  function ponerFaseDlg(k) { faseDlg = k || null; dlg.querySelectorAll('[data-f]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.f || null) === faseDlg))); }
  function abrirFicha(editar) {
    const c = editar ? caso() : null, rcc = c?.sit?.rcc || ''; editando = !!c; tocado = false; avisoHora = false;
    F.rcc.innerHTML = op('', 'Por confirmar') + (rcc && !centrosSAR.includes(rcc) ? op(rcc, rcc) : '') + centrosSAR.map(x => op(x, x)).join('');
    F.nombre.value = c?.nombre || ''; F.objeto.value = c?.objeto || ''; F.lat.value = c ? sarDM(c.lat, 'N', 'S') : ''; F.lon.value = c ? sarDM(c.lon, 'E', 'W') : ''; F.hora.value = c?.hora || ''; F.zona.value = 'chile';
    F.personas.value = c?.sit?.personas || ''; F.rcc.value = rcc; F.notas.value = c?.notas || ''; F.sim.checked = !!c?.sim; ponerFaseDlg(c?.fase); errIng('');
    dlg.querySelector('h2').textContent = editando ? 'Editar caso SAR' : 'Nuevo caso SAR'; dlg.querySelector('.sar-ok').textContent = editando ? 'Guardar y analizar' : 'Crear caso y analizar'; dlg.querySelector('.sar-borrar').hidden = !editando;
    if (!dlg.open) dlg.showModal(); form.scrollTop = 0; if (!('ontouchstart' in window)) F.nombre.focus();
  }
  function cerrarFicha() { provisoria.clearLayers(); if (dlg.open) dlg.close(); }
  // Mientras se elige la posición la ventana se esconde, sin perder lo escrito, y vuelve al terminar.
  function terminarElegir(lat, lon) {
    modoElegir(false);
    if (lat != null) {
      F.lat.value = sarDM(lat, 'N', 'S'); F.lon.value = sarDM(lon, 'E', 'W'); errIng(''); tocado = true; provisoria.clearLayers();
      L.marker([lat, lon], { icon: sarIcono(sarFase(faseDlg).color, editando ? caso().n : siguienteN()), interactive: false, zIndexOffset: 2000 }).addTo(provisoria);
    }
    if (!dlg.open) dlg.showModal(); F.hora.focus();
  }
  const nuevoCaso = () => abrirFicha(false);
  card.querySelector('.sar-nuevo').onclick = card.querySelector('.sar-nuevo2').onclick = nuevoCaso;
  dlg.querySelectorAll('[data-f]').forEach(b => { b.onclick = () => { ponerFaseDlg(b.dataset.f); tocado = true; }; });
  dlg.querySelector('.sar-dlg-x').onclick = dlg.querySelector('.sar-dlg-no').onclick = cerrarFicha;
  dlg.addEventListener('cancel', e => { e.preventDefault(); if (!tocado) cerrarFicha(); });   // con datos escritos, Esc no cierra
  form.addEventListener('input', () => { tocado = true; avisoHora = false; errIng(''); });

  // Al elegir la posición se ocultan las capas superpuestas (avisos, METAREA, campos de color, bahías…) y se restauran al terminar.
  function ocultarCapas(on) {
    const capas = ctx.capas ? ctx.capas() : {};
    if (on && !ocultas) {
      ocultas = Object.keys(capas).filter(k => capas[k]?.lyr && map.hasLayer(capas[k].lyr) && capas[k].lyr !== capaCaso);
      ocultas.forEach(k => capas[k].set(false)); grupoMapa.remove();
    } else if (!on && ocultas) {
      ocultas.forEach(k => capas[k].set(true)); ocultas = null; grupoMapa.addTo(map);
    }
  }
  function modoElegir(on) {
    eligiendo = on; aviso.hidden = !on; map.getContainer().style.cursor = on ? 'crosshair' : ''; if (!on) cursor.hidden = true;
    ocultarCapas(on);
    // Pantallas angostas: mientras se elige, la ficha se pliega para dejar libre el mapa, y vuelve al terminar.
    if (window.innerWidth <= 1050) {
      if (!pagina) { card.classList.toggle('sar-minimizada', on); card.querySelector('.sar-min').textContent = on ? '▴' : '▾'; }
      if (on) {
        wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const c = map.getCenter(); if (c.lat > -15 || c.lat < -60 || c.lng < -90 || c.lng > -60) map.fitBounds([[-56, -80], [-18, -68]], { animate: false });
      }
    }
  }
  function abrir() {
    if (actual && caso()) { seleccionar(actual, !ultimo); return; }
    if (casos.length) { seleccionar(casos[casos.length - 1].id, true); return; }
    mostrarFicha(); pintarCabecera(); aplicarVista(); limpiarPagina(); nuevoCaso();
  }
  function mostrarFicha() {
    card.hidden = false; wrap.classList.add('sar-abierto');
    // Libera espacio en el mapa: el panel de capas se minimiza.
    const lb = document.getElementById('layerBox'); if (lb && !lb.classList.contains('min')) { lb.classList.add('min'); const bt = document.getElementById('lbBtn'); if (bt) bt.textContent = '▴'; }
    card.classList.remove('sar-minimizada'); card.querySelector('.sar-min').textContent = '▾';
    if (!map.hasLayer(capaCaso) && casos.length) { capaCaso.addTo(map); const ch = document.getElementById('chk_caso_sar'); if (ch) ch.checked = true; }
  }
  // Cerrar la ficha no borra los casos: los puntos quedan en el mapa como una capa más.
  function limpiarPagina() { franja.innerHTML = tarj.innerHTML = barraMed.innerHTML = ''; barraMed.hidden = true; tiempos.hidden = true; txtConsulta.textContent = 'Ingresa un caso para ver las condiciones, la deriva, los medios y el SITREP'; }
  function cerrar() { card.hidden = true; wrap.classList.remove('sar-abierto'); modoElegir(false); grupoMapa.clearLayers(); grupoEns.clearLayers(); grupoBus.clearLayers(); grupoAbrigos.clearLayers(); abrigoSel.clearLayers(); cerrarFicha(); casos.forEach(pintarMarca); }
  // Dos pulsaciones para borrar: la segunda vale 4 s, solo para el mismo caso, y no cuenta si es un doble clic involuntario.
  function pedirBorrado(b) {
    const id = caso()?.id, ahora = Date.now(); if (!id) return;
    if (b.dataset.caso === id) { if (ahora - b.dataset.t < 400) return; reponerBorrar(b); borrarCaso(); return; }
    reponerBorrar(b); b.dataset.caso = id; b.dataset.t = ahora; b.textContent = b === btnBorrarHd ? '¿Seguro?' : '¿Borrar? Pulsa de nuevo'; b._rep = setTimeout(() => reponerBorrar(b), 4000);
  }
  function reponerBorrar(b) { clearTimeout(b._rep); delete b.dataset.caso; delete b.dataset.t; b.textContent = b === btnBorrarHd ? 'Borrar' : 'Borrar caso'; }
  btnBorrarHd.onclick = () => pedirBorrado(btnBorrarHd);
  const btnBorrar = dlg.querySelector('.sar-borrar'); btnBorrar.onclick = () => pedirBorrado(btnBorrar);
  function borrarCaso() {
    cerrarFicha();
    const m = marcas.get(actual); if (m) capaCaso.removeLayer(m); marcas.delete(actual);
    casos = casos.filter(c => c.id !== actual); guardar(); actual = null; marca = null; ultimo = null; grupoMapa.clearLayers(); grupoEns.clearLayers(); grupoBus.clearLayers(); grupoAbrigos.clearLayers(); abrigoSel.clearLayers(); ens = null; busCtx = null; res.innerHTML = '';
    if (casos.length) seleccionar(casos[casos.length - 1].id, true);
    else { limpiarPagina(); aplicarVista(); pintarCabecera(); }
  }
  card.querySelector('.sar-min').onclick = () => { const m = card.classList.toggle('sar-minimizada'); card.querySelector('.sar-min').textContent = m ? '▴' : '▾'; };
  card.querySelector('.sar-cerrar').onclick = cerrar;
  dlg.querySelector('.sar-elegir').onclick = () => { dlg.close(); modoElegir(true); };
  // Esc: al elegir en el mapa vuelve a la ventana; con datos escritos no la cierra (el navegador lo haría a la segunda vez).
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (eligiendo) { e.preventDefault(); terminarElegir(); } else if (dlg.open && tocado) e.preventDefault();
  }, true);
  // Se captura el clic antes que cualquier capa (Marejadas UV, WRF, ECMWF, WW3 interceptan los clics del mapa).
  map.getContainer().addEventListener('click', e => {
    if (!eligiendo || e.target.closest('.leaflet-control')) return;
    e.stopPropagation(); e.preventDefault();
    const ll = map.mouseEventToLatLng(e); terminarElegir(ll.lat, ll.lng);
  }, true);
  form.onsubmit = e => {
    e.preventDefault();
    const la = sarLeerCoord(F.lat.value, true), lo = sarLeerCoord(F.lon.value, false), falla = (t, campo) => { errIng(t); campo.focus(); };
    if (!isFinite(la) || !isFinite(lo)) return falla(F.lat.value || F.lon.value ? [F.lat.value, F.lon.value].some(sarCoordSexagesimalMala) ? 'Revisa las coordenadas: los minutos y segundos deben ser menores que 60.' : 'Revisa las coordenadas: no se pudieron interpretar.' : 'Falta la posición: elígela en el mapa o escribe las coordenadas.', isFinite(la) ? F.lon : F.lat);
    const t = !F.hora.value ? NaN : F.zona.value === 'utc' ? Date.parse(F.hora.value.slice(0, 16) + ':00Z') : sarMsChile(F.hora.value);
    if (t > Date.now() + 60000) return falla('La hora del incidente está en el futuro: revísala.', F.hora);
    // Sin hora se puede ingresar, pero se advierte una vez.
    if (isNaN(t) && !avisoHora) { falla('Falta la hora del incidente. Escríbela, o pulsa de nuevo para seguir sin deriva ni tiempo transcurrido.', F.hora); avisoHora = true; return; }
    let c = editando ? caso() : null;
    if (!c) { const n = siguienteN(); c = { id: 'c' + Date.now().toString(36), n, nombre: 'Caso ' + n, marcado: new Date().toISOString() }; casos.push(c); }
    if (F.objeto.value !== (c.objeto || '')) { c.objeto = F.objeto.value || null; delete c.leeway; }   // la categoría del ensemble sigue al objeto
    Object.assign(c, { nombre: F.nombre.value.trim() || c.nombre, fase: faseDlg, sim: F.sim.checked, notas: F.notas.value, lat: la, lon: lo, hora: isNaN(t) ? null : sarIsoChile(t), sit: { ...(c.sit || {}), personas: F.personas.value.trim() || null, rcc: F.rcc.value || null } });
    guardar(); cerrarFicha(); ultimo = null; vista = 'resumen';
    if (!map.hasLayer(capaCaso)) { capaCaso.addTo(map); const ch = document.getElementById('chk_caso_sar'); if (ch) ch.checked = true; }
    pintarMarca(c); seleccionar(c.id, true);
  };

  // Acerca el mapa al caso: la posición, la trayectoria y el círculo del error; sin deriva calculada, 12 mn a la redonda.
  function encuadrar(lat, lon) {
    const d = ultimo && ultimo.lat === lat && ultimo.lon === lon ? ultimo.deriva : null, p = L.latLng(lat, lon);
    const lim = d && d.ok ? limitesDeriva(d).extend(p.toBounds(6 * 1852)) : p.toBounds(24 * 1852);
    map.fitBounds(lim, { paddingTopLeft: [60, 70], paddingBottomRight: [anchoFicha() + 40, altoFicha() + 40], maxZoom: 12, animate: false });
  }
  const limitesDeriva = d => L.latLngBounds(d.tray).extend(L.latLng(d.datum).toBounds(d.E * 1852 * 2));
  // Nueva posición del caso actual al arrastrar su marcador.
  function fijar(lat, lon) { const c = caso(); if (!c) return; c.lat = lat; c.lon = lon; guardar(); pintarMarca(c); analizar(lat, lon, false); }
  // Casos guardados: se muestran al cargar la página.
  casos.forEach(pintarMarca);
  if (casos.length) capaCaso.addTo(map);

  // Días hacia atrás según la hora del incidente, para poder calcular la deriva desde ese momento.
  const diasAtras = () => { const t = horaCaso() ? (Date.now() - sarMsChile(horaCaso())) / 864e5 : 0; return Math.min(7, Math.max(1, Math.ceil(isFinite(t) ? t : 0) + 1)); };
  async function datosPunto(lat, lon) {
    const q = `latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&forecast_days=4&past_days=${diasAtras()}&timezone=America%2FSantiago`;
    const [a, m] = await Promise.all([
      fetch(`https://api.open-meteo.com/v1/forecast?${q}&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,precipitation&models=ecmwf_ifs,gfs_global&daily=sunrise,sunset&wind_speed_unit=kn`, { signal: AbortSignal.timeout(20000) }).then(r => r.json()),
      fetch(`https://marine-api.open-meteo.com/v1/marine?${q}&hourly=wave_height,wave_period,wave_direction,wind_wave_height,swell_wave_height,swell_wave_period,swell_wave_direction,sea_surface_temperature,ocean_current_velocity,ocean_current_direction`, { signal: AbortSignal.timeout(20000) }).then(r => r.json()).catch(() => ({}))
    ]);
    if (!a.hourly) throw Error(a.reason || 'sin pronóstico');
    return { a, m };
  }

  function entorno(lat, lon) {
    const out = {};
    out.subarea = (METAREA.features || []).find(f => sarDentroGeom([lon, lat], f.geometry))?.properties || null;
    const dentroSAR = lat <= -18.35 && lon >= (lat > -30 ? -120 : -131);
    out.distrito = dentroSAR ? SAR_DISTRITOS.find(([l]) => lat >= l)[1] : null;
    out.centros = SAR.features.filter(f => f.properties.tipo === 'centro').map(f => {
      const [clo, cla] = f.geometry.coordinates; return { ...f.properties, mn: sarMillas([lat, lon], [cla, clo]), rv: sarRumbo([cla, clo], [lat, lon]) };
    }).sort((x, y) => x.mn - y.mn).slice(0, 3);
    const ahora = Date.now();
    out.estaciones = ctx.estaciones().filter(s => !s.sinDatos && ctx.evaluar(s, ahora).k === 'ok')
      .map(s => ({ s, mn: sarMillas([lat, lon], [s.lat, s.lon]) })).sort((x, y) => x.mn - y.mn).slice(0, 3);
    out.boyas = ctx.boyas().filter(b => b.ultimo && ctx.evaluarBoya(b, ahora).k === 'ok')
      .map(b => ({ b, mn: sarMillas([lat, lon], [b.lat, b.lon]) })).sort((x, y) => x.mn - y.mn).slice(0, 2);
    Object.assign(out, sarAvisosEn(lat, lon, ctx.avisos(), ctx.estadoAviso, ahora));
    out.listo = ctx.datosListos ? ctx.datosListos() : true;
    return out;
  }

  async function analizar(lat, lon, enmarcar) {
    const yo = ++token;
    res.innerHTML = '<p class="sar-cargando">Consultando condiciones en la posición…</p>';
    const env = entorno(lat, lon);
    if (enmarcar) encuadrar(lat, lon);
    let d = null, err = null;
    // La costa se espera 6 s como máximo; si llega después, la ficha se actualiza sola.
    const costa = cargarCosta(), sinCosta = !costaDet;
    try { d = await datosPunto(lat, lon); } catch (e) { err = e; }
    if (sinCosta) await Promise.race([costa, new Promise(r => setTimeout(r, 6000))]);
    if (yo !== token) return;
    Object.assign(env, entorno(lat, lon));   // los avisos y estaciones pudieron terminar de cargar mientras se esperaba el pronóstico
    // Instante de consulta: el mismo para el tiempo transcurrido, el dátum y las condiciones, hasta que se vuelve a consultar.
    ultimo = { lat, lon, env, d, t: Math.floor(Date.now() / 60000) * 60000 };
    pintar();
    if (!costaDet) costa.then(() => { if (yo === token && costaDet && ultimo && !card.contains(document.activeElement)) pintar(); });
    if (enmarcar) { map.invalidateSize({ animate: false }); encuadrar(lat, lon); }   // el mapa cambió de alto al aparecer los paneles
    if (err) res.insertAdjacentHTML('afterbegin', '<p class="sar-error">No se pudo obtener el pronóstico en la posición. Se muestran solo los datos de la plataforma.</p>');
  }

  // ---- Avisos en una línea, tarjetas de condiciones, resumen, horas del caso y medios
  const fmtAviso = d => d.toLocaleString('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).replace(/\./g, '').replace(/^(\d+)-/, '$1 ');
  const enlaceDoc = a => /^https?:\/\//.test(a.url || '') ? `<a href="${escH(a.url)}" target="_blank" rel="noopener noreferrer">Ver documento</a>` : '';
  const visTxt = m => (m == null ? '–' : m >= 20000 ? 'más de 10 mn' : nf(m / 1852, 1) + ' mn');
  const horasTxt = x => (x == null ? '–' : x < 0 ? 'hora futura' : x < 48 ? nf(x, 1) + ' h' : nf(x / 24, 1) + ' días');
  function pintarFranja(env) {
    if (!env.listo) { franja.innerHTML = '<div class="sar-fr sar-fr-R">Cargando avisos…</div>'; return; }
    franja.innerHTML = env.avisos.map(({ a, z, e }) => `<div class="sar-fr sar-fr-${e.k}"><b>${escH(a.tipo)} ${e.k === 'V' ? 'vigente' : 'próximo'} en la posición</b><span>${escH(z.nombre)} · ${e.k === 'V' ? 'hasta el ' + fmtAviso(e.fin) : 'desde el ' + fmtAviso(e.ini)}</span><span class="sar-fr-b"><button type="button" data-ir="meteo">Detalle</button>${enlaceDoc(a)}</span></div>`).join('')
      + (env.sinZona.length ? `<div class="sar-fr sar-fr-R"><b>${env.sinZona.length === 1 ? 'Un aviso' : env.sinZona.length + ' avisos'} por revisar</b><span>No se pudo leer su zona o vigencia: ${env.sinZona.map(a => escH(a.sector || a.tipo)).join('; ')}</span><span class="sar-fr-b"><button type="button" data-ir="meteo">Detalle</button></span></div>` : '');
  }
  function pintarTarjetas(h, mh, i0, bloques, transcurrido) {
    const v = (o, k) => (o && o[k] ? o[k][i0] : null), T = (n, val, det, ir) => `<button type="button" data-ir="${ir}"><span>${n}</span><b>${val}</b><small>${det}</small></button>`;
    const tiempo = T('Tiempo transcurrido', horasTxt(transcurrido), horaCaso() ? 'Desde el ' + fmtAviso(new Date(sarMsChile(horaCaso()))) : 'Falta la hora del incidente', horaCaso() ? 'resumen' : 'ficha');
    if (!h) { tarj.innerHTML = tiempo; return; }
    const hora = sarFmtHora(h.time[i0]), ola = v(mh, 'wave_height'), vc = v(mh, 'ocean_current_velocity'), t = v(mh, 'sea_surface_temperature'), min = bloques[0]?.vis, vis = v(h, 'visibility_ecmwf_ifs') ?? v(h, 'visibility_gfs_global');
    tarj.innerHTML = T('Viento', `${nf(v(h, 'wind_speed_10m_ecmwf_ifs'), 0)} kt ${sarCompas(v(h, 'wind_direction_10m_ecmwf_ifs'))}`, `Ráfagas ${nf(v(h, 'wind_gusts_10m_ecmwf_ifs'), 0)} kt · ECMWF ${hora}`, 'meteo')
      + T('Oleaje', ola == null ? '–' : `${nf(ola, 1)} m ${sarCompas(v(mh, 'wave_direction'))}`, `${ola == null ? 'Sin dato' : [sarEstadoMar(ola), nf(v(mh, 'wave_period'), 0) + ' s'].filter(Boolean).join(' · ')} · ${hora}`, 'meteo')
      + T('Temperatura del mar', t == null ? '–' : nf(t, 1) + ' °C', `Modelo · ${hora}`, 'meteo')
      + T('Visibilidad', visTxt(vis), min != null ? `${hora} · mín. en 3 h: ${visTxt(min)}` : `Modelo · ${hora}`, 'meteo')
      + T('Corriente', vc == null ? '–' : `${nf(vc / 1.852, 1)} kt ${sarCompas(v(mh, 'ocean_current_direction'))}`, vc == null ? 'Sin dato' : `Hacia donde va · ${hora}`, 'deriva') + tiempo;
  }
  function resumenAvisos(env) {
    if (!env.listo) return '<b>Cargando…</b>';
    const r = env.sinZona.length ? `<small class="sar-av-txt">${env.sinZona.length} por revisar, sin zona legible</small>` : '';
    return env.avisos.length ? env.avisos.map(({ a, z, e }) => `<b>${escH(a.tipo)}</b><small>${e.txt} · ${escH(z.nombre)} · hasta el ${fmtAviso(e.fin)}</small>`).join('') + r : `<b>Sin avisos con zona definida</b><small>Vigentes ni próximos, a 5 mn o menos</small>${r}`;
  }
  function bloqueResumen({ lat, lon, env, deriva, luz, agua, transcurrido }) {
    const c = caso() || {}, cen = env.centros[0], rcc = c.sit?.rcc, F = (k, v) => `<div class="sar-fila"><span>${k}</span><div>${v}</div></div>`;
    return `<div class="sar-resumen" data-v="resumen">
      ${F('Última posición', `<b>${sarDM(lat, 'N', 'S')} · ${sarDM(lon, 'E', 'W')}</b><small>${env.subarea ? 'Subárea ' + escH(env.subarea.id + ' · ' + env.subarea.nombre) : 'Fuera de las subáreas'} · ${env.distrito ? 'Distrito SAR ' + env.distrito : 'fuera del área SAR nacional'}</small>`)}
      ${F('Dátum', deriva && deriva.ok ? `<b>${sarDM(deriva.datum[0], 'N', 'S')} · ${sarDM(deriva.datum[1], 'E', 'W')}</b><small>${nf(deriva.dist, 1)} mn${deriva.rumbo != null ? ' al ' + sarCompas(deriva.rumbo) : ''} · válido ${fmtAviso(new Date(sarMsChile(deriva.hora)))}${deriva.costa ? ` · <span class="sar-av-txt">en la orilla: llega a la costa el ${fmtAviso(new Date(deriva.costa.t))}</span>` : ''}</small>` : `<b class="sar-av-txt">Sin calcular</b><small>${deriva ? deriva.motivo : 'Sin pronóstico en la posición'}</small>`)}
      ${F('Avisos', `<div class="sar-r-avisos">${resumenAvisos(env)}</div>`)}
      ${F('Centro más cercano', `<b>${escH(cen.nombre)}</b><small>${Math.round(cen.mn)} mn · luego ${env.centros.slice(1).map(x => `${escH(x.nombre)}, ${Math.round(x.mn)} mn`).join('; ')}</small>`)}
      ${F('Centro coordinador', rcc ? `<b>${escH(rcc)}</b><small>Indicado por el coordinador</small>` : '<b class="sar-av-txt">Por confirmar</b><small>No se asigna por cercanía: indícalo en la ficha o en el SITREP</small>')}
      ${F('Luz natural', luz ? `<span>${luz}</span>` : '<b>Sin dato</b>')}
      ${F('Exposición en el agua', bloqueSupervivencia(agua, transcurrido))}</div>`;
  }
  function pintarTiempos(deriva, transcurrido) {
    const f = ms => fmtAviso(new Date(ms)), inc = sarMsChile(horaCaso()), z = new Date(ultimo.t);
    const viejo = () => Date.now() - ultimo.t > 45 * 60000;
    txtConsulta.innerHTML = `Consulta: ${f(ultimo.t)} hora de Chile · ${String(z.getUTCHours()).padStart(2, '0')}${String(z.getUTCMinutes()).padStart(2, '0')}Z <button type="button" class="sar-actualizar">Actualizar</button>`;
    txtConsulta.classList.toggle('sar-viejo', viejo());
    txtConsulta.querySelector('button').onclick = () => { if (ultimo) analizar(ultimo.lat, ultimo.lon, false); };
    tiempos.hidden = false;
    tiempos.innerHTML = (isNaN(inc) ? '' : `<span><b class="t-i">Incidente</b> ${f(inc)}</span>`) + (deriva && deriva.ok ? `<span><b class="t-d">Dátum</b> ${f(sarMsChile(deriva.hora))} · ${deriva.costa ? `llega a la costa el ${f(deriva.costa.t)}` : nf(deriva.horas, 1) + ' h de deriva'}</span>` : '')
      + `<span><b class="t-c">Consulta</b> ${f(ultimo.t)}${transcurrido != null ? ' · ' + horasTxt(transcurrido) + ' transcurridas' : ''}</span>`;
  }
  setInterval(() => { if (ultimo && Date.now() - ultimo.t > 45 * 60000) txtConsulta.classList.add('sar-viejo'); }, 60000);

  function bloquesMedios(h, mh, i0, daily) {
    const sr = daily.sunrise_ecmwf_ifs || daily.sunrise || [], ss = daily.sunset_ecmwf_ifs || daily.sunset || [], dias = daily.time || [], out = [];
    const deNoche = t => { const k = dias.indexOf(t.slice(0, 10)); return k < 0 ? false : (t < sr[k] || t >= ss[k]); };
    for (let i = i0; i < Math.min(h.time.length, i0 + 72); i += 3) {
      const r = []; for (let k = i; k < Math.min(i + 3, h.time.length); k++) r.push(k);
      const val = arr => r.map(k => arr?.[k]).filter(x => x != null), mx = arr => { const v = val(arr); return v.length ? Math.max(...v) : null; }, mn = arr => { const v = val(arr); return v.length ? Math.min(...v) : null; };
      out.push({ t: h.time[i], noche: deNoche(h.time[i]), viento: mx(h.wind_speed_10m_ecmwf_ifs), rafaga: mx(h.wind_gusts_10m_ecmwf_ifs), ola: mx(mh.wave_height), vis: mn(h.visibility_ecmwf_ifs) ?? mn(h.visibility_gfs_global) });
    }
    return out;
  }
  const NIV = { ok: ['●', 'Dentro de la referencia', 'Dentro'], lim: ['▲', 'Cerca de la referencia', 'Cerca'], no: ['✕', 'Sobre la referencia', 'Sobre'], sd: ['–', 'Sin datos', 'Sin datos'] };
  function resumenMedio(niv, B) {
    const k0 = niv[0].k, cuando = i => (B[i].t.slice(0, 10) === B[0].t.slice(0, 10) ? 'hoy' : sarFmtDia(B[i].t).replace(',', '')) + ' ' + sarFmtHora(B[i].t);
    const hasta = i => { let j = i; while (j < niv.length && niv[j].k === niv[i].k) j++; return j < niv.length ? j : -1; };
    if (niv.every(x => x.k === k0)) return `${NIV[k0][1]} las 72 h`;
    if (k0 === 'ok') return `Dentro ahora, hasta ${cuando(hasta(0))}`;
    const f = niv.findIndex(x => x.k === 'ok');
    if (f > 0) { const g = hasta(f); return `${NIV[k0][2]} ahora · dentro desde ${cuando(f)}${g > 0 ? `, por ${(g - f) * 3} h` : ''}`; }
    const l = niv.findIndex(x => x.k === 'lim'); return l > 0 ? `${NIV[k0][2]} ahora · cerca desde ${cuando(l)}` : `${NIV[k0][2]} ahora`;
  }
  // Barra de medios: plegada muestra el estado de cada uno; al pulsar un medio se abre solo ese, cada 3 h.
  function pintarMedios(B) {
    barraMed.hidden = !B || !B.length; if (barraMed.hidden) { barraMed.innerHTML = ''; return; }
    const corto = n => n.replace(/ \(.*/, ''), sel = medios.find(m => m.id === medioSel); if (horaSel >= B.length) horaSel = 0;
    let html = '<div class="sar-med-fila"><div class="sar-med-tit"><b>Medios · 72 h</b><small>Umbrales no validados</small></div>' + medios.map(m => {
      const niv = B.map(b => sarNivelMedio(m, b)), k = niv[0].k, on = m.id === medioSel;
      return `<button type="button" class="sar-med" data-m="${m.id}" aria-expanded="${on}"><i class="c-${k}" aria-hidden="true">${NIV[k][0]}</i><span><b>${escH(corto(m.nombre))}</b><small>${resumenMedio(niv, B)}</small></span><em aria-hidden="true">${on ? '▴' : '▾'}</em></button>`;
    }).join('') + '</div>';
    if (sel) {
      const b = B[horaSel], x = sarNivelMedio(sel, b), num = v => (v == null ? '' : String(v).replace('.', ','));
      let previo = '';
      html += '<div class="sar-med-det"><div class="sar-tabla-scroll"><div class="sar-horas">' + B.map((q, i) => { const n = sarNivelMedio(sel, q), dia = q.t.slice(0, 10), nd = dia !== previo; previo = dia;
        return `<button type="button" data-h="${i}" aria-pressed="${i === horaSel}" aria-label="${sarFmtDia(q.t)} ${sarFmtHora(q.t)}, ${NIV[n.k][1].toLowerCase()}${q.noche ? ', noche' : ''}"><small>${nd ? sarFmtDia(q.t) : ''}</small><span class="${q.noche ? 'noche' : ''}">${sarFmtHora(q.t).slice(0, 2)}</span><i class="c-${n.k}">${NIV[n.k][0]}</i></button>`; }).join('') + '</div></div>'
        + `<p class="sar-med-hora"><span><b>${sarFmtDia(b.t)} ${sarFmtHora(b.t)}</b> · ${NIV[x.k][1]}</span><span>Restringe: <b>${x.limita}</b></span><span>Viento ${nf(b.viento, 0)} kt · ráfaga ${nf(b.rafaga, 0)} kt · ola ${nf(b.ola, 1)} m · visibilidad ${visTxt(b.vis)}</span><span class="sar-med-ley">● Dentro (80 % o menos) · ▲ Cerca · ✕ Sobre · – Sin datos · hora en azul: noche</span></p>`
        + `<div class="sar-med-umb"><b>Umbrales de ${escH(corto(sel.nombre))}</b>${[['viento', sel.id === 'helo' ? 'Ráfaga máx. (kt)' : 'Viento máx. (kt)'], ['ola', 'Ola máx. (m)'], ['vis', 'Visibilidad mín. (km)']].map(([k, t]) => `<label>${t}<input class="sar-umbral" data-k="${k}" value="${num(sel[k])}" inputmode="decimal"></label>`).join('')}<button type="button" class="sar-restablecer">Restablecer</button></div>`
        + '<p class="sar-nota">Umbrales de referencia sin validar: deben reemplazarse por los criterios del MRCC y de cada unidad. Se guardan solo en este navegador. Cada casilla usa el valor más desfavorable de sus 3 horas. Es una referencia ambiental, no una autorización de operación.</p></div>';
    }
    const scr = barraMed.querySelector('.sar-tabla-scroll')?.scrollLeft || 0; barraMed.innerHTML = html;
    { const n = barraMed.querySelector('.sar-tabla-scroll'); if (n) n.scrollLeft = scr; }
    const foco = q => { pintarMedios(B); barraMed.querySelector(q)?.focus({ preventScroll: true }); };
    barraMed.querySelectorAll('.sar-med').forEach(e => { e.onclick = () => { medioSel = medioSel === e.dataset.m ? null : e.dataset.m; horaSel = 0; foco(`[data-m="${e.dataset.m}"]`); }; });
    barraMed.querySelectorAll('[data-h]').forEach(e => { e.onclick = () => { horaSel = +e.dataset.h; foco(`[data-h="${horaSel}"]`); }; });
    barraMed.querySelectorAll('.sar-umbral').forEach(e => { e.onchange = () => { const v = parseFloat(String(e.value).replace(',', '.')); sel[e.dataset.k] = isFinite(v) && v > 0 ? v : null; guardarMedios(); pintarMedios(B); }; });
    const rest = barraMed.querySelector('.sar-restablecer'); if (rest) rest.onclick = () => { Object.assign(sel, SAR_MEDIOS_BASE.find(m => m.id === sel.id)); guardarMedios(); pintarMedios(B); };
  }

  // ---- Pestaña Meteo: aviso, pronóstico en la posición, observaciones y evolución de 72 h
  const IC = (d, extra = '') => `<svg viewBox="0 0 48 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/>${extra}</svg>`;
  const ICONOS = {
    viento: IC('M4 12h24a5 5 0 1 0-5-5M4 18h34a5 5 0 1 1-5 5M10 24h14a3.5 3.5 0 1 1-3.5 3.5'),
    ola: IC('M3 26c10 0 11-18 24-18 9 0 13 6 13 10-2-4-9-4-9 1 0 5 6 7 14 7'),
    fondo: IC('M4 12c5-6 8-6 13 0s8 6 13 0 8-6 13 0M4 23c5-6 8-6 13 0s8 6 13 0 8-6 13 0'),
    vis: IC('M5 16C14 4 34 4 43 16 34 28 14 28 5 16Z', '<circle cx="24" cy="16" r="4.5" fill="currentColor" stroke="none"/>'),
    agua: IC('M20 19V6a4 4 0 0 1 8 0v13a6.5 6.5 0 1 1-8 0ZM24 12v10', '<circle cx="24" cy="24" r="2.6" fill="currentColor" stroke="none"/>'),
    corr: IC('M5 13c6-5 10-5 18 0s13 4 20-1M5 22c6-5 10-5 18 0s13 4 20-1')
  };
  function bloquePronostico(h, mh, i0) {
    const v = (o, k) => (o && o[k] ? o[k][i0] : null), dir = g => (g == null ? '' : ' ' + sarCompas(g)), lluvia = v(h, 'precipitation_ecmwf_ifs'), vis = v(h, 'visibility_ecmwf_ifs') ?? v(h, 'visibility_gfs_global'), vc = v(mh, 'ocean_current_velocity'), dc = v(mh, 'ocean_current_direction');
    const T = (ic, n, valor, det, cl = '') => `<div class="sar-mt ${cl}">${ICONOS[ic]}<div><span>${n}</span><b>${valor}</b>${det ? `<small>${det}</small>` : ''}</div></div>`;
    const vto = m => (v(h, 'wind_speed_10m_' + m) == null ? '–' : nf(v(h, 'wind_speed_10m_' + m), 0) + ' kt' + dir(v(h, 'wind_direction_10m_' + m))), raf = v(h, 'wind_gusts_10m_ecmwf_ifs');
    const mar = p => (v(mh, p + '_height') == null ? '–' : nf(v(mh, p + '_height'), 1) + ' m' + dir(v(mh, p + '_direction'))), per = p => (v(mh, p + '_period') == null ? '' : nf(v(mh, p + '_period'), 0) + ' s'), est = sarEstadoMar(v(mh, 'wave_height'));
    return `<section class="sar-pron"><div class="sar-met-h"><h3>Pronóstico en la posición</h3><span>Hora válida: ${sarFmtHora(h.time[i0])} h · Datos de modelo</span></div><div class="sar-mts">
      ${T('viento', 'Viento ECMWF', vto('ecmwf_ifs'), raf == null ? '' : `Ráfagas ${nf(raf, 0)} kt`)}${T('viento', 'Viento GFS', vto('gfs_global'), '')}
      ${T('ola', 'Oleaje significativo', mar('wave'), [per('wave'), est].filter(Boolean).join(' · '))}${T('fondo', 'Mar de fondo', mar('swell_wave'), per('swell_wave'))}
      ${T('vis', 'Visibilidad', visTxt(vis), lluvia > 0.2 ? `Precipitación ${nf(lluvia, 1)} mm/h` : '')}${T('agua', 'Temperatura del agua', v(mh, 'sea_surface_temperature') == null ? '–' : nf(v(mh, 'sea_surface_temperature'), 1) + ' °C', '')}
      ${T('corr', 'Corriente superficial', vc == null ? '–' : `${nf(vc / 1.852, 1)} kt${dir(dc)}${dc == null ? '' : ` <i class="sar-fl" style="transform:rotate(${Math.round(dc)}deg)" aria-hidden="true">↑</i>`}`, vc == null ? 'Sin dato' : 'Dirección hacia donde va', 'ancho')}</div></section>`;
  }
  function bloqueObservaciones(env) {
    const hora = t => (t ? t.toLocaleTimeString('es-CL', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hour12: false }) : '–');
    return '<section class="sar-obs"><h3>Observaciones cercanas</h3>' + (env.estaciones.length ? `<table class="sar-tob"><thead><tr><th>Estación</th><th>Dist.</th><th>Viento</th><th>Temp.</th><th>Hora</th></tr></thead><tbody>${env.estaciones.map(({ s, mn }) =>
      `<tr><th scope="row">${escH(ctx.nombreEst(s))}</th><td>${Math.round(mn)} mn</td><td>${s.vel != null ? nf(s.vel, 0) + ' kt' : '–'}${s.vel != null && s.dirG != null ? ' ' + sarCompas(s.dirG) : ''}</td><td>${s.temp != null ? nf(s.temp, 1) + ' °C' : '–'}</td><td>${hora(ctx.evaluar(s, Date.now()).t)}</td></tr>`).join('')}</tbody></table>` : '<p>Sin estaciones operativas cercanas.</p>')
      + env.boyas.map(({ b, mn }) => `<p><b>Boya ${escH(b.nombre)}</b> · ${Math.round(mn)} mn${b.ultimo.hsig != null ? ' · Hs ' + nf(b.ultimo.hsig, 1) + ' m' : ''}${b.ultimo.tp != null ? ' · Tp ' + nf(b.ultimo.tp, 0) + ' s' : ''}${b.ultimo.tw != null ? ' · agua ' + nf(b.ultimo.tw, 1) + ' °C' : ''}</p>`).join('')
      + (env.estaciones.length ? '<p class="sar-nota"><i>Observaciones remotas: pueden no representar la posición del caso.</i></p>' : '') + '</section>';
  }
  function bloqueAvisos(env) {
    const f = d => d.toLocaleString('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    const doc = a => /^https?:\/\//.test(a.url || '') ? `<a href="${escH(a.url)}" target="_blank" rel="noopener noreferrer">Ver documento</a>` : '', tri = '<i aria-hidden="true">⚠</i>';
    let h = '<section class="sar-avisos" aria-label="Avisos en la posición">';
    if (!env.listo) return h + '<p class="sar-cargando">Cargando avisos…</p></section>';
    h += env.avisos.map(({ a, z, e }) => `<div class="sar-ban sar-ban-${e.k}">${tri}<b>${escH(a.tipo)} ${e.txt.toLowerCase()}</b><span>${escH(z.nombre)}</span><span>${e.k === 'V' ? 'Hasta el ' + fmtAviso(e.fin) : 'Desde el ' + fmtAviso(e.ini)}</span>${doc(a)}</div>`
      + `<p class="sar-ban-t">${z.detalle ? escH(z.detalle) + '<br>' : ''}<small>${f(e.ini)} → ${f(e.fin)} (hora de Chile)</small></p>`).join('');
    if (!env.avisos.length) h += env.sinZona.length ? '<p>Ningún aviso con zona definida cubre la posición (radio de 5 mn), pero hay avisos por revisar:</p>'
      : '<p class="sar-ban sar-ban-0">No hay avisos vigentes ni próximos que cubran la posición (radio de 5 mn).</p>';
    if (env.sinZona.length) h += env.sinZona.map(a => `<div class="sar-ban sar-ban-R">${tri}<b>${escH(a.tipo)} · Por revisar</b><span>${escH(a.sector || 'Sector sin identificar')}</span>${doc(a)}</div>`).join('')
      + '<p class="sar-ban-t">Sin zona ni vigencia legibles: MeteoIA no puede determinar si alcanza la posición; verifica en el documento oficial.</p>';
    return h + '</section>';
  }
  // Evolución de 72 h: una variable a la vez. La serie elegida se mantiene al cambiar de caso.
  const EVO = {
    viento: { n: 'Viento', u: 'kt', dec: 0, series: [['ECMWF', 'h', 'wind_speed_10m_ecmwf_ifs', 1, 'wind_direction_10m_ecmwf_ifs'], ['Ráfagas ECMWF', 'h', 'wind_gusts_10m_ecmwf_ifs', 1], ['GFS', 'h', 'wind_speed_10m_gfs_global', 1, 'wind_direction_10m_gfs_global']] },
    ola: { n: 'Oleaje', u: 'm', dec: 1, series: [['Altura significativa', 'm', 'wave_height', 1, 'wave_direction'], ['Mar de fondo', 'm', 'swell_wave_height', 1, 'swell_wave_direction']] },
    vis: { n: 'Visibilidad', u: 'mn', dec: 1, tope: 10, series: [['ECMWF', 'h', 'visibility_ecmwf_ifs', 1 / 1852], ['GFS', 'h', 'visibility_gfs_global', 1 / 1852]] }
  };
  let evoSel = 'viento', evoObs = null;
  function bloqueEvolucion() {
    return `<section class="sar-evo"><div class="sar-met-h"><h3>Evolución meteorológica · Próximas 72 h</h3><div class="sar-evo-b" role="group" aria-label="Variable">${Object.entries(EVO).map(([k, e]) => `<button type="button" data-e="${k}" aria-pressed="${k === evoSel}">${e.n}</button>`).join('')}</div></div>
      <p class="sar-evo-lec" aria-live="polite"></p><div class="sar-evo-g"></div><details class="sar-evo-t"><summary>Ver valores en tabla</summary><div class="sar-tabla-scroll"></div></details></section>`;
  }
  function enlazarEvolucion(h, mh, i0) {
    const cont = res.querySelector('.sar-evo'); if (!cont) return;
    const g = cont.querySelector('.sar-evo-g'), lec = cont.querySelector('.sar-evo-lec'), fin = Math.min(h.time.length - 1, i0 + 72); let marcaH = 0, ancho = 0;
    const datos = () => { const e = EVO[evoSel]; return { e, S: e.series.map(([n, o, k, f, d], j) => { const src = (o === 'h' ? h : mh); return { n, j, v: src[k] ? Array.from({ length: fin - i0 + 1 }, (_, i) => (src[k][i0 + i] == null ? null : src[k][i0 + i] * f)) : null, d: d && src[d] ? src[d] : null }; }).filter(s => s.v && s.v.some(x => x != null)) }; };
    const num = (e, x) => (x == null ? '–' : e.tope && x > e.tope ? `más de ${e.tope}` : nf(x, e.dec));
    const leer = (e, S) => { const t = h.time[i0 + marcaH]; lec.innerHTML = `<b>${sarFmtDia(t)} ${sarFmtHora(t)}</b> ${S.map(s => `<span><i class="s${s.j}"></i>${s.n}: <b>${num(e, s.v[marcaH])}${s.v[marcaH] == null ? '' : ' ' + e.u}${s.d && s.v[marcaH] != null && s.d[i0 + marcaH] != null ? ' ' + sarCompas(s.d[i0 + marcaH]) : ''}</b></span>`).join('')}`; };
    function dibujar() {
      ancho = Math.floor(g.clientWidth); if (!ancho) return;
      const { e, S } = datos(), W = ancho, H = 190, ml = 34, mr = 12, mt = 20, mb = 34, N = fin - i0;
      cont.querySelectorAll('[data-e]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.e === evoSel)));
      if (!S.length) { g.innerHTML = '<p>Sin datos para esta variable.</p>'; lec.textContent = ''; return; }
      const mx = Math.max(...S.flatMap(s => s.v.filter(x => x != null)).map(x => (e.tope ? Math.min(x, e.tope) : x)), e.dec ? 1 : 10), paso = [0.5, 1, 2, 5, 10, 20, 50].find(p => mx / p <= 5) || 100, ym = e.tope || Math.ceil(mx / paso + 0.05) * paso;
      const X = i => ml + (W - ml - mr) * i / N, Y = v => mt + (H - mt - mb) * (1 - Math.min(v, ym) / ym);
      const linea = v => { let p = '', a = false; v.forEach((x, i) => { if (x == null) { a = false; return; } p += `${a ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(x).toFixed(1)}`; a = true; }); return p; };
      let s = `<text class="t" x="${ml - 6}" y="11" text-anchor="end">${e.u}</text>`; for (let y = 0; y <= ym + 1e-9; y += paso) s += `<line class="${y ? 'g' : 'b'}" x1="${ml}" x2="${W - mr}" y1="${Y(y)}" y2="${Y(y)}"/><text class="t" x="${ml - 6}" y="${Y(y) + 4}" text-anchor="end">${e.tope && y === ym ? ym + '+' : nf(y, paso < 1 ? 1 : 0)}</text>`;
      const cada = W < 460 ? 12 : 6; for (let i = 0; i <= N; i++) { const t = h.time[i0 + i], hh = +t.slice(11, 13); if (hh % cada === 0) s += `<text class="t" x="${X(i)}" y="${H - 18}" text-anchor="middle">${t.slice(11, 13)}</text>`; if (hh === 0) s += `<line class="d" x1="${X(i)}" x2="${X(i)}" y1="${mt}" y2="${H - mb}"/>${X(i) < W - 60 ? `<text class="t" x="${X(i) + 3}" y="${H - 4}">${sarFmtDia(t)}</text>` : ''}`; }
      const p0 = S[0].v; if (!p0.includes(null)) s += `<path class="a0" d="${linea(p0)}L${X(N)} ${Y(0)}L${X(0)} ${Y(0)}Z"/>`;
      s += S.slice().reverse().map(q => `<path class="l s${q.j}" d="${linea(q.v)}"/>`).join('') + `<g class="m"><line x1="0" x2="0" y1="${mt}" y2="${H - mb}"/>${S.map(q => `<circle class="s${q.j}" r="4.5"/>`).join('')}</g>`;
      g.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" tabindex="0" role="img" aria-label="${e.n} pronosticado para las próximas 72 horas, en ${e.u}. Usa las flechas para recorrer las horas.">${s}</svg>`;
      const svg = g.firstChild, m = svg.querySelector('.m');
      const mover = i => { marcaH = Math.max(0, Math.min(N, i)); m.firstChild.setAttribute('x1', X(marcaH)); m.firstChild.setAttribute('x2', X(marcaH)); m.querySelectorAll('circle').forEach((c, k) => { const v = S[k].v[marcaH]; c.style.display = v == null ? 'none' : ''; if (v != null) { c.setAttribute('cx', X(marcaH)); c.setAttribute('cy', Y(v)); } }); leer(e, S); };
      const ev = q => mover(Math.round((q.clientX - svg.getBoundingClientRect().left - ml) / (W - ml - mr) * N));
      svg.onpointermove = ev; svg.onpointerdown = ev; svg.onkeydown = q => { const dx = { ArrowRight: 1, ArrowLeft: -1 }[q.key]; if (dx) { q.preventDefault(); mover(marcaH + dx); } };
      mover(marcaH);
      cont.querySelector('.sar-evo-t .sar-tabla-scroll').innerHTML = `<table class="sar-tob"><thead><tr><th>Hora</th>${S.map(q => `<th>${q.n} (${e.u})</th>`).join('')}</tr></thead><tbody>${Array.from({ length: Math.floor(N / 3) + 1 }, (_, k) => k * 3).map(i => `<tr><th scope="row">${sarFmtDia(h.time[i0 + i])} ${sarFmtHora(h.time[i0 + i])}</th>${S.map(q => `<td>${num(e, q.v[i])}${q.d && q.v[i] != null && q.d[i0 + i] != null ? ' ' + sarCompas(q.d[i0 + i]) : ''}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    }
    cont.querySelectorAll('[data-e]').forEach(b => { b.onclick = () => { evoSel = b.dataset.e; dibujar(); }; });
    // La pestaña puede estar oculta al armar la ficha: se dibuja cuando toma su ancho y cuando este cambia.
    if (evoObs) evoObs.disconnect(); evoObs = new ResizeObserver(() => { if (Math.floor(g.clientWidth) !== ancho) dibujar(); }); evoObs.observe(g); dibujar();
  }
  // Al releer los datos publicados se actualizan estos dos bloques sin redibujar la ficha, para no interrumpir lo que se escribe.
  function datosActualizados() {
    if (!ultimo) return;
    const env = ultimo.env, primera = !env.listo;
    Object.assign(env, entorno(ultimo.lat, ultimo.lon));
    if (primera && !card.contains(document.activeElement)) { pintar(); return; }
    for (const [sel, html] of [['.sar-avisos', bloqueAvisos(env)], ['.sar-obs', bloqueObservaciones(env)]]) { const b = res.querySelector(sel); if (b) b.outerHTML = html; }
    pintarFranja(env); { const r = res.querySelector('.sar-r-avisos'); if (r) r.innerHTML = resumenAvisos(env); }
  }

  function pintar() {
    if (!ultimo) return;
    const { lat, lon, env, d } = ultimo, h = d?.a.hourly, mh = d?.m?.hourly || {};
    const horaAhora = sarHoraLocal(new Date(ultimo.t));
    let i0 = h ? h.time.indexOf(horaAhora) : -1; if (h && i0 < 0) i0 = 0;
    const val = (k, i) => (h && h[k] ? h[k][i] : null), mval = (k, i) => (mh[k] ? mh[k][i] : null);
    dibujarMapa(lat, lon, env, h ? { viento: val('wind_speed_10m_ecmwf_ifs', i0), dir: val('wind_direction_10m_ecmwf_ifs', i0), raf: val('wind_gusts_10m_ecmwf_ifs', i0),
      ola: mval('wave_height', i0), agua: mval('sea_surface_temperature', i0) } : null);
    const incidente = sarMsChile(horaCaso()), transcurrido = isNaN(incidente) ? null : (ultimo.t - incidente) / 3600e3;
    let html = `<div class="sar-met" data-v="meteo">${bloqueAvisos(env)}`, luzTxt = null;
    // 2. Condiciones ahora
    if (h) {
      html += bloquePronostico(h, mh, i0);
      // 3. Luz
      const dias = d.a.daily || {}, sr = dias.sunrise_ecmwf_ifs || dias.sunrise || [], ss = dias.sunset_ecmwf_ifs || dias.sunset || [];
      const k = (dias.time || []).indexOf(horaAhora.slice(0, 10));
      let luz = '';
      if (k >= 0 && sr[k] && ss[k]) {
        // Todas las horas son de Chile continental: se comparan como texto convertido a una misma referencia.
        const t = x => Date.parse(x.slice(0, 16) + ':00Z'), ahoraT = t(sarIsoChile(ultimo.t));
        const salida = t(sr[k]), puesta = t(ss[k]);
        luz = ahoraT < salida ? `Noche · amanece a las <b>${sarFmtHora(sr[k])}</b>` : ahoraT < puesta ? `Quedan <b>${nf((puesta - ahoraT) / 3600e3, 1)} h</b> de luz · puesta a las <b>${sarFmtHora(ss[k])}</b>`
          : `Noche · amanece a las <b>${sr[k + 1] ? sarFmtHora(sr[k + 1]) : '–'}</b>`;
      }
      luzTxt = luz;
    }
    // 4. Observaciones cercanas
    html += bloqueObservaciones(env) + (h ? bloqueEvolucion() : '') + '</div>';
    let deriva = null; const sinPron = v => `<div class="sar-blq" data-v="${v}"><p class="sar-error">Sin pronóstico en la posición no se puede calcular.</p></div>`;
    if (h) { deriva = ultimo.deriva = calcularDeriva(lat, lon, h, mh); busCtx = { lat, lon, d: deriva, h, mh, env, i0 }; } else busCtx = null;
    const bloques = h ? bloquesMedios(h, mh, i0, d.a.daily || {}) : null;
    const agua = mval('sea_surface_temperature', i0);
    html = bloqueResumen({ lat, lon, env, deriva, luz: luzTxt, agua, transcurrido }) + html
      + (h ? `<div data-v="deriva">${bloqueDeriva(deriva)}${bloqueEnsemble(lat, lon, deriva)}</div><div data-v="busqueda">${bloqueBusqueda()}</div>` : sinPron('deriva') + sinPron('busqueda'))
      // Abrigos del Derrotero: se completa al cargar los lugares
      + `<div class="sar-blq sar-abrigos" data-v="abrigos"><h3>Abrigos cercanos (Derrotero)</h3><p class="sar-cargando">Buscando caletas y fondeaderos…</p></div>`
      + (h ? `<div data-v="sitrep">${bloqueSitrep()}</div>` : sinPron('sitrep'))
      + `<details class="sar-fuentes"><summary>Fuentes y metodologías</summary><p class="sar-nota">Pronóstico puntual Open-Meteo (ECMWF IFS 9 km y NOAA GFS para viento, ráfaga y visibilidad; Météo-France para oleaje, temperatura del agua y corriente), observaciones y avisos de MeteoIA.</p></details>
      <p class="sar-nota">Herramienta de apoyo en validación: no reemplaza los procedimientos SAR, los avisos oficiales ni las herramientas de planificación de búsqueda.</p>`;
    res.innerHTML = html; aplicarVista(); if (h) enlazarEvolucion(h, mh, i0);
    pintarFranja(env); pintarTarjetas(h, mh, i0, bloques, transcurrido); pintarMedios(bloques); pintarTiempos(deriva, transcurrido);
    derroteroCargar().then(() => {
      const b = res.querySelector('.sar-abrigos'); if (!b || ultimo?.lat !== lat || ultimo?.lon !== lon) return;
      const A = derroteroCerca([lat, lon], 30, true, 6);
      b.innerHTML = `<h3>Abrigos cercanos (Derrotero)</h3>` + (A.length ? A.map(o => `<p class="der-item" data-i="${A.indexOf(o)}" data-la="${o.x.la}" data-lo="${o.x.lo}" title="Mostrar en el mapa"><b>${escH(o.x.n)}</b> · ${nf(o.mn, 1)} mn al ${String(Math.round(o.rumbo)).padStart(3, '0')}°${o.x.me ? ' · <i>solo embarcaciones menores</i>' : ''}<br><small>${escH(o.x.tx)} (Vol. ${escH(o.x.v)}${o.x.c ? ', carta ' + escH(o.x.c) : ''})</small>${sarTextoIncompleto(o.x.tx) ? '<br><b class="sar-av-txt">Al texto extraído le falta un dato de profundidad: verificar en el Derrotero y en la carta.</b>' : ''}</p>`).join('')
        : '<p>No hay caletas ni fondeaderos del Derrotero a 30 mn o menos de la posición.</p>') + '<p class="sar-nota">Pulsa un abrigo para verlo marcado en el mapa con su nombre. Distancia y rumbo verdadero desde la posición del caso. Texto extraído automáticamente del Derrotero de la Costa de Chile (Pub. SHOA 3001 a 3006); verificar en la carta.</p>';
      // En el mapa: todos los abrigos de la lista como puntos; al pulsar uno, queda marcado con su nombre y la línea desde el caso.
      grupoAbrigos.clearLayers(); abrigoSel.clearLayers();
      A.forEach((o, i) => L.circleMarker([o.x.la, o.x.lo], { radius: 5, color: '#fff', weight: 1.5, fillColor: '#0aa37f', fillOpacity: 1 })
        .bindTooltip(`${escH(o.x.n)} · ${nf(o.mn, 1)} mn`, { direction: 'top', offset: [0, -4] }).on('click', () => mostrarAbrigo(A, i, [lat, lon], b)).addTo(grupoAbrigos));
      b.querySelectorAll('.der-item').forEach(d => d.onclick = () => mostrarAbrigo(A, +d.dataset.i, [lat, lon], b));
      { const k = A.findIndex(o => o.x.n === abrigoNombre); if (k >= 0) mostrarAbrigo(A, k, [lat, lon], b, true); else abrigoNombre = null; }
    });
    if (deriva && deriva.ok) {
      dibujarDeriva(lat, lon, deriva);
      // Encuadre: última posición conocida, trayectoria y círculo del error, sin quedar bajo la ficha.
      const lim = limitesDeriva(deriva);
      if (!map.getBounds().pad(-0.05).contains(lim)) {
        const ancho = anchoFicha(), alto = altoFicha();
        map.fitBounds(lim, { paddingTopLeft: [60, 70], paddingBottomRight: [ancho + 40, alto + 40], maxZoom: 11, animate: false });
      }
    }
    res.querySelectorAll('.sar-der-in').forEach(inp => inp.onchange = () => {
      const c = caso(); if (!c) return;
      const v = inp.tagName === 'SELECT' ? inp.value : parseFloat(String(inp.value).replace(',', '.'));
      c[inp.dataset.k] = inp.tagName === 'SELECT' ? v : (isFinite(v) && v >= 0 ? v : null);
      if (caso()) guardar(); pintar();
    });
    enlazarEnsemble(lat, lon, deriva); enlazarBusqueda(); enlazarSitrep();
  }

  // En el mapa: etiqueta fija con las condiciones del punto, línea al centro coordinador más cercano y estaciones de referencia.
  function dibujarMapa(lat, lon, env, c) {
    grupoMapa.clearLayers();
    if (marca && !card.hidden) {
      marca.unbindTooltip();
      const cs = caso(), f = sarFase(cs?.fase), tit = `<b>${escH(cs ? cs.nombre : 'Caso SAR')}</b> · ${f.nombre}`;
      const txt = c ? `${tit}<br>${nf(c.viento, 0)} kt ${sarCompas(c.dir)} (ráf. ${nf(c.raf, 0)})<br>Ola ${nf(c.ola, 1)} m · agua ${nf(c.agua, 1)} °C` : tit;
      marca.bindTooltip(txt, { permanent: true, direction: 'top', offset: [0, -18], className: 'sar-etiqueta sar-et-' + (cs?.fase || 'nd') }).openTooltip();
    }
    const cen = env.centros[0];
    if (cen) {
      const c0 = SAR.features.find(f => f.properties.tipo === 'centro' && f.properties.nombre === cen.nombre).geometry.coordinates;
      L.polyline([[c0[1], c0[0]], [lat, lon]], { color: '#ff6a00', weight: 2.5, dashArray: '8 6', interactive: false }).addTo(grupoMapa);
      L.circleMarker([c0[1], c0[0]], { radius: 7, color: '#fff', weight: 2, fillColor: '#ff6a00', fillOpacity: 1 })
        .bindTooltip(`${escH(cen.nombre)} · ${Math.round(cen.mn)} mn al caso`, { permanent: true, direction: 'bottom', offset: [0, 10], className: 'sar-etiqueta sar-etiqueta-centro' }).addTo(grupoMapa);
    }
    for (const { s, mn } of env.estaciones) L.polyline([[s.lat, s.lon], [lat, lon]], { color: '#147b88', weight: 1.5, dashArray: '3 5', opacity: .8, interactive: false })
      .bindTooltip(`${escH(ctx.nombreEst(s))} · ${Math.round(mn)} mn`).addTo(grupoMapa);
  }

  // ---- Deriva (IAMSAR vol. II, 4.4–4.5; vol. III, sección 12) ----
  // Paso horario desde la hora del incidente hasta la hora del dátum: deriva = corriente total en el agua + abatimiento.
  // Se usan el viento (ECMWF 9 km) y la corriente (Météo-France) pronosticados en la posición inicial durante todo el intervalo.
  function calcularDeriva(lat, lon, h, mh) {
    const c = caso() || {};
    const objeto = SAR_OBJETOS[c.objeto] ? c.objeto : 'piw', obj = SAR_OBJETOS[objeto];
    const k = obj.k != null ? obj.k : (c.factor != null ? c.factor / 100 : null);
    const X = c.errX ?? 1, Y = c.errY ?? 0.5, plazo = +(c.plazo ?? 0);
    const out = { objeto, k, X, Y, plazo, ok: false };
    const hi = horaCaso(); if (!hi) { out.motivo = 'Indica la hora del incidente para calcular la deriva.'; return out; }
    if (k == null) { out.motivo = 'Indica el abatimiento del objeto como porcentaje del viento (cartas de abatimiento del IAMSAR).'; return out; }
    const t = h.time, T0 = sarMsChile(t[0]), tIni = sarMsChile(hi), tFin = Math.min(ultimo.t + plazo * 3600e3, T0 + t.length * 3600e3);
    if (tIni >= tFin) { out.motivo = 'La hora del incidente no es anterior a la hora del dátum: escribe una hora del incidente anterior o elige en "Dátum para" un plazo de +3 h o más.'; return out; }
    if (tIni < T0) { out.motivo = 'El incidente es anterior al período con datos (máximo 7 días).'; return out; }
    const sinCorriente = !mh.ocean_current_velocity;
    let p = [lat, lon]; const tray = [p.slice()], hs = [0], aire = [0, 0]; let horas = 0;
    // Pasos de hora en hora; el primero y el último cubren solo la fracción de hora que corresponde.
    for (let i = Math.floor((tIni - T0) / 3600e3); i < t.length; i++) {
      const dt = (Math.min(tFin, T0 + (i + 1) * 3600e3) - Math.max(tIni, T0 + i * 3600e3)) / 3600e3; if (dt <= 0) break;
      const w = h.wind_speed_10m_ecmwf_ifs?.[i] ?? h.wind_speed_10m_gfs_global?.[i], wd = h.wind_direction_10m_ecmwf_ifs?.[i] ?? h.wind_direction_10m_gfs_global?.[i];
      const cv = sinCorriente ? 0 : (mh.ocean_current_velocity[i] ?? 0) / 1.852, cd = sinCorriente ? 0 : (mh.ocean_current_direction[i] ?? 0);
      if (w != null && wd != null) { aire[0] -= w * dt * Math.sin(wd * Math.PI / 180); aire[1] -= w * dt * Math.cos(wd * Math.PI / 180); }   // recorrido del viento, en mn
      // Componentes (hacia el E y hacia el N) en nudos.
      let ve = cv * Math.sin(cd * Math.PI / 180), vn = cv * Math.cos(cd * Math.PI / 180);
      if (w != null && wd != null && k > 0) { const sot = (wd + 180) % 360; ve += k * w * Math.sin(sot * Math.PI / 180); vn += k * w * Math.cos(sot * Math.PI / 180); }
      const vel = Math.hypot(ve, vn), rumbo = (Math.atan2(ve, vn) * 180 / Math.PI + 360) % 360;
      p = sarMover(p[0], p[1], rumbo, vel * dt); tray.push(p.slice()); horas += dt; hs.push(horas);
    }
    // La trayectoria termina donde toca tierra (solo con la costa detallada: la simplificada cierra bahías y puertos).
    const libre = p, tierra = costaDet ? mascaraTierra() : null, toca = sarContactoCosta(tray, hs, tierra); let costa = null;
    if (toca) { tray.splice(toca.tramo); tray.push(toca.punto); p = toca.punto; costa = { horas: toca.horas, t: tIni + toca.horas * 3600e3 }; }
    const dist = sarMillas([lat, lon], p), rumboTotal = dist > 0.01 ? sarRumbo([lat, lon], p) : null;
    // Error probable de la velocidad de deriva: 0,3 kt por componente (corriente y, si corresponde, abatimiento).
    const DVe = Math.sqrt(0.3 ** 2 + (k > 0 ? 0.3 ** 2 : 0)), De = DVe * horas, E = Math.sqrt(De ** 2 + X ** 2 + Y ** 2);
    return Object.assign(out, { ok: true, datum: p, libre, costa, sinCosta: !costaDet, enTierra: !!(tierra && tierra(lat, lon)), tray, aire, horas, dist, rumbo: rumboTotal, vel: horas > 0 ? dist / (costa ? Math.max(costa.horas, 1 / 60) : horas) : 0, DVe, De, E, sinCorriente, hora: sarIsoChile(tFin) });
  }
  const avisoCosta = d => d.enTierra ? '<p class="sar-error">La última posición conocida cae sobre tierra según la línea de costa: revisa las coordenadas o ingresa un punto en el agua.</p>'
    : d.costa ? `<p class="sar-error"><b>La deriva llega a la costa el ${fmtAviso(new Date(d.costa.t))}</b> (hora estimada, a las ${nf(d.costa.horas, 1)} h del incidente). El dátum queda en la orilla: además del mar, considerar búsqueda en el litoral. Calcula el área probable, más abajo, para ver el tramo de costa.</p>`
    : d.sinCosta ? '<p class="sar-nota">No se pudo descargar la costa detallada: verifica en el mapa que la trayectoria no cruce tierra.</p>' : '';
  function bloqueDeriva(d) {
    const c = caso() || {};
    const opts = Object.entries(SAR_OBJETOS).map(([k, o]) => `<option value="${k}"${k === d.objeto ? ' selected' : ''}>${o.nombre}${o.k ? ` (≈${Math.round(o.k * 1000) / 10} % del viento)` : ''}</option>`).join('');
    const plazos = [0, 3, 6, 12, 24, 48, 72].map(x => `<option value="${x}"${+d.plazo === x ? ' selected' : ''}>${x ? '+' + x + ' h (planificación)' : 'Ahora'}</option>`).join('');
    const num = v => v == null ? '' : String(v).replace('.', ',');
    let html = `<div class="sar-blq sar-deriva"><h3>Deriva y dátum</h3>
      <div class="sar-der-form"><label>Objeto de la búsqueda<select class="sar-der-in" data-k="objeto">${opts}</select></label>
      ${d.objeto === 'otro' ? `<label>Abatimiento (% del viento)<input class="sar-der-in${c.factor == null ? ' sar-falta' : ''}" data-k="factor" id="sarFactor" inputmode="decimal" value="${num(c.factor)}" placeholder="ej. 3"></label>` : ''}
      <label>Dátum para<select class="sar-der-in" data-k="plazo">${plazos}</select></label>
      <label>Error posición inicial X (mn)<input class="sar-der-in" data-k="errX" inputmode="decimal" value="${num(d.X)}"></label>
      <label>Error medio de búsqueda Y (mn)<input class="sar-der-in" data-k="errY" inputmode="decimal" value="${num(d.Y)}"></label></div>`;
    if (!d.ok) return html + `<p class="sar-nota">${d.motivo}</p></div>`;
    html += `<p>Deriva de <b>${nf(d.dist, 1)} mn</b>${d.rumbo != null ? ` hacia el <b>${sarCompas(d.rumbo)}</b> (${Math.round(d.rumbo)}°)` : ''} en ${nf(d.costa ? d.costa.horas : d.horas, 1)} h · velocidad media ${nf(d.vel, 2)} kt</p>
      ${avisoCosta(d)}
      <p>Dátum (${d.hora.slice(8, 10)}/${d.hora.slice(5, 7)} ${sarFmtHora(d.hora)} h): <b>${sarDM(d.datum[0], 'N', 'S')} · ${sarDM(d.datum[1], 'E', 'W')}</b></p>
      <p>Error total probable <b>E = ${nf(d.E, 1)} mn</b> (De ${nf(d.De, 1)} · X ${nf(d.X, 1)} · Y ${nf(d.Y, 1)} mn): círculo con 50 % de probabilidad de contener a los supervivientes.</p>
      ${d.sinCorriente ? '<p class="sar-error">Sin dato de corriente en la posición: la deriva solo considera el abatimiento.</p>' : ''}
      <details class="sar-sup-info"><summary>Supuestos del cálculo</summary>
      <p>Deriva = corriente total en el agua + abatimiento, paso horario desde la hora del incidente. ${SAR_OBJETOS[d.objeto].nota ? 'Persona en el agua: ' + SAR_OBJETOS[d.objeto].nota + '.' : 'Abatimiento hacia sotavento, sin divergencia lateral.'} Viento ECMWF 9 km y corriente Météo-France pronosticados <b>en la posición inicial</b> durante todo el intervalo (válido para derivas cortas; no incluye corriente de marea local ni de arrastre por separado). La trayectoria se detiene donde toca la costa (GSHHG, detalle de unos 65 m); el error E se mantiene para todo el intervalo, porque el objeto pudo no varar ahí.</p>
      <p>Error de la velocidad de deriva 0,3 kt por componente (valor por defecto del IAMSAR cuando no hay mejor estimación); De = error × horas; E = √(De² + X² + Y²).</p>
      <p class="sar-nota">Fuentes: Manual IAMSAR vol. II ed. 2016, párrafos 4.4 y 4.5; vol. III ed. 2022, sección 12 (págs. 12-4 y 12-5). Herramienta de apoyo: no reemplaza la planificación de búsqueda del MRCC.</p></details></div>`;
    return html;
  }
  function dibujarDeriva(lat, lon, d) {
    L.circleMarker([lat, lon], { radius: 5, color: '#fff', weight: 2, fillColor: '#5b6673', fillOpacity: 1 }).bindTooltip('Última posición conocida (hora del incidente)').addTo(grupoMapa);
    L.polyline(d.tray, { color: '#7a3cff', weight: 3, opacity: .9 }).bindTooltip(`Deriva ${nf(d.dist, 1)} mn en ${nf(d.costa ? d.costa.horas : d.horas, 1)} h`).addTo(grupoMapa);
    const cir = L.circle(d.datum, { radius: d.E * 1852, color: '#7a3cff', weight: 2, dashArray: '6 5', fillColor: '#7a3cff', fillOpacity: .08 })
      .bindTooltip(`Error total probable E = ${nf(d.E, 1)} mn`).addTo(grupoMapa);
    L.marker(d.datum, { icon: L.divIcon({ className: 'sar-datum', html: '<svg width="26" height="24" viewBox="0 0 26 24"><path d="M13 2 24 22H2Z" fill="#7a3cff" stroke="#fff" stroke-width="2"/></svg>', iconSize: [26, 24], iconAnchor: [13, 16] }) })
      .bindTooltip(`<b>Dátum</b> ${sarFmtHora(d.hora)} h${d.costa ? `<br><b>Llega a la costa</b> el ${fmtAviso(new Date(d.costa.t))}` : ''}<br>${sarDM(d.datum[0], 'N', 'S')} · ${sarDM(d.datum[1], 'E', 'W')}`, { direction: 'bottom', offset: [0, 8] }).addTo(grupoMapa);
    return cir;
  }

  // ---- Abrigos del Derrotero en el mapa
  const grupoAbrigos = L.layerGroup().addTo(map), abrigoSel = L.layerGroup().addTo(map);
  let abrigoNombre = null;
  function mostrarAbrigo(A, i, pos, bloque, sinEncuadre) {
    const o = A[i]; if (!o) return; abrigoNombre = o.x.n; const ll = [o.x.la, o.x.lo], rumbo = String(Math.round(o.rumbo)).padStart(3, '0');
    abrigoSel.clearLayers();
    L.polyline([pos, ll], { color: '#0aa37f', weight: 2.5, dashArray: '7 6', opacity: .95 }).bindTooltip(`${nf(o.mn, 1)} mn al ${rumbo}°`, { sticky: true }).addTo(abrigoSel);
    L.circleMarker(ll, { radius: 15, color: '#0aa37f', weight: 3, fillColor: '#0aa37f', fillOpacity: .18 }).addTo(abrigoSel);
    L.marker(ll, { zIndexOffset: 900, icon: L.divIcon({ className: 'sar-abrigo', iconSize: [30, 30], iconAnchor: [15, 15],
      html: '<svg width="30" height="30" viewBox="0 0 30 30"><circle cx="15" cy="15" r="13" fill="#0aa37f" stroke="#fff" stroke-width="2.5"/><g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><circle cx="15" cy="9" r="2"/><path d="M15 11v11M10.5 14h9M8 18c.8 3.3 3.6 4.5 7 4.5s6.200-1.200 7-4.500"/></g></svg>' }) })
      .bindTooltip(`<b>${escH(o.x.n)}</b><br>${nf(o.mn, 1)} mn al ${rumbo}° desde el caso${o.x.me ? '<br><i>solo embarcaciones menores</i>' : ''}`, { permanent: true, direction: 'top', offset: [0, -17], className: 'sar-abrigo-tip' })
      .bindPopup(`<b>${escH(o.x.n)}</b><br>${sarDM(o.x.la, 'N', 'S')} · ${sarDM(o.x.lo, 'E', 'W')}<br>${nf(o.mn, 1)} mn al ${rumbo}° desde el caso${o.x.me ? '<br><i>Solo embarcaciones menores</i>' : ''}<div style="margin-top:5px;max-width:270px;font-size:12px">${escH(o.x.tx)} (Derrotero, vol. ${escH(o.x.v)}${o.x.c ? ', carta ' + escH(o.x.c) : ''})</div>`, { maxWidth: 300 }).addTo(abrigoSel);
    if (bloque) bloque.querySelectorAll('.der-item').forEach(d => d.classList.toggle('sel', +d.dataset.i === i));
    // Encuadre: el caso y el abrigo a la vista, sin quedar bajo la ficha.
    if (sinEncuadre) return;
    map.fitBounds(L.latLngBounds([pos, ll]).pad(0.25), { paddingTopLeft: [60, 70], paddingBottomRight: [anchoFicha() + 40, altoFicha() + 40], maxZoom: 13, duration: .6 });
  }


  // ---- Plan de búsqueda: espaciamiento, patrón y probabilidad de detección (motor en busqueda_sar.js)
  // El patrón de búsqueda es una capa más: se puede apagar y la elección se recuerda en este navegador.
  const grupoBus = L.layerGroup();
  let verBus = false; try { verBus = localStorage.getItem('meteoia_sar_patron') === '1'; } catch (e) { /* sin almacenamiento */ }   // apagado hasta que se pide
  const aplicarBus = () => { if (verBus && !card.hidden) { if (!map.hasLayer(grupoBus)) grupoBus.addTo(map); } else if (map.hasLayer(grupoBus)) map.removeLayer(grupoBus); };
  const ponerBus = v => { verBus = v; localStorage.setItem('meteoia_sar_patron', v ? '1' : '0'); aplicarBus();
    res.querySelectorAll('.sar-bus-mapa').forEach(c => { c.checked = v; }); };
  if (ctx.ctlCapas && ctx.ctlCapas.addOverlay) ctx.ctlCapas.addOverlay(grupoBus, 'Patrón de búsqueda (Caso SAR)');
  map.on('overlayadd overlayremove', e => { if (e.layer === grupoBus && verBus !== (e.type === 'overlayadd')) ponerBus(e.type === 'overlayadd'); });
  let busCtx = null;
  function planBusqueda() {
    if (!busCtx) return null;
    const { lat, lon, d, h, mh, env } = busCtx, c = caso() || {}, B = c.bus || {};
    if (!d || !d.ok || !h) return null;
    const medio = SAR_BARRIDO[B.medio] ? B.medio : 'buque', T = SAR_BARRIDO[medio];
    const objeto = T.objetos[B.objeto] ? B.objeto : sarObjetoBusqueda(categoriaLeeway(c), medio);
    const iF = Math.max(0, h.time.indexOf(d.hora.slice(0, 13) + ':00'));
    const visM = h.visibility_ecmwf_ifs?.[iF] ?? h.visibility_gfs_global?.[iF], visPron = visM == null ? null : Math.min(20, visM / 1852);
    const vis = B.vis > 0 ? B.vis : (visPron ?? 10);
    const viento = h.wind_speed_10m_ecmwf_ifs?.[iF] ?? h.wind_speed_10m_gfs_global?.[iF] ?? 0, vdir = h.wind_direction_10m_ecmwf_ifs?.[iF] ?? h.wind_direction_10m_gfs_global?.[iF] ?? null, ola = mh.wave_height?.[iF] ?? 0;
    const Wu = sarAnchoBarrido(medio, objeto, vis), ft = sarFactorTiempo(objeto, viento, ola), W = Wu * ft.fw;
    const conNube = !!(ens && ens.estado === 'ok' && ens.resumen && ens.resumen.rect && ens.clave === claveEns(lat, lon, d, c)), R = conNube ? ens.resumen.rect : null;
    const lado = Math.max(2, 2 * d.E);
    const area = R ? { centro: R.centro, largo: R.largo, ancho: R.ancho, rumbo: R.rumbo } : { centro: d.datum, largo: lado, ancho: lado, rumbo: d.rumbo ?? 0 };
    const dato = conNube ? ens.resumen.masProbable : d.datum, tipo = SAR_PATRONES[B.patron] ? B.patron : 'ps';
    const vel = B.vel > 0 ? B.vel : T.vel, horas = B.horas > 0 ? B.horas : 4, nMed = B.n > 0 ? Math.max(1, Math.round(B.n)) : 1, radio = B.radio > 0 ? B.radio : (medio === 'buque' ? 3 : 10);
    const base = { medio, objeto, vis, visPron, viento, vdir, ola, Wu, ft, W, area, dato, tipo, vel, horas, nMed, radio, conNube, B, hora: d.hora, costa: d.costa };
    if (!(W > 0) && !(B.S > 0)) return { ...base, indetectable: true };
    const S = B.S > 0 ? B.S : W, cen = env.centros[0], inicio = cen ? sarMover(lat, lon, (cen.rv + 180) % 360, cen.mn) : [lat, lon];
    const opts = { tipo, S, inicio, vientoDe: vdir, dato, radio, maxMn: vel * horas * nMed }, pat = sarPatronBusqueda(area, opts);
    // Cobertura: W / S en los patrones de tramos; en el sector, la cobertura media (esfuerzo dividido por el área del círculo).
    const C = !(W > 0) ? null : tipo === 'vs' ? sarCoberturaMedia(pat, W) : W / pat.S, pod = C == null ? null : sarPOD(C);
    let poc = null;
    if (conNube) { const sim = ens.sim, b = ens.k * sim.n, w = pesosEns(); let tot = 0, den = 0; for (let i = 0; i < sim.n; i++) { if (!sim.estado[b + i]) continue; const wi = w ? w[i] : 1; tot += wi; if (sim.estado[b + i] === 1 && pat.dentro([sim.lat[b + i], sim.lon[b + i]])) den += wi; } poc = tot ? den / tot : null; }
    return { ...base, S, opts, pat, C, pod, poc, pos: pod != null && poc != null ? pod * poc : null, horasTotal: pat.totalMn / (vel * nMed) };
  }
  // El plan se confirma para los datos de ese momento: si cambia algo, queda obsoleto.
  const clavePlan = P => JSON.stringify([P.medio, P.objeto, P.tipo, P.S, P.vel, P.horas, P.nMed, P.radio, P.hora, P.conNube, [...P.area.centro, P.area.largo, P.area.ancho, P.area.rumbo].map(v => Math.round(v * 1e3))]);
  const estadoPlan = P => { const k = (caso() || {}).planOk; return !k ? 'no' : P && P.pat && k === clavePlan(P) ? 'si' : 'viejo'; };
  function bloqueBusqueda() {
    const P = planBusqueda(), num = v => v == null ? '' : String(+(+v).toFixed(2)).replace('.', ',');
    if (!P) return '<div class="sar-blq sar-bus"><h3>Plan de búsqueda</h3><p class="sar-nota">Completa la deriva (posición y hora del incidente) para planificar la búsqueda.</p></div>';
    const T = SAR_BARRIDO[P.medio], B = P.B, pos = p => `${sarDM(p[0], 'N', 'S')} · ${sarDM(p[1], 'E', 'W')}`, r3 = v => String(Math.round(v) % 360).padStart(3, '0') + '°', pc = v => nf(100 * v, 0) + ' %';
    const sel = (k, ops, v) => `<select class="sar-bus-in" data-k="${k}">${ops.map(([a, t]) => `<option value="${a}"${a === v ? ' selected' : ''}>${escH(t)}</option>`).join('')}</select>`;
    let html = `<div class="sar-blq sar-bus"><h3>Plan de búsqueda</h3>
      ${P.pat ? `<p class="sar-plan sar-plan-${estadoPlan(P)}">${{ si: 'Plan confirmado', no: 'Vista preliminar, sin confirmar', viejo: 'Plan obsoleto: los datos cambiaron después de confirmarlo' }[estadoPlan(P)]}</p>` : ''}
      <label class="sar-bus-chk"><input type="checkbox" class="sar-bus-mapa"${verBus ? ' checked' : ''}> Dibujar el patrón en el mapa</label>
      <p class="sar-nota">El patrón es el recorrido que se propone para el medio de búsqueda dentro del área: las líneas celestes son los tramos a navegar y el punto marca dónde empezar. No es el área de búsqueda, que es el rectángulo o el círculo del dátum.</p>
      <div class="sar-der-form"><label>Medio de búsqueda${sel('medio', Object.entries(SAR_BARRIDO).map(([k, t]) => [k, t.nombre]), P.medio)}</label>
      <label>Objeto buscado${sel('objeto', Object.entries(T.objetos).map(([k, o]) => [k, o[0]]), P.objeto)}</label>
      <label>Patrón${sel('patron', Object.entries(SAR_PATRONES), P.tipo)}</label>
      <label title="Vacío: visibilidad pronosticada en el área a la hora del dátum">Visibilidad (mn)<input class="sar-bus-in" data-k="vis" inputmode="decimal" value="${num(B.vis)}" placeholder="${num(P.vis)}"></label>
      <label title="Vacío: el espaciamiento que resulta de la tabla y del factor por tiempo">Espaciamiento S (mn)<input class="sar-bus-in" data-k="S" inputmode="decimal" value="${num(B.S)}" placeholder="${P.W > 0 ? num(P.W) : '–'}"></label>
      <label>Velocidad de búsqueda (kt)<input class="sar-bus-in" data-k="vel" inputmode="decimal" value="${num(B.vel)}" placeholder="${num(P.vel)}"></label>
      <label>Horas en el área<input class="sar-bus-in" data-k="horas" inputmode="decimal" value="${num(B.horas)}" placeholder="${num(P.horas)}"></label>
      <label title="Medios iguales que se reparten el área en partes iguales">Número de medios<input class="sar-bus-in" data-k="n" inputmode="numeric" value="${num(B.n)}" placeholder="1"></label>
      ${P.tipo === 'vs' ? `<label title="Buques: 2 a 5 mn. Aeronaves: 5 a 20 mn">Radio del sector (mn)<input class="sar-bus-in" data-k="radio" inputmode="decimal" value="${num(B.radio)}" placeholder="${num(P.radio)}"></label>` : ''}</div>
      <p>Condiciones en el área (${P.hora.slice(8, 10)}/${P.hora.slice(5, 7)} ${sarFmtHora(P.hora)} h): visibilidad <b>${P.visPron == null ? 'sin dato' : P.visPron >= 10.7 ? 'más de 10 mn' : nf(P.visPron, 1) + ' mn'}</b>, viento <b>${nf(P.viento, 0)} kt</b>${P.vdir != null ? ' del ' + sarCompas(P.vdir) : ''}, ola <b>${nf(P.ola, 1)} m</b>: condiciones <b>${P.ft.nombre}</b> para la detección.</p>
      <p>${P.medio === 'buque' ? 'Espaciamiento sin corregir S<sub>u</sub>' : 'Ancho de barrido sin corregir'} <b>${nf(P.Wu, 1)} mn</b> × factor por tiempo f<sub>w</sub> <b>${String(P.ft.fw).replace('.', ',')}</b> = <b>${nf(P.W, 2)} mn</b></p>`;
    if (P.indetectable) return html + `<p class="sar-error">Con esta visibilidad la tabla da un ancho de barrido nulo para este objeto y este medio: la búsqueda visual no es efectiva. Cambia el medio, o indica un espaciamiento a mano.</p></div>`;
    const p = P.pat, h1 = h => h < 1 ? nf(h * 60, 0) + ' min' : nf(h, 1) + ' h', tot = P.horasTotal, alcanza = tot <= P.horas + 1e-6;
    html += `<p>Área a cubrir: <b>${nf(P.area.largo, 1)} × ${nf(P.area.ancho, 1)} mn</b> (${nf(P.area.largo * P.area.ancho, 0)} mn²), ${P.conNube ? 'el rectángulo de búsqueda de la deriva por ensemble' : 'cuadrado de lado 2E centrado en el dátum IAMSAR (calcula el área por ensemble para afinarla)'}.</p>`;
    if (!P.conNube && P.costa) html += '<p class="sar-error">El dátum está en la orilla: parte de esta área es tierra. Antes de usar el plan, calcula el área probable en la pestaña Deriva, que separa el mar del litoral.</p>';
    if (p.tipo === 'ps' || p.tipo === 'cs') html += `<p><b>${p.n} tramos de ${nf(p.tramoMn, 1)} mn</b> a los rumbos <b>${r3(p.rumbos[0])} / ${r3(p.rumbos[1])}</b>, separados <b>${nf(p.S, 2)} mn</b>${Math.abs(p.S - P.S) > 0.005 ? ` (ajustado desde ${nf(P.S, 2)} mn para cubrir el área exacta)` : ''}. El primer tramo va a medio espaciamiento del borde.</p>`;
    else if (p.tipo === 'ss') html += `<p>Parte en ${P.conNube ? 'la posición más probable' : 'el dátum'}, primer tramo al <b>${r3(p.rumbos[0])}</b> (contra el viento), virajes de 90° a estribor y tramos de ${nf(P.S, 2)}, ${nf(P.S, 2)}, ${nf(2 * P.S, 2)}, ${nf(2 * P.S, 2)}, ${nf(3 * P.S, 2)}… mn. ${p.nTotal} tramos para cubrir el área.</p>`;
    else html += `<p>Parte en ${P.conNube ? 'la posición más probable' : 'el dátum'}, primer tramo al <b>${r3(p.rumbos[0])}</b> (a favor del viento), radio <b>${nf(p.radio, 1)} mn</b>, virajes de 120° a estribor: siete tramos y 9 radios de recorrido. Si no hay resultado, se repite girado 30°.</p>`;
    html += `<p>Recorrido total <b>${nf(p.totalMn, 1)} mn</b>: <b>${h1(tot)}</b> a ${nf(P.vel, 0)} kt${P.nMed > 1 ? ` con ${P.nMed} medios` : ''}. ${alcanza ? `Alcanza en las ${num(P.horas)} h disponibles.` : `<span class="sar-error">En ${num(P.horas)} h se cubre el <b>${pc(p.fraccion)}</b> del patrón (${nf(p.hechoMn, 1)} mn): faltan ${h1(tot - P.horas)}, más medios o un espaciamiento mayor.</span>${(p.tipo === 'ps' || p.tipo === 'cs') ? ' Con poco tiempo, el cuadrado expansivo desde la posición más probable concentra el esfuerzo donde hay más probabilidad.' : ''}`}</p>
      <p>Punto de inicio de la búsqueda: <b>${pos(p.pts[0])}</b></p>`;
    const previas = ((caso() || {}).busquedas || []).length;
    if (P.C != null) html += `<p>${p.tipo === 'vs' ? 'Cobertura media C = W × recorrido / área del círculo' : 'Factor de cobertura C = W / S'} = <b>${nf(P.C, 2)}</b> · probabilidad de detección <b>${pc(P.pod)}</b> en lo barrido${p.tipo === 'vs' ? ' (promedio: es mayor cerca del centro y menor hacia el borde)' : ''}${P.poc != null ? ` · ${p.tipo === 'vs' ? 'el círculo' : 'el patrón'}${alcanza ? '' : ' (la parte que alcanza a recorrerse)'} contiene el <b>${pc(P.poc)}</b> de la probabilidad${previas ? ' que queda' : ''} · probabilidad de éxito de esta búsqueda <b>${pc(P.pos)}</b>` : ''}.</p>`;
    if (P.conNube && P.pod != null) html += `<p><button type="button" class="sar-bus-reg" title="Guarda esta búsqueda como hecha y sin resultado: el área probable se recalcula descontando lo barrido">Registrar esta búsqueda sin resultado</button> <span class="sar-nota">Úsalo cuando el medio termine el patrón sin encontrar el objeto: la probabilidad se desplaza hacia lo que falta por buscar.</span></p>`;
    html += `<p><button type="button" class="sar-bus-conf">${estadoPlan(P) === 'si' ? 'Quitar confirmación' : 'Confirmar como plan de búsqueda'}</button> <span class="sar-nota">Solo un plan confirmado pasa al párrafo K del SITREP.</span></p>
      <p><button type="button" class="sar-bus-copiar">Copiar plan de búsqueda</button> <button type="button" class="sar-bus-ver">Ver en el mapa</button></p>
      <details class="sar-sup-info"><summary>Puntos de viraje del patrón completo (${p.todo.length})</summary><p>${p.todo.map((q, i) => `${i ? i : 'Inicio'}: ${pos(q)}`).join('<br>')}</p></details>
      <details class="sar-sup-info"><summary>Método y supuestos</summary>
      <p>El espaciamiento para buques y los anchos de barrido para helicóptero y avión provienen de las tablas del Manual IAMSAR, vol. III, sección 3, según el objeto y la visibilidad meteorológica (se interpola entre columnas). Se corrigen con el factor por tiempo f<sub>w</sub>: condiciones moderadas con viento sobre 15 kt u ola sobre 1 m, y fuertes con viento sobre 25 kt u ola sobre 1,5 m. La visibilidad, el viento y la ola son los pronosticados para la hora del dátum.</p>
      <p>Probabilidad de detección POD = 1 − e<sup>−C</sup> (búsqueda aleatoria, la curva más conservadora). Probabilidad de éxito = POD × proporción de partículas de la deriva dentro de lo barrido. Con varios medios se supone que se reparten el área en partes iguales.</p>
      <p><b>Límites:</b> las tablas suponen búsqueda visual de día; de noche o con otros sensores (radar, infrarrojo, bengalas) el ancho de barrido es distinto. No se consideran la fatiga, la altura de vuelo ni el tiempo de tránsito al área. Las tablas se contrastaron con una copia del manual y deben confirmarse con la edición vigente. Herramienta de apoyo: no reemplaza la planificación de búsqueda del MRCC.</p></details></div>`;
    return html;
  }
  function dibujarBusqueda() {
    grupoBus.clearLayers(); aplicarBus(); const P = planBusqueda(); if (!P || !P.pat || card.hidden || !verBus) return;
    const p = P.pat;
    // El patrón completo en línea segmentada; encima, en línea continua, lo que alcanza a recorrerse en las horas disponibles.
    if (p.fraccion < 0.999) L.polyline(p.todo, { color: '#00e5ff', weight: 1.5, opacity: .6, dashArray: '5 6', interactive: false }).addTo(grupoBus);
    L.polyline(p.pts, { color: '#00e5ff', weight: 2.5, opacity: .95 }).bindTooltip(`${SAR_PATRONES[p.tipo]} · ${nf(p.hechoMn, 1)} mn`, { sticky: true }).addTo(grupoBus);
    L.circleMarker(p.pts[0], { radius: 7, color: '#fff', weight: 2, fillColor: '#00b8d4', fillOpacity: 1 }).bindTooltip('Inicio de la búsqueda', { permanent: true, direction: 'left', offset: [-8, 0], className: 'sar-bus-tip' }).addTo(grupoBus);
    // Flecha de sentido en la mitad de cada tramo.
    for (let i = 1; i < p.pts.length; i++) { const a = p.pts[i - 1], b = p.pts[i]; if (sarMillas(a, b) < 0.05) continue;
      L.marker([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], { interactive: false, icon: L.divIcon({ className: 'sar-bus-fl', iconSize: [12, 12], iconAnchor: [6, 6], html: `<svg width="12" height="12" viewBox="0 0 12 12" style="transform:rotate(${sarRumbo(a, b)}deg)"><path d="M6 1 10.5 10 6 7.5 1.5 10Z" fill="#00e5ff" stroke="#003b44" stroke-width=".8"/></svg>` }) }).addTo(grupoBus); }
  }
  function enlazarBusqueda() {
    const blq = res.querySelector('.sar-bus'); if (!blq) return;
    blq.querySelectorAll('.sar-bus-mapa').forEach(c => c.onchange = () => { ponerBus(c.checked); dibujarBusqueda(); });
    blq.querySelectorAll('.sar-bus-in').forEach(inp => inp.onchange = () => {
      const c = caso(); if (!c || !inp.isConnected) return; c.bus = c.bus || {};
      if (inp.tagName === 'SELECT') { c.bus[inp.dataset.k] = inp.value; if (inp.dataset.k === 'medio') { delete c.bus.objeto; delete c.bus.vel; delete c.bus.radio; } }
      else { const v = parseFloat(String(inp.value).replace(',', '.')); c.bus[inp.dataset.k] = isFinite(v) && v > 0 ? v : null; }
      if (caso()) guardar(); actualizarBusqueda();
    });
    const conf = blq.querySelector('.sar-bus-conf'); if (conf) conf.onclick = () => { const c = caso(), P = planBusqueda(); if (!c || !P || !P.pat) return; c.planOk = estadoPlan(P) === 'si' ? null : clavePlan(P); if (caso()) guardar(); actualizarBusqueda(); };
    const reg = blq.querySelector('.sar-bus-reg'); if (reg) reg.onclick = () => {
      const P = planBusqueda(), c = caso(); if (!P || !P.pat || P.pod == null || !c || !ens || !ens.resumen) return;
      const r1 = v => Math.round(v * 1000) / 1000, p5 = q => [Math.round(q[0] * 1e5) / 1e5, Math.round(q[1] * 1e5) / 1e5];
      (c.busquedas = c.busquedas || []).push({ t: ens.resumen.t, area: { centro: p5(P.area.centro), largo: r1(P.area.largo), ancho: r1(P.area.ancho), rumbo: r1(P.area.rumbo) },
        o: { tipo: P.opts.tipo, S: r1(P.opts.S), inicio: p5(P.opts.inicio), vientoDe: P.opts.vientoDe, dato: p5(P.opts.dato), radio: P.opts.radio, maxMn: r1(P.opts.maxMn) },
        pod: r1(P.pod), poc: P.poc == null ? null : r1(P.poc), rot: `${SAR_PATRONES[P.pat.tipo]} · ${SAR_BARRIDO[P.medio].nombre.toLowerCase()}${P.nMed > 1 ? ' × ' + P.nMed : ''}`, pts: P.pat.pts.map(p5) });
      if (caso()) guardar(); pintar();
    };
    const ver = blq.querySelector('.sar-bus-ver'); if (ver) ver.onclick = () => { const P = planBusqueda(); if (!P || !P.pat) return; map.fitBounds(L.latLngBounds(P.pat.todo).pad(0.15), { paddingTopLeft: [50, 70], paddingBottomRight: [anchoFicha() + 40, altoFicha() + 40], maxZoom: 13 }); };
    const cp = blq.querySelector('.sar-bus-copiar'); if (cp) cp.onclick = () => {
      const P = planBusqueda(); if (!P || !P.pat) return; const p = P.pat, pos = q => `${sarDM(q[0], 'N', 'S')} ${sarDM(q[1], 'E', 'W')}`, cs = caso(), r3 = v => String(Math.round(v) % 360).padStart(3, '0');
      const txt = [`${cs ? cs.nombre : 'Caso SAR'} · plan de búsqueda (MeteoIA, herramienta de apoyo)`, `Medio: ${SAR_BARRIDO[P.medio].nombre}${P.nMed > 1 ? ' × ' + P.nMed : ''} · objeto: ${SAR_BARRIDO[P.medio].objetos[P.objeto][0]}`,
        `Patrón: ${SAR_PATRONES[p.tipo]}${p.tipo === 'vs' ? `, radio ${nf(p.radio, 1)} mn` : `, espaciamiento ${nf(p.S, 2)} mn`}${p.rumbos.length > 1 ? `, tramos al ${r3(p.rumbos[0])}/${r3(p.rumbos[1])}` : `, primer tramo al ${r3(p.rumbos[0])}`}`,
        `Recorrido ${nf(p.totalMn, 1)} mn · ${nf(P.horasTotal, 1)} h a ${nf(P.vel, 0)} kt`, P.C != null ? `Cobertura C ${nf(P.C, 2)} · POD ${nf(100 * P.pod, 0)} %${P.pos != null ? ` · probabilidad de éxito ${nf(100 * P.pos, 0)} %` : ''}` : null,
        ...p.todo.map((q, i) => `${i ? 'Punto ' + i : 'Inicio'}: ${pos(q)}`)].filter(Boolean).join('\n');
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => { cp.textContent = 'Copiado'; }, () => { cp.textContent = 'No se pudo copiar'; });
      setTimeout(() => { cp.textContent = 'Copiar plan de búsqueda'; }, 2500);
    };
    dibujarBusqueda();
  }
  // Vuelve a calcular solo este bloque (al cambiar sus datos o la hora mostrada de la deriva).
  let actualizandoBus = false;
  function actualizarBusqueda() {
    const blq = res.querySelector('.sar-bus'); if (!blq || actualizandoBus) return; actualizandoBus = true;
    const abiertos = [...blq.querySelectorAll('details')].map(d => d.open), tmp = document.createElement('div'); tmp.innerHTML = bloqueBusqueda();
    blq.replaceWith(tmp.firstElementChild); res.querySelectorAll('.sar-bus details').forEach((d, i) => { if (abiertos[i]) d.open = true; }); actualizandoBus = false; enlazarBusqueda();
    { const D = datosSitrep(), t = res.querySelector('.sar-sit-txt'); if (D && t) t.value = sarSitrep(D); }   // el párrafo K sigue al plan
  }


  // ---- Borrador de SITREP en formato IAMSAR (texto en sitrep_sar.js)
  function datosSitrep() {
    if (!busCtx) return null;
    const { lat, lon, d, h, mh, i0 } = busCtx, c = caso() || {}, S = c.sit || {};
    const v = (o, k) => (o && o[k] ? o[k][i0] : null), inc = horaCaso() ? new Date(sarMsChile(horaCaso())) : null;
    const P = planBusqueda(), conNube = !!(P && P.conNube);
    let area = null;
    const planOk = !!(P && P.pat && estadoPlan(P) === 'si');
    if (d && d.ok && planOk) {
      const en = S.idioma === 'en', pt = P && P.pat, pd = (v, n) => Number(v).toFixed(n);
      const patron = !pt ? null : en ? `${{ ps: 'Parallel sweep search (PS)', cs: 'Creeping line search (CS)', ss: 'Expanding square search (SS)', vs: 'Sector search (VS)' }[pt.tipo]}, ${pt.tipo === 'vs' ? 'radius ' + pd(pt.radio, 1) + ' NM' : 'track spacing ' + pd(pt.S, 2) + ' NM'}, ${{ buque: 'surface vessel', helo: 'helicopter', avion: 'fixed-wing aircraft' }[P.medio]}`
        : `${SAR_PATRONES[pt.tipo]}, ${pt.tipo === 'vs' ? 'radio ' + pd(pt.radio, 1) + ' mn' : 'espaciamiento ' + pd(pt.S, 2) + ' mn'}, ${SAR_BARRIDO[P.medio].nombre.toLowerCase()}`;
      area = conNube ? { tipo: 'rect', largo: ens.resumen.rect.largo, ancho: ens.resumen.rect.ancho, centro: ens.resumen.rect.centro, vertices: ens.resumen.rect.esquinas, masProbable: ens.resumen.masProbable, hora: new Date(ens.resumen.t * 1000), patron }
        : { tipo: 'circ', radio: d.E, datum: d.datum, costa: d.costa ? new Date(d.costa.t) : null, hora: new Date(sarMsChile(d.hora)), patron };
    }
    const fase = { incertidumbre: 'incerfa', alerta: 'alerfa', peligro: 'detresfa' }[c.fase] || null;
    return { idioma: S.idioma === 'en' ? 'en' : 'es', forma: S.forma === 'breve' ? 'breve' : 'completa', numero: S.n > 0 ? Math.round(S.n) : 1, fase, fecha: new Date(),
      sim: !!c.sim, sinPlan: !planOk, de: S.de, para: S.para, identidad: S.identidad || (c.nombre && !/^Caso \d+$/.test(c.nombre) ? c.nombre : ''), posicion: [lat, lon], horaIncidente: inc && !isNaN(inc) ? inc : null,
      naturaleza: S.naturaleza, personas: S.personas, asistencia: S.asistencia, rcc: S.rcc, descripcion: S.descripcion,
      tiempo: h ? { viento: v(h, 'wind_speed_10m_ecmwf_ifs') ?? v(h, 'wind_speed_10m_gfs_global'), dir: v(h, 'wind_direction_10m_ecmwf_ifs') ?? v(h, 'wind_direction_10m_gfs_global'), racha: v(h, 'wind_gusts_10m_ecmwf_ifs'),
        ola: v(mh, 'wave_height'), olaDir: v(mh, 'wave_direction'), olaPer: v(mh, 'wave_period'), fondo: v(mh, 'swell_wave_height'), fondoDir: v(mh, 'swell_wave_direction'), fondoPer: v(mh, 'swell_wave_period'),
        vis: v(h, 'visibility_ecmwf_ifs') ?? v(h, 'visibility_gfs_global'), tsm: v(mh, 'sea_surface_temperature'), hora: new Date(sarMsChile(h.time[i0])) } : null,
      acciones: S.acciones || c.notas, area, instrucciones: S.instrucciones, planes: S.planes, adicional: S.adicional };
  }
  // Cuatro datos que el coordinador revisa antes de copiar. La revisión vale para el valor revisado: si cambia, se pide de nuevo.
  function revisionSitrep() {
    const c = caso() || {}, S = c.sit || {}, R = S.rev || {}, f = SAR_FASES[c.fase];
    return [['prec', 'Precedencia', f ? (c.fase === 'peligro' ? 'SOCORRO' : 'URGENCIA') : '', 'Declara la fase'], ['fase', 'Fase', f ? `${f.nombre} (${f.sigla})` : '', 'Declara la fase'], ['rcc', 'Centro coordinador', S.rcc || '', 'Indica el centro'], ['para', 'Destinatario', S.para || '', 'Indica el destinatario']]
      .map(([k, rot, v, falta]) => ({ k, rot, v, falta, ok: !!v && R[k] === v }));
  }
  function pintarRevision(blq) {
    const R = revisionSitrep(), n = R.filter(r => !r.ok).length;
    for (const r of R) { const e = blq.querySelector(`[data-r="${r.k}"]`), b = e.querySelector('button'); e.querySelector('b').textContent = r.v || 'Sin indicar'; e.classList.toggle('ok', r.ok); b.textContent = r.ok ? 'Revisado' : r.v ? 'Revisar' : r.falta; b.setAttribute('aria-pressed', String(r.ok)); }
    const t = blq.querySelector('.sar-pend'); t.textContent = n ? `${n} por revisar` : 'Listo para copiar'; t.classList.toggle('ok', !n);
    blq.querySelectorAll('.sar-sit-copiar,.sar-sit-sig').forEach(b => { b.disabled = n > 0; });
  }
  function bloqueSitrep() {
    const D = datosSitrep(); if (!D) return '';
    const c = caso() || {}, S = c.sit || {}, cen = busCtx.env.centros[0], e = v => escH(v == null ? '' : String(v));
    const campo = (k, rot, ph, ancho) => `<label${ancho ? ' class="sar-sit-ancho"' : ''}>${rot}<input class="sar-sit-in" data-k="${k}" value="${e(S[k])}" placeholder="${e(ph || '')}" autocomplete="off"></label>`;
    const sel = (k, ops, v) => `<select class="sar-sit-in" data-k="${k}">${ops.map(([a, t]) => `<option value="${a}"${a === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
    return `<div class="sar-blq sar-sit"><div class="sar-sit-cab"><h3>Borrador de SITREP</h3><b class="sar-pend"></b></div>
      ${revisionSitrep().map(r => `<div class="sar-rev" data-r="${r.k}"><span>${r.rot}<br><b></b></span><button type="button"></button></div>`).join('')}
      <div class="sar-der-form"><label>Formato${sel('forma', [['completa', 'Completo (A a N)'], ['breve', 'Breve (A a F)']], D.forma)}</label><label>Idioma${sel('idioma', [['es', 'Español'], ['en', 'Inglés']], D.idioma)}</label>
      <label>N.º<input class="sar-sit-in" data-k="n" inputmode="numeric" value="${e(S.n)}" placeholder="1" style="width:56px"></label>
      ${campo('de', 'De', 'Centro que emite')}${campo('para', 'Para', 'Destinatarios')}
      ${campo('identidad', 'A · Identidad', 'Nombre, señal de llamada, bandera', 1)}${campo('naturaleza', 'C · Naturaleza del suceso', 'Ej.: sin comunicación, hombre al agua, vía de agua', 1)}
      ${campo('personas', 'D · Personas en peligro', 'Número')}${campo('asistencia', 'E · Auxilio requerido', 'Ej.: búsqueda y rescate')}${campo('rcc', 'F · Centro coordinador', cen ? 'Más cercano: ' + cen.nombre : '')}
      ${D.forma === 'completa' ? campo('descripcion', 'G · Descripción de la nave', 'Tipo, eslora, color, propietario, medios de salvamento', 1) + campo('acciones', 'J · Medidas adoptadas', 'Vacío: la descripción y acciones del caso', 1)
        + campo('instrucciones', 'L · Instrucciones de coordinación', 'OSC designado, unidades, comunicaciones', 1) + campo('planes', 'M · Planes futuros', '', 1) + campo('adicional', 'N · Información adicional', '', 1) : ''}</div>
      <textarea class="sar-sit-txt" readonly rows="${D.forma === 'completa' ? 22 : 12}" aria-label="Texto del SITREP">${e(sarSitrep(D))}</textarea>
      <p><button type="button" class="sar-sit-copiar">Copiar SITREP</button> <button type="button" class="sar-sit-sig">Copiar y pasar al N.º siguiente</button></p>
      <p class="sar-nota">Formato normalizado del Manual IAMSAR (vol. II, apéndice I). La posición (B), la fase (C), las condiciones en el lugar (H) y el área de búsqueda (K, solo con el plan confirmado) se toman de la ficha; lo que escribas en los campos se copia tal cual, también en la versión en inglés; H es el pronóstico del modelo para esta hora, no una observación. El grupo fecha-hora es UTC y se actualiza al copiar. Borrador para revisión del coordinador: no se transmite desde la página.</p></div>`;
  }
  function enlazarSitrep() {
    const blq = res.querySelector('.sar-sit'); if (!blq) return;
    pintarRevision(blq);
    blq.querySelectorAll('.sar-rev button').forEach(b => { b.onclick = () => {
      const r = revisionSitrep().find(x => x.k === b.closest('.sar-rev').dataset.r), c = caso(); if (!c) return;
      if (!r.v) { if (r.k === 'rcc' || r.k === 'para') { const i = blq.querySelector(`.sar-sit-in[data-k="${r.k}"]`); i.scrollIntoView({ block: 'center' }); i.focus({ preventScroll: true }); } else ponerVista('ficha'); return; }
      c.sit = c.sit || {}; c.sit.rev = { ...(c.sit.rev || {}), [r.k]: r.ok ? null : r.v }; if (caso()) guardar(); pintarRevision(blq);
    }; });
    blq.querySelectorAll('.sar-sit-in').forEach(inp => inp.onchange = () => {
      const c = caso(); if (!c || !inp.isConnected) return; c.sit = c.sit || {};
      const k = inp.dataset.k; c.sit[k] = k === 'n' ? (parseInt(inp.value, 10) > 0 ? parseInt(inp.value, 10) : null) : (inp.value.trim() || null);
      if (caso()) guardar();
      if (k === 'forma') actualizarSitrep(); else { const D = datosSitrep(), t = blq.querySelector('.sar-sit-txt'); if (D && t) t.value = sarSitrep(D); pintarRevision(blq); }
      if (k === 'rcc') refrescarResumen();
    });
    const copiar = (b, sig) => { const D = datosSitrep(), t = blq.querySelector('.sar-sit-txt'); if (!D) return; t.value = sarSitrep(D); const rot = b.textContent;
      (navigator.clipboard ? navigator.clipboard.writeText(t.value) : Promise.reject()).then(() => { b.textContent = 'Copiado';
        if (sig) { const c = caso(); if (c) { c.sit = c.sit || {}; c.sit.n = D.numero + 1; if (caso()) guardar(); } }
      }, () => { t.select(); b.textContent = 'Selecciona y copia a mano'; }).finally(() => setTimeout(() => { b.textContent = rot; if (sig) actualizarSitrep(); }, 1800)); };
    blq.querySelector('.sar-sit-copiar').onclick = ev => copiar(ev.currentTarget, false);
    blq.querySelector('.sar-sit-sig').onclick = ev => copiar(ev.currentTarget, true);
  }
  function refrescarResumen() { const v = (caso() || {}).sit?.rcc, f = [...res.querySelectorAll('.sar-resumen .sar-fila')].find(e => e.firstElementChild.textContent === 'Centro coordinador'); if (f) f.lastElementChild.innerHTML = v ? `<b>${escH(v)}</b><small>Indicado por el coordinador</small>` : '<b class="sar-av-txt">Por confirmar</b><small>No se asigna por cercanía: indícalo en la ficha o en el SITREP</small>'; }
  function actualizarSitrep() {
    const blq = res.querySelector('.sar-sit'); if (!blq) return;
    const tmp = document.createElement('div'); tmp.innerHTML = bloqueSitrep(); if (!tmp.firstElementChild) return;
    blq.replaceWith(tmp.firstElementChild); enlazarSitrep();
  }

  // ---- Área de búsqueda por deriva con ensemble (método Leeway; motor en deriva_sar.js)
  const grupoEns = L.layerGroup().addTo(map), lienzoEns = L.canvas({ padding: 0.3 });
  let ens = null;   // { clave, estado: 'calculando' | 'ok' | 'error', sim, k, msg, info }
  let ayudaEns = false;   // panel de ayuda del bloque abierto o cerrado
  const categoriaLeeway = c => (c.leeway && SAR_LEEWAY[c.leeway]) ? c.leeway : (SAR_LEEWAY_POR_OBJETO[c.objeto] || 'PIW-1');
  const claveEns = (lat, lon, d, c) => [lat.toFixed(4), lon.toFixed(4), horaCaso(), d.hora, categoriaLeeway(c), d.X, c.errT ?? 0].join('|');
  const grilla = (a, b, n) => Array.from({ length: n }, (_, i) => +(a + (b - a) * i / (n - 1)).toFixed(3));
  const listaPuntos = (lats, lons) => { const la = [], lo = []; for (const y of lats) for (const x of lons) { la.push(y); lo.push(x); } return `latitude=${la.join(',')}&longitude=${lo.join(',')}`; };
  const pedirJson = (url, ms) => fetch(url, { signal: AbortSignal.timeout(ms || 30000) }).then(r => r.json()).then(j => { if (j && j.error) throw Error(j.reason || 'sin datos'); return j; });
  // Costa detallada (GSHHG, app/costa_chile.json): se descarga una vez, al analizar el primer caso. Fuera de su cobertura, o si
  // no se puede descargar, se usa la costa simplificada incorporada en la página.
  let mascaraBase = null, costaDet = null, pideCosta = null;
  function cargarCosta() {
    return costaDet ? Promise.resolve() : pideCosta || (pideCosta = pedirJson('app/costa_chile.json', 30000).then(j => {
      const f = 1e6 / j.escala, anillos = j.anillos.map(a => decodePolyline6(a).map(([la, lo]) => [la * f, lo * f]));
      costaDet = { caja: j.caja, f: sarMascaraMosaico(anillos, 800) };
    }).catch(() => { /* queda la costa simplificada */ }).then(() => { pideCosta = null; }));
  }
  function mascaraTierra() {
    if (!mascaraBase) {
      const costa = ctx.costa ? ctx.costa() : null; if (!costa || typeof decodePolyline6 !== 'function') return null;
      const anillos = []; for (const c of costa) for (const poly of c.p) for (const r of poly) anillos.push(decodePolyline6(r));
      mascaraBase = sarMascaraMosaico(anillos);
    }
    if (!costaDet) return mascaraBase;
    const { caja: [s, w, n, e], f } = costaDet;
    return (la, lo) => (la > s && la < n && lo > w && lo < e ? f(la, lo) : mascaraBase(la, lo));
  }
  // Descarga los campos de viento (ECMWF y su ensemble) y de corriente en una grilla que cubre toda la deriva esperada.
  async function camposDeriva(lat, lon, d, t0, t1, cat) {
    let s = lat, n = lat, w = lon, e = lon; for (const [la, lo] of d.tray) { s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, lo); e = Math.max(e, lo); }
    // El objeto de la nube puede derivar más que el del dátum (una balsa frente a una persona): el recuadro llega hasta donde lo lleva su propio abatimiento.
    const cos = Math.cos(lat * Math.PI / 180), dif = SAR_LEEWAY[cat].c[0] / 100 - (d.k || 0), q = [d.libre[0] + dif * d.aire[1] / 60, d.libre[1] + dif * d.aire[0] / 60 / cos];
    s = Math.min(s, q[0]); n = Math.max(n, q[0]); w = Math.min(w, q[1]); e = Math.max(e, q[1]);
    const margen = Math.max(20, 0.6 * Math.max(d.dist, sarMillas([lat, lon], q)), 3 * d.E) / 60;
    s -= margen; n += margen; w -= margen / cos; e += margen / cos;
    const caja = [s, w, n, e].map(v => +v.toFixed(3)), ahora = Date.now() / 1000;
    const atras = Math.min(7, Math.max(1, Math.ceil((ahora - t0) / 86400) + 1)), adelante = Math.min(7, Math.max(2, Math.ceil((t1 - ahora) / 86400) + 2));
    const gv = [grilla(caja[0], caja[2], 4), grilla(caja[1], caja[3], 4)], gc = [grilla(caja[0], caja[2], 5), grilla(caja[1], caja[3], 5)], ge = [grilla(caja[0], caja[2], 3), grilla(caja[1], caja[3], 3)];
    const com = `&timeformat=unixtime&timezone=GMT&forecast_days=${adelante}`;
    const [rv, rc, re] = await Promise.all([
      pedirJson(`https://api.open-meteo.com/v1/forecast?${listaPuntos(...gv)}&hourly=wind_speed_10m,wind_direction_10m&models=ecmwf_ifs&wind_speed_unit=ms&past_days=${atras}${com}`),
      pedirJson(`https://marine-api.open-meteo.com/v1/marine?${listaPuntos(...gc)}&hourly=ocean_current_velocity,ocean_current_direction&past_days=${atras}${com}`).catch(() => null),
      pedirJson(`https://ensemble-api.open-meteo.com/v1/ensemble?${listaPuntos(...ge)}&hourly=wind_speed_10m,wind_direction_10m&models=ecmwf_ifs025&wind_speed_unit=ms&past_days=${Math.min(3, atras)}${com}`, 45000).catch(() => null)
    ]);
    const viento = sarCampoOpenMeteo(rv, gv[0], gv[1], 'viento'); if (!viento) throw Error('sin viento');
    let corriente = rc ? sarCampoOpenMeteo(rc, gc[0], gc[1], 'corriente') : null; const sinCorriente = !corriente;
    if (!corriente) corriente = { lats: [caja[0], caja[2]], lons: [caja[1], caja[3]], ts: [t0, t1], u: new Float32Array(8), v: new Float32Array(8), nm: 1 };
    const miembros = re ? sarEnsembleOpenMeteo(re, ge[0], ge[1]) : null;
    return { caja, viento, corriente, miembros, sinCorriente, puntosCorrienteSinDato: corriente.puntosSinDato || 0, puntosCorriente: gc[0].length * gc[1].length };
  }
  async function calcularEnsemble(lat, lon, d) {
    const c = caso() || {}, clave = claveEns(lat, lon, d, c);
    const t0 = sarMsChile(horaCaso()) / 1000, t1 = sarMsChile(d.hora) / 1000;
    ens = { clave, estado: 'calculando' }; grupoEns.clearLayers(); pintar();
    try {
      if (!(t1 > t0)) throw Error('La hora del dátum debe ser posterior a la del incidente.');
      const [F] = await Promise.all([camposDeriva(lat, lon, d, t0, t1, categoriaLeeway(c)), cargarCosta()]);
      if (!ens || ens.clave !== clave) return;
      // X es el error probable (50 %) de la posición inicial: sigma = X / 1,1774 en una distribución normal circular.
      const sim = sarDerivaSimular({ lat, lon, t0, t1, objeto: categoriaLeeway(c), sigmaPos: d.X * 1852 / 1.1774, errT: (c.errT || 0) * 3600,
        viento: F.viento, corriente: F.corriente, miembros: F.miembros, esTierra: (F.tierra = mascaraTierra()), semilla: 20261112 });
      ens = { clave, estado: 'ok', sim, k: sim.nOut - 1, info: F, detallada: !!costaDet, enTierra: !!(F.tierra && F.tierra(lat, lon)), datum: d.datum, objetoIamsar: d.objeto, calculado: new Date() };
    } catch (e) { if (ens && ens.clave === clave) ens = { clave, estado: 'error', msg: e && e.message && /hora del dátum/.test(e.message) ? e.message : 'No se pudieron obtener los campos de viento y corriente. Revisa la conexión e intenta de nuevo.' }; }
    pintar();
  }
  // Peso de cada partícula tras las búsquedas registradas sin resultado (null si no hay ninguna).
  let pesosCache = null;
  function pesosEns() {
    const L = (caso() || {}).busquedas || []; if (!L.length || !ens || !ens.sim) return null;
    const k = JSON.stringify(L.map(q => [q.t, q.area, q.o, q.pod]));
    if (!pesosCache || pesosCache.sim !== ens.sim || pesosCache.k !== k) pesosCache = { sim: ens.sim, k, w: sarPesosBusquedas(ens.sim, L) };
    return pesosCache.w;
  }
  const horaChile = t => new Date(t * 1000).toLocaleString('es-CL', { timeZone: 'America/Santiago', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  function bloqueEnsemble(lat, lon, d) {
    const c = caso() || {}, cat = categoriaLeeway(c), num = v => v == null ? '' : String(v).replace('.', ',');
    const opts = Object.entries(SAR_LEEWAY).map(([k, o]) => `<option value="${k}"${k === cat ? ' selected' : ''}>${escH(o.nombre)}</option>`).join('');
    const errT = c.errT || 0, t0 = horaCaso() ? sarMsChile(horaCaso()) / 1000 : null;
    const fmtH = v => nf(v, v % 1 ? 1 : 0) + (v === 1 ? ' hora' : ' horas');
    const ventana = t0 == null ? 'Indica primero la hora del incidente en "Editar ficha".'
      : errT > 0 ? `Las partículas parten en cualquier momento entre <b>${horaChile(t0 - errT * 3600)}</b> y <b>${horaChile(t0 + errT * 3600)}</b> h (hora del incidente ± ${fmtH(errT)}).`
      : `Todas las partículas parten a la hora del incidente: <b>${horaChile(t0)}</b> h (hora exacta, margen 0).`;
    let html = `<div class="sar-blq sar-ens"><div class="sar-ens-cab"><h3>Área de búsqueda probable · deriva por ensemble</h3>
      <button type="button" class="sar-ens-ayuda-btn" aria-expanded="${ayudaEns}" aria-controls="sarEnsAyuda">${ayudaEns ? '✕ Cerrar ayuda' : '? Para qué sirve y cómo llenarlo'}</button></div>
      ${ayudaEns ? ayudaEnsemble() : ''}
      <p class="sar-ayuda">Calcula una zona de búsqueda a partir de 2.000 derivas posibles. La posición, la hora del incidente, la hora del dátum y el error X se toman de los bloques de arriba; aquí solo faltan dos datos.</p>
      <div class="sar-der-form"><label>1. ¿Qué se busca? (categoría del objeto)<select class="sar-der-in sar-ens-cat" data-k="leeway">${opts}</select></label>
      <label>2. Margen de duda de la hora del incidente (± horas)<input class="sar-der-in" data-k="errT" inputmode="decimal" placeholder="0" value="${num(c.errT ?? 0)}"></label></div>
      <p class="sar-ayuda sar-ens-ventana">Es una <b>cantidad de horas</b>, no una hora del día. Escribe 0 si la hora es exacta; 2 si el incidente pudo ocurrir hasta 2 horas antes o después de la hora indicada; 0,5 para media hora. ${ventana}</p>`;
    if (!d || !d.ok) {
      const faltaFactor = d && d.objeto === 'otro' && d.k == null;
      return html + `<p class="sar-nota">${d && d.motivo ? d.motivo : 'Completa los datos de la deriva para calcular el área de búsqueda.'}`
        + (faltaFactor ? ' El objeto elegido es “Otro”, que no trae abatimiento propio: escríbelo en el bloque <b>Deriva y dátum</b>, más arriba. '
            + '<button type="button" class="sar-ens-ir-factor">Ir al campo</button>' : '')
        + '</p></div>';
    }
    if (errT > 24) html += `<p class="sar-error">Un margen de ${fmtH(errT)} es muy amplio: significa que no se sabe en qué día ocurrió el incidente. Lo habitual es entre 0 y 6 horas.</p>`;
    const tDat = sarMsChile(d.hora) / 1000;
    if (t0 != null && !(tDat > t0)) return html + `<p class="sar-error">No hay tiempo de deriva: la hora del incidente (${horaChile(t0)} h) no es anterior a la hora del dátum (${horaChile(tDat)} h).</p>
      <p class="sar-nota">Solución: en "Editar ficha" escribe la hora en que realmente ocurrió el incidente (por ejemplo, hace algunas horas), o en "Deriva y dátum" → "Dátum para" elige +3 h, +6 h o más para ver hacia dónde derivará el objeto.</p></div>`;
    const vigente = ens && ens.clave === claveEns(lat, lon, d, c);
    if (vigente && ens.estado === 'calculando') return html + '<p class="sar-cargando">Descargando viento, ensemble y corriente, y simulando 2.000 partículas…</p></div>';
    html += `<p><button type="button" class="sar-ens-calc">3. ${vigente && ens.estado === 'ok' ? 'Recalcular' : 'Calcular área de búsqueda'}</button>
      <span class="sar-nota"> Simula la deriva desde el incidente hasta la hora del dátum (<b>${d.hora.slice(8, 10)}/${d.hora.slice(5, 7)} ${sarFmtHora(d.hora)} h</b>), con error de posición inicial X = ${nf(d.X, 1)} mn. Ambos se cambian en "Deriva y dátum".</span></p>`;
    if (vigente && ens.estado === 'error') html += `<p class="sar-error">${escH(ens.msg)}</p>`;
    if (ens && !vigente && ens.estado === 'ok') html += '<p class="sar-nota">Los datos del caso cambiaron: vuelve a calcular para actualizar el área.</p>';
    if (vigente && ens.estado === 'ok') html += `<div class="sar-ens-res">${textoEnsemble()}</div>` + supuestosEnsemble();
    return html + '</div>';
  }
  function textoEnsemble() {
    const { sim, k, info } = ens, pesos = pesosEns(), r = sarDerivaResumen(sim, k, info.tierra, pesos), hechas = (caso() || {}).busquedas || [];
    ens.resumen = r;
    const deslizador = `<label class="sar-ens-t"><span>Hora mostrada: <b>${horaChile(sim.tiempos[k])}</b> (+${nf((sim.tiempos[k] - sim.tiempos[0]) / 3600, 0)} h desde el incidente)</span>
        <input type="range" class="sar-ens-hora" min="0" max="${sim.nOut - 1}" step="1" value="${k}"></label>`;
    if (!r) return deslizador + '<p class="sar-nota">A esta hora ninguna partícula ha iniciado la deriva.</p>';
    const pos = p => `${sarDM(p[0], 'N', 'S')} · ${sarDM(p[1], 'E', 'W')}`, R = r.rect, pc = v => (100 * v / r.total < 1 ? 'Menos de 1' : nf(100 * v / r.total, 0)) + ' %';
    const sep = k === sim.nOut - 1 && ens.datum && r.masProbable ? sarMillas(ens.datum, r.masProbable) : null;
    const catIamsar = SAR_LEEWAY_POR_OBJETO[ens.objetoIamsar], distinto = catIamsar && ens.objetoIamsar !== 'otro' && catIamsar !== sim.objeto
      ? `<p class="sar-error">El dátum y esta nube usan objetos distintos: el dátum, "${escH(SAR_OBJETOS[ens.objetoIamsar].nombre)}"; la nube, "${escH(sim.nombreObjeto)}". Por eso pueden quedar lejos entre sí. Elige el mismo objeto en ambos bloques.</p>` : '';
    const kI = SAR_OBJETOS[ens.objetoIamsar]?.k, kL = SAR_LEEWAY[sim.objeto].c[0], abat = !distinto && kI != null && Math.abs(kI * 100 - kL) >= 0.5
      ? `<p class="sar-nota"><b>Por qué el dátum y esta zona no coinciden:</b> el dátum supone un abatimiento de ${kI ? nf(kI * 100, 1) + ' % del viento' : 'cero'} (IAMSAR vol. III); la nube, cerca de ${nf(kL, 1)} % más un desvío lateral y su dispersión (método Leeway). Son dos métodos distintos: compáralos antes de decidir.</p>` : '';
    const litoral = r.litoral ? `<p class="sar-error"><b>Litoral: ${pc(r.varadas)} de las partículas llegó a la costa</b> (puntos rojos en el mapa). Considerar búsqueda en tierra: punto con más varadas ${pos(r.litoral.punto)}; tramo entre ${pos(r.litoral.norte)} y ${pos(r.litoral.sur)}.</p>` : '';
    // Búsquedas registradas sin resultado: lista, probabilidad que queda y probabilidad acumulada de éxito.
    const fh = t => { const d = new Date(t * 1000); return d.toLocaleString('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }); };
    const lista = hechas.length ? `<div class="sar-ens-hechas"><p><b>${hechas.length} búsqueda${hechas.length > 1 ? 's' : ''} sin resultado</b> ya descontada${hechas.length > 1 ? 's' : ''}: queda por buscar el <b>${nf(100 * r.restante, 0)} %</b> de la probabilidad inicial (éxito acumulado esperado de lo ya buscado: ${nf(100 * (1 - r.restante), 0)} %).</p>
        ${hechas.map((q, i) => `<p class="sar-ens-hecha">${i + 1}. ${fh(q.t)} · ${escH(q.rot || '')} · POD ${nf(100 * q.pod, 0)} %${q.poc != null ? ` · contenía el ${nf(100 * q.poc, 0)} %` : ''} <button type="button" class="sar-ens-quitar" data-i="${i}" title="Quitar esta búsqueda del cálculo">Quitar</button></p>`).join('')}
        <p class="sar-nota">Las zonas, la posición más probable y el rectángulo de abajo ya consideran estas búsquedas. Si el objeto aparece o una búsqueda se registró por error, quítala.</p></div>` : '';
    const enMar = !R ? '<p><b>A esta hora no quedan partículas a flote</b>: no hay zona de búsqueda en el mar. Mueve la hora hacia atrás para ver la deriva antes de varar.</p>' : `<p><span class="sar-ens-sw" style="background:#e53935"></span> Zona con 50 % de probabilidad${hechas.length ? ' que queda' : ''}: <b>${nf(r.area50, 0)} mn²</b> ·
         <span class="sar-ens-sw" style="background:#ff9800"></span> zona con 90 %: <b>${nf(r.area90, 0)} mn²</b>${r.varadas ? `. Las zonas y el rectángulo consideran solo lo que sigue a flote (${nf(100 * (1 - r.probLitoral), 0)} % de la probabilidad)` : ''}</p>
      <p>Posición más probable: <b>${pos(r.masProbable)}</b>${sep != null ? ` (a ${nf(sep, 1)} mn del dátum IAMSAR, calculado para "${escH(SAR_OBJETOS[ens.objetoIamsar]?.nombre || 'objeto indicado')}")` : ''}<br>
         Deriva desde la última posición conocida: mediana ${nf(r.distMediana, 1)} mn · 90 % de las partículas a menos de ${nf(r.dist90, 1)} mn</p>
      <p><b>Rectángulo de búsqueda</b> (cubre la zona del 90 %): <b>${nf(R.largo, 1)} × ${nf(R.ancho, 1)} mn</b> · ${nf(R.area, 0)} mn² · eje mayor ${String(Math.round(R.rumbo)).padStart(3, '0')}°/${String(Math.round(R.rumbo + 180) % 360).padStart(3, '0')}°<br>
         Centro: ${pos(R.centro)}<br>Vértices: ${R.esquinas.map(pos).join(' ; ')}</p>`;
    const posTierra = ens.enTierra ? '<p class="sar-error">La última posición conocida cae sobre tierra según la línea de costa usada: revisa las coordenadas o ingresa un punto en el agua.</p>' : '';
    return `${deslizador}${posTierra}${distinto}${lista}${enMar}${litoral}${abat}
      ${r.sinIniciar ? `<p class="sar-nota">${pc(r.sinIniciar)} de las partículas aún no inicia la deriva a esta hora (incertidumbre de la hora).</p>` : ''}
      <p class="sar-nota">Viento ECMWF 9 km${sim.miembros ? ` con las desviaciones de ${sim.miembros} miembros del ensemble ECMWF${sim.fraccionSinEnsemble > 0.02 ? ` (${nf(100 * (1 - sim.fraccionSinEnsemble), 0)} % del tiempo; el resto con error de viento de 1,5 m/s)` : ''}` : ' <b>sin ensemble disponible</b>: se aplicó un error de viento de 1,5 m/s por componente'}.
        ${info.sinCorriente ? '<b>Sin dato de corriente</b>: solo abatimiento.' : `Corriente Météo-France${info.puntosCorrienteSinDato ? ` (${info.puntosCorrienteSinDato} de ${info.puntosCorriente} puntos de la grilla sin dato, completados con el vecino)` : ''}.`}
        ${sim.fraccionFuera > 0.01 ? ` ${nf(100 * sim.fraccionFuera, 0)} % de los pasos quedó fuera de la grilla descargada (se usó el valor del borde).` : ''} Costa: ${ens.detallada ? 'GSHHG, resolución completa' : '<b>simplificada</b> (no se pudo descargar la detallada): la orilla puede diferir varias millas'}. Calculado a las ${ens.calculado.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false })} h.</p>
      <p><button type="button" class="sar-ens-copiar">Copiar área de búsqueda</button> <button type="button" class="sar-ens-ver">Ver en el mapa</button></p>`;
  }
  // Panel de ayuda del bloque (se abre con el botón «Para qué sirve y cómo llenarlo»; queda abierto entre redibujos).
  function ayudaEnsemble() {
    return `<div class="sar-ens-ayuda" id="sarEnsAyuda">
      <p><b>Para qué sirve.</b> El dátum IAMSAR de arriba entrega una sola trayectoria y un círculo de error. Este cálculo lanza 2.000 objetos virtuales (partículas); cada uno parte con una posición, una hora, un viento y una corriente un poco distintos, dentro de lo que no se sabe con certeza. Donde se juntan más partículas es donde es más probable encontrar el objeto. El resultado es una zona con 50 % y otra con 90 % de probabilidad, la posición más probable y un rectángulo de búsqueda orientado según la deriva.</p>
      <p><b>Qué se toma de arriba (no se ingresa aquí):</b></p>
      <ul><li><b>Posición</b> del caso: última posición conocida.</li>
        <li><b>Hora del incidente</b>: fecha y hora local de Chile en que se perdió el contacto o cayó la persona al agua.</li>
        <li><b>Dátum para</b> (en "Deriva y dátum"): hasta qué momento se calcula la deriva. "Ahora" da dónde estaría el objeto en este momento; +3 h a +72 h sirven para planificar la llegada de los medios.</li>
        <li><b>Error X</b> (en "Deriva y dátum"): incertidumbre de la posición inicial, en millas náuticas. Ej.: 0,1 mn con GPS; 5 a 10 mn con una posición estimada.</li></ul>
      <p><b>Qué se ingresa aquí:</b></p>
      <ol><li><b>¿Qué se busca?</b> Elige lo que mejor describa el objeto en el agua. Cada tipo deriva distinto con el viento: una persona en el agua apenas se mueve con él (menos de 1 % de su velocidad), una balsa sin lastre puede derivar cerca de 4 % y una lancha sin toldo más de 6 %. Si no sabes el estado del objeto (por ejemplo, si la balsa pudo volcarse), calcula con más de una categoría y compara.</li>
        <li><b>Margen de duda de la hora (± horas).</b> Es un número de horas, no una hora del reloj. Indica cuánto puede estar equivocada la hora del incidente que escribiste arriba.
          <br>Ejemplo: hora del incidente 08:00 y margen 2 → el incidente pudo ocurrir entre las 06:00 y las 10:00; cada partícula parte en un momento al azar dentro de ese intervalo.
          <br>Usa 0 si la hora es exacta (llamada de socorro, alarma de una baliza); 1 a 3 si se sabe aproximadamente; 6 o más si solo se sabe que estaba en el mar "durante la mañana". Acepta decimales: 0,5 = 30 minutos.</li>
        <li><b>Calcular área de búsqueda.</b> Demora unos segundos y se hace en este navegador; la posición del caso no se publica.</li></ol>
      <p><b>Cómo leer el resultado.</b> Rojo: zona con 50 % de probabilidad. Naranjo: 90 %. Puntos grises: partículas a la deriva; puntos rojo oscuro: partículas que llegaron a la costa; se informan aparte como búsqueda en el litoral y no cuentan en las zonas del mar. Línea azul segmentada: rectángulo de búsqueda que cubre la zona del 90 %. Con el deslizador se ve la nube hora a hora. "Copiar área de búsqueda" deja la posición más probable y los vértices listos para pegar en un mensaje.</p>
      <p class="sar-nota">Herramienta de apoyo en validación: no reemplaza la planificación de búsqueda del MRCC.</p></div>`;
  }
  function supuestosEnsemble() {
    return `<details class="sar-sup-info"><summary>Método y supuestos</summary>
      <p>Cada partícula es una deriva posible. Parte de la última posición conocida con un error normal (X es el radio que contiene el 50 %), y en cada paso de 15 minutos se mueve con la corriente y con el abatimiento que corresponde al viento <b>en el lugar y la hora donde se encuentra</b>, no en la posición inicial.</p>
      <p><b>Abatimiento:</b> método Leeway, con componente a favor del viento y componente transversal (a la derecha o a la izquierda, con cambio de banda de 4 % por hora) y el error propio de cada categoría de objeto. Formulación y coeficientes iguales a los del modelo Leeway de OpenDrift; esta implementación se contrastó con OpenDrift 1.14 con viento y corriente idénticos, con diferencias menores que 1,5 % en la deriva media.</p>
      <p><b>Búsquedas sin resultado:</b> al registrar una búsqueda, cada partícula que estaba dentro de lo barrido a esa hora conserva solo la fracción (1 − POD) de su peso, y ese peso la acompaña en las horas siguientes. Las zonas se recalculan con la probabilidad que queda (actualización bayesiana, el principio de los sistemas de planificación de búsqueda).</p>
      <p><b>Incertidumbre:</b> posición inicial (X), hora del incidente, coeficientes del objeto, viento (desviaciones de los miembros del ensemble ECMWF sobre el pronóstico de 9 km), corriente (error persistente de 0,10 m/s por componente, cerca de 0,3 kt, más difusión de 10 m²/s). No hay ensemble de corrientes.</p>
      <p><b>Límites:</b> la corriente del modelo global no resuelve la marea local, canales ni bahías cerradas; la costa (GSHHG, simplificada a unos 65 m, en celdas de 140 m) no incluye roqueríos ni bajos, y la partícula queda varada al primer contacto; el resultado depende de la categoría elegida. Con derivas de varios días la incertidumbre real puede ser mayor que la mostrada.</p>
      <p class="sar-nota">Referencias: Allen y Plourde (1999), Review of Leeway, USCG R&D Center, informe CG-D-08-99; Allen (2005), Leeway Divergence, informe CG-D-05-05; Breivik y Allen (2008), J. Mar. Syst. 69, 99-113; Dagestad et al. (2018), OpenDrift v1.0, Geosci. Model Dev. 11, 1405-1420. Herramienta de apoyo: no reemplaza la planificación de búsqueda del MRCC.</p></details>`;
  }
  function dibujarEnsemble() {
    grupoEns.clearLayers(); if (!ens || ens.estado !== 'ok' || !ens.resumen) return;
    const { sim, k } = ens, r = ens.resumen, b = k * sim.n, o = { renderer: lienzoEns, interactive: false }, pesos = pesosEns();
    // Una sola figura por nivel, con las celdas apenas traslapadas: así no quedan líneas entre ellas.
    for (const [niv, color, op] of [[50, '#e53935', .42], [90, '#ff9800', .26]]) {
      const fig = r.celdas.filter(c => c.nivel === niv).map(({ sw, ne }) => { const a = (ne[0] - sw[0]) * .04, o2 = (ne[1] - sw[1]) * .04; return [[[sw[0] - a, sw[1] - o2], [sw[0] - a, ne[1] + o2], [ne[0] + a, ne[1] + o2], [ne[0] + a, sw[1] - o2]]]; });
      if (fig.length) L.polygon(fig, { ...o, stroke: false, fillColor: color, fillOpacity: op, fillRule: 'nonzero', smoothFactor: 0 }).addTo(grupoEns);
    }
    for (let i = 0; i < sim.n; i += 2) { const e = sim.estado[b + i]; if (!e) continue; const wi = pesos ? pesos[i] : 1; L.circleMarker([sim.lat[b + i], sim.lon[b + i]], { ...o, radius: e === 2 ? 2.4 : 1.3, stroke: false, fillColor: e === 2 ? '#b71c1c' : '#1b2a3a', fillOpacity: (e === 2 ? .95 : .55) * (0.2 + 0.8 * wi) }).addTo(grupoEns); }
    // Trayectorias ya recorridas sin resultado, en gris.
    for (const q of (caso() || {}).busquedas || []) if (q.pts && q.pts.length > 1) L.polyline(q.pts, { color: '#9aa6b2', weight: 2, opacity: .8, dashArray: '2 5' }).bindTooltip(`Búsqueda sin resultado · ${escH(q.rot || '')}`, { sticky: true }).addTo(grupoEns);
    if (!r.rect) return;
    L.polygon(r.rect.esquinas, { color: '#0d47a1', weight: 2.5, dashArray: '8 5', fill: false })
      .bindTooltip(`Rectángulo de búsqueda ${nf(r.rect.largo, 1)} × ${nf(r.rect.ancho, 1)} mn (${nf(r.rect.area, 0)} mn²)`, { sticky: true }).addTo(grupoEns);
    L.circleMarker(r.masProbable, { radius: 6, color: '#fff', weight: 2, fillColor: '#e53935', fillOpacity: 1 }).bindTooltip(`Posición más probable · ${horaChile(r.t)}`).addTo(grupoEns);
  }
  function enlazarEnsemble(lat, lon, d) {
    const c = caso() || {}, vigente = ens && d && d.ok && ens.clave === claveEns(lat, lon, d, c);
    const bf = res.querySelector('.sar-ens-ir-factor');
    if (bf) bf.onclick = () => { const i = document.getElementById('sarFactor'); if (!i) return;
      i.scrollIntoView({ block: 'center', behavior: 'smooth' }); i.focus({ preventScroll: true }); };
    const bc = res.querySelector('.sar-ens-calc'); if (bc) bc.onclick = () => calcularEnsemble(lat, lon, d);
    const ba = res.querySelector('.sar-ens-ayuda-btn'); if (ba) ba.onclick = () => { ayudaEns = !ayudaEns; pintar(); const b = res.querySelector('.sar-ens-ayuda-btn'); if (b) b.focus(); };
    if (!vigente || ens.estado !== 'ok') { if (!vigente || ens.estado === 'error') grupoEns.clearLayers(); return; }
    dibujarEnsemble();
    const caja = res.querySelector('.sar-ens-res');
    const enlazar = () => {
      const sl = caja.querySelector('.sar-ens-hora');
      // Al mover la hora se conserva el deslizador (para no cortar el arrastre) y se reemplaza el resto.
      if (sl && !sl.oninput) sl.oninput = () => {
        ens.k = +sl.value; const tmp = document.createElement('div'); tmp.innerHTML = textoEnsemble();
        const et = caja.querySelector('.sar-ens-t'); et.querySelector('span').innerHTML = tmp.querySelector('.sar-ens-t span').innerHTML;
        while (et.nextSibling) et.nextSibling.remove();
        tmp.querySelector('.sar-ens-t').remove(); while (tmp.firstChild) caja.appendChild(tmp.firstChild);
        dibujarEnsemble(); enlazar(); actualizarBusqueda();
      };
      caja.querySelectorAll('.sar-ens-quitar').forEach(bq => bq.onclick = () => { const c = caso(); if (!c || !c.busquedas) return; c.busquedas.splice(+bq.dataset.i, 1); if (caso()) guardar(); pintar(); });
      const ver = caja.querySelector('.sar-ens-ver');
      if (ver) ver.onclick = () => { map.fitBounds(L.latLngBounds(ens.resumen.rect ? ens.resumen.rect.esquinas : [ens.resumen.litoral.norte, ens.resumen.litoral.sur]).extend([lat, lon]), { paddingTopLeft: [50, 70], paddingBottomRight: [anchoFicha() + 40, altoFicha() + 40], maxZoom: 12 }); };
      const cp = caja.querySelector('.sar-ens-copiar');
      if (cp) cp.onclick = () => {
        const r = ens.resumen, R = r.rect, pos = p => `${sarDM(p[0], 'N', 'S')} ${sarDM(p[1], 'E', 'W')}`, cs = caso();
        const txt = [`${cs ? cs.nombre : 'Caso SAR'} · área de búsqueda por deriva (MeteoIA, herramienta de apoyo)`, `Objeto: ${ens.sim.nombreObjeto}`, `Última posición conocida: ${pos([lat, lon])} · ${horaCaso().replace('T', ' ')} h`,
          `Válida para: ${horaChile(r.t)}`, ...(!R ? ['Sin partículas a flote a esta hora'] : [`Posición más probable: ${pos(r.masProbable)}`, `Rectángulo ${nf(R.largo, 1)} x ${nf(R.ancho, 1)} mn (${nf(R.area, 0)} mn2), eje ${String(Math.round(R.rumbo)).padStart(3, '0')}°`,
          `Centro: ${pos(R.centro)}`, ...R.esquinas.map((p, i) => `Vértice ${i + 1}: ${pos(p)}`), `Zona 50 %: ${nf(r.area50, 0)} mn2 · zona 90 %: ${nf(r.area90, 0)} mn2`]), ...(r.litoral ? [`Litoral: ${nf(100 * r.varadas / r.total, 0)} % de partículas varadas, punto principal ${pos(r.litoral.punto)}`] : [])].join('\n');
        (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => { cp.textContent = 'Copiado'; }, () => { cp.textContent = 'No se pudo copiar'; });
        setTimeout(() => { cp.textContent = 'Copiar área de búsqueda'; }, 2500);
      };
    };
    enlazar();
  }

  // Tiempo de supervivencia de referencia (IAMSAR vol. II, fig. N-14) según la temperatura del agua y el tiempo transcurrido.
  function bloqueSupervivencia(tAgua, transcurrido) {
    const lim = sarLimiteSupervivencia(tAgua);
    const pie = `<details class="sar-sup-info"><summary>Cómo interpretarlo</summary>
      <p>Es el <b>límite superior realista</b> para una persona en el agua con <b>ropa normal</b>, desde que entra al agua. <b>No es un tiempo de búsqueda recomendado</b>: el gráfico es una ayuda, no un instrumento, para la decisión. Con agua fría, muchas personas sobreviven bastante menos que este máximo.</p>
      <p><b>Lo alargan:</b> chaleco salvavidas, salir del agua total o parcialmente, agua tranquila, ropa gruesa, buen estado de salud, comportamiento protector (agruparse, posición fetal). Los trajes de inmersión o de neopreno pueden multiplicarlo de 2 a 10 veces; los trajes de supervivencia SOLAS deben mantener a la persona viva 24 h en aguas muy frías.</p>
      <p><b>Lo acortan:</b> agua agitada, inmersión total, lesiones, nadar, alcohol o medicamentos, niños y personas mayores, ropa ligera, mareo, y el golpe de frío de los primeros minutos. Cerca de la costa, las rompientes y corrientes pueden acortarlo, pero hay que considerar que la persona haya llegado a tierra.</p>
      <p class="sar-nota">Fuente: Manual IAMSAR, ed. 2022, vol. III, sección 12 (gráfico del límite superior realista del tiempo de supervivencia, basado en la opinión de expertos médicos y los últimos datos científicos); misma curva que el vol. II, ed. 2016, figura N-14 y párrafo 3.8.6. Valores leídos del gráfico (±1 h). Solicitar asesoramiento médico experto cuando sea posible.</p></details>`;
    const exp = transcurrido != null && transcurrido >= 0 ? horasTxt(transcurrido) + ' desde el incidente' : 'Falta la hora del incidente';
    if (!lim) return `<b>${exp}</b><small>Sin dato de temperatura del agua.</small>${pie}`;
    if (lim.sobre20) return `<b>${exp}, agua a ${nf(tAgua, 1)} °C</b><small>Sobre 20 °C el manual IAMSAR no fija un límite: depende aún más de cada caso.</small>${pie}`;
    return `<b>${exp}, agua a ${nf(tAgua, 1)} °C</b><small>Referencia IAMSAR con ropa normal: límite superior cercano a ${nf(lim.horas, lim.horas < 10 ? 1 : 0)} h${lim.bajo2 ? ' (bajo 2 °C, fuera del gráfico: probablemente menos)' : ''}. No define por sí sola la continuidad de la búsqueda.</small>${pie}`;
  }

  aplicarVista(); limpiarPagina();
  return { abrir, ponerVista, montarEncabezado, datosActualizados, cerrar, capa: capaCaso, hayCaso: () => casos.length > 0, seleccionar: id => seleccionar(id, true) };
}
