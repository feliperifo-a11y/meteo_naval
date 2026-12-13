// ============================ Frentes IA FrontFinder (página Desarrollo, prueba) ============================
// Lee data/frentes_ff.json (scripts/frentes_ff.py): frentes que detecta la red FrontFinder v2.0.1 (NOAA/AI2ES)
// sobre ECMWF IFS 0,25°. Se dibujan solo como líneas de color, sin triángulos ni semicírculos, porque el modelo
// entrega el tipo de frente pero no su sentido de desplazamiento. Prueba sin validar en el hemisferio sur.
function crearCapaFrentesFF(L, map, escapar, contenedor) {
  contenedor = contenedor || document.getElementById('mapWrap');
  const grupo = L.layerGroup();
  if (!map.getPane('frentesFFPane')) { const p = map.createPane('frentesFFPane'); p.style.zIndex = 425; }
  const TIPOS = {
    CF: { nombre: 'Frente frío', color: '#1f5fd6' },
    WF: { nombre: 'Frente cálido', color: '#d62828' },
    SF: { nombre: 'Frente estacionario', color: '#d62828', color2: '#1f5fd6' },
    OF: { nombre: 'Frente ocluido', color: '#8e24aa' },
    TROF: { nombre: 'Vaguada', color: '#e08a00', guion: '8 6' }
  };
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
    for (const ln of p.lineas) {
      const t = TIPOS[ln.t]; if (!t) continue;
      const pop = `<b>${escapar(t.nombre)}</b> (FrontFinder)<br>Probabilidad media del tramo: ${pct(ln.p)} %<br><small>Válido ${escapar(fmtUTC(p.valida))} · IFS ${escapar(fmtUTC(datos.corrida))} +${p.fhr} h · sin validar</small>`;
      L.polyline(ln.c, { pane: 'frentesFFPane', color: '#ffffff', weight: 6, opacity: 0.75, interactive: false }).addTo(grupo);
      L.polyline(ln.c, { pane: 'frentesFFPane', color: t.color, weight: 3.2, opacity: 0.95, dashArray: t.guion || null }).bindPopup(pop).addTo(grupo);
      if (t.color2) L.polyline(ln.c, { pane: 'frentesFFPane', color: t.color2, weight: 3.2, opacity: 0.95, dashArray: '10 10', interactive: false }).addTo(grupo);
    }
    const n = p.lineas.length;
    estado.textContent = `Válido ${fmtUTC(p.valida)} · ${n} ${n === 1 ? 'tramo' : 'tramos'}`;
    ley.innerHTML = Object.entries(TIPOS).map(([k, t]) => `<span><i class="ff-sw ff-${k.toLowerCase()}" style="--c:${t.color};--c2:${t.color2 || t.color}"></i>${escapar(t.nombre)}</span>`).join('');
    fuente.innerHTML = `<p>Red neuronal FrontFinder ${escapar((datos.modelo || '').replace(/^FrontFinder\s*/, ''))}, aplicada a ${escapar(datos.fuente_datos)}, corrida ${escapar(fmtUTC(datos.corrida))}. ` +
      `Datos ECMWF bajo licencia CC-BY-4.0; pesos del modelo de dominio público (CC0).</p>` +
      `<p>El modelo se entrenó con análisis de superficie de NOAA del hemisferio norte. Para el hemisferio sur se refleja la grilla respecto del ecuador, igual que el sitio de sus autores; el resultado no ha sido comparado sistemáticamente con los análisis del Servicio Meteorológico.</p>` +
      `<p>Se traza una línea donde la probabilidad del tipo de frente más probable supera ${pct(datos.umbral)} % (valor sin calibrar). Los colores siguen la convención de las cartas: el modelo no indica hacia dónde se desplaza el frente.</p>` +
      `<p>Procesado: ${escapar(datos.generado)}.</p>`;
  }

  grupo.on('add', () => { panel.hidden = false; cargar(); });
  grupo.on('remove', () => { panel.hidden = true; map.closePopup(); });
  return grupo;
}
