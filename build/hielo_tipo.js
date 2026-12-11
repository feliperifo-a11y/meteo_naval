// ============================ Tipo de hielo marino OSI SAF (página Desarrollo) ============================
// Lee data/hielo_tipo.json (scripts/hielo_tipo.py): tipo de hielo diario OSI-403-d de EUMETSAT OSI SAF (10 km),
// primer año y multianual con los colores de la carta de etapa de desarrollo, y el hielo que el producto no clasifica.
// Estimación automática satelital: no reemplaza la carta de hielo oficial.
function crearCapaHieloTipo(L, map, escapar, contenedor) {
  contenedor = contenedor || document.getElementById('mapWrap');
  const grupo = L.layerGroup();
  if (!map.getPane('hieloTipoPane')) { const p = map.createPane('hieloTipoPane'); p.style.zIndex = 331; }
  const panel = document.createElement('section'); panel.className = 'uv-panel hielo-panel'; panel.hidden = true;
  panel.setAttribute('aria-label', 'Tipo de hielo marino OSI SAF');
  panel.innerHTML = '<div class="uv-cab"><b>Tipo de hielo (OSI SAF)</b><a href="https://osi-saf.eumetsat.int/products/osi-403-d" target="_blank" rel="noopener noreferrer">Fuente OSI SAF ↗</a></div>' +
    '<p class="hielo-etq">Estimación automática satelital · no reemplaza la carta de hielo oficial</p>' +
    '<p class="uv-estado" role="status">Cargando…</p>' +
    '<p class="hielo-aviso" hidden></p>' +
    '<div class="hielo-ley"></div>' +
    '<p class="hielo-res"></p>' +
    '<p class="uv-ayuda">Pulsa una zona para ver su tipo. Carta oficial de etapa de desarrollo: <a href="hielos.html">Monitoreo de hielos</a>.</p>' +
    '<details><summary>Fuente y alcance</summary><div class="hielo-fuente"></div></details>';
  contenedor.appendChild(panel);
  L.DomEvent.disableClickPropagation(panel); L.DomEvent.disableScrollPropagation(panel);
  const estado = panel.querySelector('.uv-estado'), aviso = panel.querySelector('.hielo-aviso'), ley = panel.querySelector('.hielo-ley'),
    res = panel.querySelector('.hielo-res'), fuente = panel.querySelector('.hielo-fuente');
  let datos = null, cargado = 0;

  const fechaDato = f => new Date(f + 'T12:00:00Z').toLocaleDateString('es-CL', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace(/\./g, '');
  const horaChile = iso => new Date(iso.replace('Z', ':00Z')).toLocaleString('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '');
  const pct = v => String(v).replace('.', ',');
  const DESCRIPCION = {
    fy: 'Celdas que el producto clasifica como hielo de primer año.',
    my: 'Celdas que el producto clasifica como hielo multianual.',
    amb: 'El producto no distingue primer año de multianual en estas celdas: la probabilidad de la clase más alta no llega a 75 % o es temporada de fusión.'
  };

  async function cargar() {
    if (datos && Date.now() - cargado < 30 * 60000) return pintar();
    estado.textContent = 'Cargando…';
    try {
      const r = await fetch('data/hielo_tipo.json?t=' + Date.now(), { cache: 'no-store', signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      datos = await r.json(); cargado = Date.now();
    } catch (e) {
      datos = null; grupo.clearLayers(); ley.innerHTML = ''; res.textContent = ''; aviso.hidden = true;
      estado.textContent = 'Aún no hay un análisis procesado o no se pudo leer el archivo. Se actualiza una vez al día, cuando OSI SAF publica el campo.';
      return;
    }
    pintar();
  }

  function pintar() {
    if (!map.hasLayer(grupo) || !datos) return;
    grupo.clearLayers();
    L.geoJSON(datos.zonas, {
      pane: 'hieloTipoPane',
      style: f => f.properties.clase === 'amb'
        ? { color: '#5f6b75', weight: 0.8, dashArray: '3 3', fillColor: f.properties.color, fillOpacity: 0.45 }
        : { stroke: false, fillColor: f.properties.color, fillOpacity: 0.62 },
      onEachFeature: (f, capa) => capa.bindPopup(`<b>${escapar(f.properties.nombre)}</b><br>${escapar(DESCRIPCION[f.properties.clase] || '')}<br><small>OSI SAF · ${escapar(fechaDato(datos.fecha))} · estimación automática</small>`)
    }).addTo(grupo);
    estado.textContent = `Campo del ${fechaDato(datos.fecha)}`;
    const r = datos.resumen || {};
    aviso.hidden = !r.temporada_ambigua;
    aviso.textContent = r.temporada_ambigua
      ? 'Temporada de fusión: entre septiembre y febrero el producto declara ambiguo todo el hielo del hemisferio sur, porque la fusión superficial no permite separar primer año de multianual. Los tipos vuelven a distinguirse desde marzo.'
      : '';
    ley.innerHTML = datos.clases.map(c => `<span><i class="${c.id === 'amb' ? 'hielo-amb' : ''}" style="background:${c.color}"></i>${escapar(c.nombre)}</span>`).join('');
    res.textContent = r.celdas_hielo
      ? `Del hielo en el área: primer año ${pct(r.primer_ano_pct)} %, multianual ${pct(r.multianual_pct)} %, ambiguo ${pct(r.ambiguo_pct)} %.`
      : 'Sin hielo en el área en este campo.';
    fuente.innerHTML = `<p>${escapar(datos.fuente)}, clasificación bayesiana diaria a partir de AMSR2 en el hemisferio sur, grilla de ${pct(datos.resolucion_km)} km. ` +
      `Área: METAREA XV, de ${Math.abs(datos.area[0])}° W a ${Math.abs(datos.area[2])}° W y al norte de ${Math.abs(datos.area[1])}° S. Procesado en MeteoIA: ${escapar(horaChile(datos.generado))} (hora de Chile).</p>` +
      '<p>Colores de la carta de etapa de desarrollo: primer año en amarillo y multianual en rojo. El agua libre (concentración menor a 30 %) no se dibuja; para el borde de hielo, usar la capa AMSR2.</p>' +
      '<p>Limitaciones: el producto solo distingue dos tipos y no separa hielo nuevo, joven ni de segundo año. Celdas con probabilidad menor a 75 % quedan como ambiguas, y de septiembre a febrero todo el hielo del hemisferio sur es ambiguo por la fusión superficial. ' +
      `El tipo multianual se corrige a primer año cuando la deriva del hielo indica que se formó en agua libre después del mínimo de verano${r.primer_ano_impuesto_pct ? ` (${pct(r.primer_ano_impuesto_pct)} % del hielo en este campo)` : ''}.</p>` +
      `<p>Licencia ${escapar(datos.licencia)}. Cita: ${escapar(datos.cita)}. <a href="${escapar(datos.url_fuente)}" target="_blank" rel="noopener noreferrer">Archivo de origen ↗</a></p>`;
  }

  grupo.on('add', () => { panel.hidden = false; cargar(); });
  grupo.on('remove', () => { panel.hidden = true; map.closePopup(); });
  return grupo;
}
