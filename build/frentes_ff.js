// ============================ Frentes IA FrontFinder (página Desarrollo, prueba) ============================
// Lee data/frentes_ff.json (scripts/frentes_ff.py): frentes que detecta la red FrontFinder v2.0.1 (NOAA/AI2ES)
// sobre ECMWF IFS 0,25°. Se dibujan con la simbología de las cartas: triángulos (frío), semicírculos (cálido),
// ambos alternados (ocluido) y a lados opuestos (estacionario). El modelo no entrega el sentido de desplazamiento:
// frentes_ff.py lo estima con la temperatura media 1000–500 hPa (ocluido: viento de 850 hPa) y deja cada línea orientada con los símbolos a su izquierda
// (campo "s": 1). Las líneas sin "s" (archivos antiguos) se dibujan sin símbolos. Prueba sin validar en el hemisferio sur.
// ---- Dibujo compartido (capa de Desarrollo y carta polar) ----
const FF_AZUL = '#1f5fd6', FF_ROJO = '#d62828', FF_MORADO = '#8e24aa', FF_NARANJA = '#e08a00';
const FF_TIPOS = {
  CF: { nombre: 'Frente frío', color: FF_AZUL },
  WF: { nombre: 'Frente cálido', color: FF_ROJO },
  SF: { nombre: 'Frente estacionario', color: FF_ROJO, color2: FF_AZUL },
  OF: { nombre: 'Frente ocluido', color: FF_MORADO },
  TROF: { nombre: 'Vaguada', color: FF_NARANJA, guion: '8 6' }
};
const FF_SIM = { CF: ['T'], WF: ['S'], OF: ['T', 'S'], SF: ['T', 's'] };   // T triángulo, S semicírculo a la izquierda, s a la derecha
const FF_ESP = 60, FF_ANCHO = 18, FF_ALTO = 12;                             // píxeles: separación, base y altura del símbolo

// Líneas de frente. o.P convierte [lat, lon] en coordenadas del mapa; o.pop(ln) devuelve el texto del popup (opcional)
function lineasFrentesFF(L, lineas, capa, o) {
  const P = o.P || (c => c), op = o.pane ? { pane: o.pane } : {};
  for (const ln of lineas) {
    const t = FF_TIPOS[ln.t]; if (!t) continue;
    const c = ln.c.map(P);
    L.polyline(c, { ...op, color: '#ffffff', weight: 6, opacity: 0.75, interactive: false }).addTo(capa);
    const l = L.polyline(c, { ...op, color: t.color, weight: 3.2, opacity: 0.95, dashArray: t.guion || null }).addTo(capa);
    if (o.pop) l.bindPopup(o.pop(ln, t));
    if (t.color2) L.polyline(c, { ...op, color: t.color2, weight: 3.2, opacity: 0.95, dashArray: '10 10', interactive: false }).addTo(capa);
  }
}
// Triángulos y semicírculos, calculados en píxeles del mapa (tamaño fijo en pantalla: volver a llamar tras cada zoom).
// Cada línea con "s": 1 viene orientada con los símbolos a su izquierda (norte arriba en la proyección del mapa).
function simbolosFrentesFF(L, map, lineas, capa, o) {
  const P = o.P || (c => c), op = o.pane ? { pane: o.pane } : {};
  for (const ln of lineas) {
    const sec = FF_SIM[ln.t]; if (!sec || !ln.s || ln.c.length < 2) continue;
    const pts = ln.c.map(c => map.latLngToLayerPoint(P(c)));
    const acum = [0];
    for (let i = 1; i < pts.length; i++) acum.push(acum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    const total = acum[acum.length - 1]; if (total < FF_ANCHO * 2) continue;
    const en = d => {                       // punto y dirección unitaria a la distancia d sobre la línea
      let i = 1; while (i < acum.length - 1 && acum[i] < d) i++;
      const a = pts[i - 1], b = pts[i], seg = (acum[i] - acum[i - 1]) || 1, f = (d - acum[i - 1]) / seg;
      return { p: L.point(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f), t: L.point((b.x - a.x) / seg, (b.y - a.y) / seg) };
    };
    const n = Math.max(1, Math.floor(total / FF_ESP));
    const ini = (total - (n - 1) * FF_ESP) / 2;
    for (let k = 0; k < n; k++) {
      const d = ini + k * FF_ESP, tipo = sec[k % sec.length];
      const c = en(d), t = c.t;
      const izq = L.point(t.y, -t.x).multiplyBy(tipo === 's' ? -1 : 1);   // normal hacia la izquierda (norte arriba)
      let anillo;
      if (tipo === 'T') {
        anillo = [en(d - FF_ANCHO / 2).p, c.p.add(izq.multiplyBy(FF_ALTO)), en(d + FF_ANCHO / 2).p];
      } else {
        const r = FF_ANCHO / 2; anillo = [];
        for (let j = 0; j <= 10; j++) { const f = Math.PI * j / 10; anillo.push(c.p.add(t.multiplyBy(-r * Math.cos(f))).add(izq.multiplyBy(r * Math.sin(f)))); }
      }
      const color = ln.t === 'OF' ? FF_MORADO : (tipo === 'T' ? FF_AZUL : FF_ROJO);
      L.polygon(anillo.map(q => map.layerPointToLatLng(q)), { ...op, interactive: false, smoothFactor: 0, color: '#ffffff', weight: 1, opacity: 0.8, fillColor: color, fillOpacity: 1 }).addTo(capa);
    }
  }
}
// Centros de alta (A) y baja (B) presión del mismo IFS, con su valor en hPa. o.filtro(c) permite omitir centros
function centrosFrentesFF(L, centros, capa, o) {
  const P = o.P || (c => c), op = o.pane ? { pane: o.pane } : {};
  for (const c of centros || []) {
    if (o.filtro && !o.filtro(c)) continue;
    const t = c.t === 'A' ? 'A' : 'B';
    L.marker(P(c.c), { ...op, interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'ffCen ' + t, html: `<div><b>${t}</b><small>${Number(c.p) || ''}</small></div>`, iconSize: [0, 0] }) }).addTo(capa);
  }
}
// Muestra de leyenda con la simbología de cada tipo
function svgLeyendaFF(k) {
  const l = (c, d) => `<path d="M1 10H35" stroke="${c}" stroke-width="2.5"${d ? ' stroke-dasharray="' + d + '"' : ''}/>`;
  const tri = (x, c) => `<path d="M${x - 4} 10L${x} 4L${x + 4} 10Z" fill="${c}"/>`;
  const sem = (x, c, ab) => `<path d="M${x - 4} 10A4 4 0 0 ${ab ? 0 : 1} ${x + 4} 10Z" fill="${c}"/>`;
  const cuerpo = { CF: l(FF_AZUL) + tri(10, FF_AZUL) + tri(26, FF_AZUL), WF: l(FF_ROJO) + sem(10, FF_ROJO) + sem(26, FF_ROJO),
    OF: l(FF_MORADO) + tri(10, FF_MORADO) + sem(26, FF_MORADO), SF: l(FF_ROJO) + l(FF_AZUL, '6 6') + tri(10, FF_AZUL) + sem(26, FF_ROJO, true),
    TROF: l(FF_NARANJA, '5 4') }[k] || '';
  return `<svg width="36" height="16" viewBox="0 0 36 16" aria-hidden="true">${cuerpo}</svg>`;
}

function crearCapaFrentesFF(L, map, escapar, contenedor) {
  contenedor = contenedor || document.getElementById('mapWrap');
  const grupo = L.layerGroup();
  if (!map.getPane('frentesFFPane')) { const p = map.createPane('frentesFFPane'); p.style.zIndex = 425; }
  const panel = document.createElement('section'); panel.className = 'uv-panel ff-panel'; panel.hidden = true;
  panel.setAttribute('aria-label', 'Frentes IA FrontFinder');
  panel.innerHTML = '<div class="uv-cab"><b>Frentes IA (FrontFinder)</b><a href="https://github.com/ai2es/fronts" target="_blank" rel="noopener noreferrer">Modelo ↗</a></div>' +
    '<p class="ff-etq">Prueba automática sin validar en el hemisferio sur · no reemplaza el análisis del Servicio Meteorológico</p>' +
    '<p class="uv-estado" role="status">Cargando…</p>' +
    '<div class="uv-tiempo"><label>Hora de validez<select class="ff-hora"></select></label></div>' +
    '<div class="ff-ley"></div>' +
    '<p class="uv-ayuda">Pulsa una línea para ver su tipo y probabilidad. Compárala con la capa Carta sinóptica.</p>' +
    '<details><summary>Fuente y alcance</summary><div class="ff-fuente"></div></details>';
  contenedor.appendChild(panel);
  L.DomEvent.disableClickPropagation(panel); L.DomEvent.disableScrollPropagation(panel);
  const estado = panel.querySelector('.uv-estado'), sel = panel.querySelector('.ff-hora'),
    ley = panel.querySelector('.ff-ley'), fuente = panel.querySelector('.ff-fuente');
  let datos = null, cargado = 0, paso = null;

  const aFecha = iso => new Date(iso.replace(/T(\d{2})Z$/, 'T$1:00:00Z'));
  const fmtUTC = iso => { const d = aFecha(iso); return isNaN(d) ? iso : d.toLocaleDateString('es-CL', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' }).replace(/\./g, '') + ' ' + String(d.getUTCHours()).padStart(2, '0') + ' UTC'; };
  const pct = v => String(Math.round(v * 100));
  const capaSim = L.layerGroup();
  function pintarSimbolos() {
    capaSim.clearLayers();
    const p = datos && datos.pasos[paso]; if (!p || !map.hasLayer(grupo)) return;
    simbolosFrentesFF(L, map, p.lineas, capaSim, { pane: 'frentesFFPane' });
  }

  async function cargar() {
    if (datos && Date.now() - cargado < 30 * 60000) return pintar();
    estado.textContent = 'Cargando…';
    try {
      const r = await fetch('data/frentes_ff.json?t=' + Date.now(), { cache: 'no-store', signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      datos = await r.json(); cargado = Date.now();
    } catch (e) {
      datos = null; grupo.clearLayers(); sel.innerHTML = ''; ley.innerHTML = '';
      estado.textContent = 'Aún no hay una corrida procesada o no se pudo leer el archivo.';
      return;
    }
    // Hora inicial: la más cercana al momento actual
    const ahora = Date.now();
    let mejor = 0, dif = Infinity;
    datos.pasos.forEach((p, i) => { const d = Math.abs(aFecha(p.valida) - ahora); if (d < dif) { dif = d; mejor = i; } });
    if (paso == null || paso >= datos.pasos.length) paso = mejor;
    sel.innerHTML = datos.pasos.map((p, i) => `<option value="${i}"${i === paso ? ' selected' : ''}>${escapar(fmtUTC(p.valida))} · +${p.fhr} h</option>`).join('');
    pintar();
  }
  sel.addEventListener('change', () => { paso = +sel.value; pintar(); });

  function pintar() {
    if (!map.hasLayer(grupo) || !datos) return;
    grupo.clearLayers();
    const p = datos.pasos[paso]; if (!p) return;
    lineasFrentesFF(L, p.lineas, grupo, { pane: 'frentesFFPane', pop: (ln, t) =>
      `<b>${escapar(t.nombre)}</b> (FrontFinder)<br>Probabilidad media del tramo: ${pct(ln.p)} %<br><small>Válido ${escapar(fmtUTC(p.valida))} · IFS ${escapar(fmtUTC(datos.corrida))} +${p.fhr} h · sin validar</small>` });
    centrosFrentesFF(L, p.centros, grupo, { pane: 'frentesFFPane' });
    capaSim.addTo(grupo); pintarSimbolos();
    const n = p.lineas.length;
    estado.textContent = `Válido ${fmtUTC(p.valida)} · ${n} ${n === 1 ? 'tramo' : 'tramos'}`;
    ley.innerHTML = Object.entries(FF_TIPOS).map(([k, t]) => `<span>${svgLeyendaFF(k)}${escapar(t.nombre)}</span>`).join('') +
      (p.centros ? '<span class="ffCenLey"><b class="A">A</b> Alta · <b class="B">B</b> Baja (presión IFS, hPa)</span>' : '');
    fuente.innerHTML = `<p>Red neuronal FrontFinder ${escapar((datos.modelo || '').replace(/^FrontFinder\s*/, ''))}, aplicada a ${escapar(datos.fuente_datos)}, corrida ${escapar(fmtUTC(datos.corrida))}. ` +
      `Datos ECMWF bajo licencia CC-BY-4.0; pesos del modelo de dominio público (CC0).</p>` +
      `<p>El modelo se entrenó con análisis de superficie de NOAA del hemisferio norte. Para el hemisferio sur se refleja la grilla respecto del ecuador, igual que el sitio de sus autores; el resultado no ha sido comparado sistemáticamente con los análisis del Servicio Meteorológico.</p>` +
      `<p>Se traza una línea donde la probabilidad del tipo de frente más probable supera ${pct(datos.umbral)} % (valor sin calibrar). Colores y símbolos siguen la convención de las cartas.</p>` +
      `<p>Las altas (A) y bajas (B) se calculan con la presión a nivel del mar del mismo IFS y la misma hora: no se copian de ninguna carta.</p>` +
      `<p>El modelo no indica hacia dónde avanza el frente. El lado de los símbolos se estima a unos 150 km de cada lado de la línea con la temperatura media de la capa 1000–500 hPa (su espesor): el frente frío apunta hacia el aire más cálido, el cálido hacia el más frío, el ocluido hacia donde sopla el viento de 850 hPa normal a la línea y el estacionario lleva triángulos hacia el lado cálido y semicírculos hacia el frío. No se trazan frentes sobre terreno de más de 1 500 m.</p>` +
      `<p>Procesado: ${escapar(datos.generado)}.</p>`;
  }

  map.on('zoomend', pintarSimbolos);         // los símbolos tienen tamaño fijo en pantalla
  grupo.on('add', () => { panel.hidden = false; cargar(); });
  grupo.on('remove', () => { panel.hidden = true; map.closePopup(); });
  return grupo;
}
