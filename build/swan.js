// Capa de oleaje SWAN (piloto MeteoIA, en validación). SWAN 41.51 anidado en NOAA GFS-Wave y forzado con el viento
// del WRF propio. Mallas: costa central (≈ 3 km) con la bahía de Valparaíso (≈ 300 m) encima, y Talcahuano
// exterior (≈ 500 m) con la bahía de Concepción (≈ 150 m) encima. Las de Talcahuano son opcionales: si no están
// publicadas, la capa funciona igual con las de Valparaíso.
// Datos en data/nubes_mia/swan/<malla>/: indice.json y un binario por plazo con el mismo formato que la capa WW3
// (un byte por valor, campos consecutivos, filas de norte a sur). Usa ww3Rgb, ww3Rumbo y ww3Fecha de ww3.js.
function crearCapaSWAN(L, map, escapar, contenedor) {
  contenedor = contenedor || document.getElementById('mapWrap');
  const MALLAS = ['regional', 'valparaiso', 'talcahuano', 'bahia_concepcion'];
  const HIJA = { regional: 'valparaiso', talcahuano: 'bahia_concepcion' }, FINAS = new Set(Object.values(HIJA));
  const CELDA = { regional: '≈ 3 km', valparaiso: '≈ 300 m', talcahuano: '≈ 500 m', bahia_concepcion: '≈ 150 m' };
  const grupo = L.layerGroup(), flechas = L.layerGroup();
  MALLAS.forEach((m, k) => { if (!map.getPane('swanPane' + k)) map.createPane('swanPane' + k).style.zIndex = 405 + k; });
  if (!map.getPane('swanFlechaPane')) { const p = map.createPane('swanFlechaPane'); p.style.zIndex = 410; p.style.pointerEvents = 'none'; }
  const panel = document.createElement('section'); panel.className = 'uv-panel ww3-panel swan-panel'; panel.hidden = true;
  panel.setAttribute('aria-label', 'Control de oleaje SWAN');
  panel.innerHTML = '<div class="uv-cab"><b>Oleaje SWAN · piloto</b><span class="swan-etq">En validación</span></div>' +
    '<p class="uv-estado" role="status">Cargando corrida…</p><div class="uv-tiempo" hidden><label>Fecha del pronóstico (hora de Chile)' +
    '<select aria-label="Fecha del pronóstico de oleaje SWAN"></select></label>' +
    '<div class="uv-botones"><button type="button" class="uv-anterior" aria-label="Fecha anterior">◀</button><button type="button" class="uv-play">Reproducir</button><button type="button" class="uv-siguiente" aria-label="Fecha siguiente">▶</button></div>' +
    '<input class="uv-slider" type="range" min="0" step="1" value="0" aria-label="Avance de la corrida SWAN">' +
    '<p class="swan-viento"></p>' +
    '<div class="uv-escala ww3-escala" aria-label="Escala de altura significativa de cero a ocho metros o más"></div>' +
    '<div class="uv-marcas"><span>0 m</span><span>2</span><span>4</span><span>6</span><span>8+ m</span></div>' +
    '<label class="ww3-op"><input type="checkbox" checked> Flechas de dirección del oleaje</label>' +
    '<p class="uv-ayuda">Altura significativa de ola: costa central, bahía de Valparaíso y bahía de Concepción (Talcahuano). Pulsa el mar para ver el estado del mar (escala Armada), período, dirección, mar de viento y mar de fondo.</p>' +
    '<details><summary>Modelo, fuentes y limitaciones</summary><p class="uv-info"></p><p>Modelo SWAN 41.51 (TU Delft) corrido por MeteoIA en el Mac mini M6. ' +
    'Borde: espectros armados con las particiones de NOAA GFS-Wave (WAVEWATCH III, 0,25°). Viento: WRF MeteoIA 3 km (1 km en Talcahuano) hasta +48 h y NOAA GFS 0,25° de +49 a +240 h; los días 6 a 10 son solo una tendencia de baja confianza. ' +
    'Batimetría GEBCO_2026 (no apta para navegación; en Talcahuano es provisional hasta tener las cartas SHOA), nivel medio del mar, sin marea ni corrientes. ' +
    '<b>Piloto en validación:</b> mar afuera concuerda con GFS-Wave y con altímetros satelitales; en la costa y dentro de la bahía aún no hay mediciones para verificarlo. ' +
    'Las flechas indican hacia dónde avanza el oleaje; la dirección del texto es la de procedencia.</p></details></div>';
  contenedor.appendChild(panel);
  L.DomEvent.disableClickPropagation(panel); L.DomEvent.disableScrollPropagation(panel);
  const estado = panel.querySelector('.uv-estado'), selector = panel.querySelector('select'), slider = panel.querySelector('.uv-slider'), play = panel.querySelector('.uv-play');
  const chkFlechas = panel.querySelector('.ww3-op input'), txtViento = panel.querySelector('.swan-viento');
  const idx = {}, campos = {}, posicion = {}, overlays = {}, cache = new Map();
  let indice = 0, timer = null, token = 0;
  const activo = () => map.hasLayer(grupo);
  const detener = () => { clearInterval(timer); timer = null; play.textContent = 'Reproducir'; play.setAttribute('aria-pressed', 'false'); };
  const BASE = 'data/nubes_mia/swan/';
  function valor(m, nombre, i, j) {
    const I = idx[m], [k, esc] = posicion[m][nombre], b = campos[m][k * I.nlat * I.nlon + i * I.nlon + j];
    return b === I.sin_dato ? NaN : b / esc;
  }
  function dentro(m, lat, lon) {
    const I = idx[m]; if (!I || !campos[m]) return false;
    return lat <= I.lat0 && lat >= I.lat0 + I.dlat * (I.nlat - 1) && lon >= I.lon0 && lon <= I.lon0 + I.dlon * (I.nlon - 1);
  }
  function hsEn(m, lat, lon) {
    const I = idx[m], fi = (I.lat0 - lat) / -I.dlat, fj = (lon - I.lon0) / I.dlon, i0 = Math.floor(fi), j0 = Math.floor(fj);
    if (i0 < 0 || j0 < 0 || i0 >= I.nlat - 1 || j0 >= I.nlon - 1) return NaN;
    const ti = fi - i0, tj = fj - j0; let s = 0, w = 0;
    for (const [di, dj, p] of [[0,0,(1-ti)*(1-tj)],[0,1,(1-ti)*tj],[1,0,ti*(1-tj)],[1,1,ti*tj]]) {
      const v = valor(m, 'hs', i0 + di, j0 + dj); if (!isNaN(v)) { s += v * p; w += p; }
    }
    return w > 0.25 ? s / w : NaN;
  }
  function estadoArmada(h) {
    if (isNaN(h)) return '';
    let n = ''; for (const e of idx.regional.escala_armada) if (h >= e.desde) n = e.estado; return n;
  }
  function pintarMalla(m, k) {
    const I = idx[m], latN = I.lat0, latS = I.lat0 + I.dlat * (I.nlat - 1), lonW = I.lon0, lonE = I.lon0 + I.dlon * (I.nlon - 1);
    const merc = la => Math.log(Math.tan(Math.PI / 4 + la * Math.PI / 360));
    const W = I.nlon * 3, H = Math.round(W * (merc(latN) - merc(latS)) / ((lonE - lonW) * Math.PI / 180));
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d'), img = ctx.createImageData(W, H), px = img.data, yN = merc(latN), yS = merc(latS);
    for (let y = 0; y < H; y++) {
      const lat = Math.atan(Math.sinh(yN - (y + 0.5) / H * (yN - yS))) * 180 / Math.PI;
      for (let x = 0; x < W; x++) {
        const h = hsEn(m, lat, lonW + (x + 0.5) / W * (lonE - lonW)); if (isNaN(h)) continue;
        const [r, g, b] = ww3Rgb(h), o = (y * W + x) * 4; px[o] = r; px[o+1] = g; px[o+2] = b; px[o+3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    if (overlays[m]) grupo.removeLayer(overlays[m]);
    overlays[m] = L.imageOverlay(cv.toDataURL('image/png'), [[latS, lonW], [latN, lonE]], { pane: 'swanPane' + k, opacity: 0.75, interactive: true,
      bubblingMouseEvents: false, attribution: 'Oleaje: SWAN piloto MeteoIA (borde NOAA GFS-Wave, viento WRF MeteoIA / NOAA GFS)' }).on('click', consultar).addTo(grupo);
  }
  function pintarFlechas() {
    flechas.clearLayers();
    if (!activo() || !chkFlechas.checked) return;
    const b = map.getBounds().pad(0.05), z = map.getZoom(), fina = m => z >= 10 && !!campos[m];
    for (const m of MALLAS) {
      if (!campos[m] || (FINAS.has(m) && !fina(m))) continue;
      const I = idx[m], paso = Math.max(1, Math.round(48 / (256 * Math.pow(2, z) * I.dlon / 360)));
      for (let i = 0; i < I.nlat; i += paso) {
        const lat = I.lat0 + I.dlat * i; if (lat < b.getSouth() || lat > b.getNorth()) continue;
        for (let j = 0; j < I.nlon; j += paso) {
          const lon = I.lon0 + I.dlon * j; if (lon < b.getWest() || lon > b.getEast()) continue;
          if (HIJA[m] && fina(HIJA[m]) && dentro(HIJA[m], lat, lon)) continue;
          const d = valor(m, 'dm', i, j), h = valor(m, 'hs', i, j); if (isNaN(d) || isNaN(h)) continue;
          const largo = 10 + Math.min(h, 8) * 1.6;
          L.marker([lat, lon], { pane: 'swanFlechaPane', interactive: false, keyboard: false,
            icon: L.divIcon({ className: 'ww3-flecha', iconSize: [0, 0],
              html: `<svg width="30" height="30" viewBox="-15 -15 30 30" style="transform:rotate(${(d + 180) % 360}deg)"><path d="M0 ${largo/2}V${-largo/2}M-4 ${-largo/2+5}L0 ${-largo/2}L4 ${-largo/2+5}" /></svg>` }) }).addTo(flechas);
        }
      }
    }
  }
  const gm = (v, h) => { const a = Math.abs(v), g = Math.floor(a), mi = (a - g) * 60; return `${g}° ${mi.toFixed(1).replace('.', ',')}′ ${h}`; };
  function consultar(e) {
    const { lat, lng } = e.latlng;
    const m = MALLAS.slice().reverse().find(x => dentro(x, lat, lng) && !isNaN(hsEn(x, lat, lng)));
    if (!m) return;
    const I = idx[m], i = Math.round((I.lat0 - lat) / -I.dlat), j = Math.round((lng - I.lon0) / I.dlon);
    const v = n => valor(m, n, i, j), mt = x => isNaN(x) ? '–' : x.toFixed(1).replace('.', ',') + ' m';
    const s = x => isNaN(x) ? '–' : Math.round(x) + ' s', dir = x => isNaN(x) ? '–' : ww3Rumbo(x) + ' (' + Math.round(x) + '°)';
    if (isNaN(v('hs'))) return;
    const pr = idx[MALLAS[0]].plazos[indice], p = I.plazos.find(x => x.valido === pr.valido) || pr, celda = 'celda ' + CELDA[m];
    L.popup({ className: 'uv-popup', maxWidth: 290 }).setLatLng(e.latlng).setContent(
      `<div class="uv-ficha"><b>Oleaje SWAN · piloto</b> · ${escapar(ww3Fecha(p.valido))}<p>Altura significativa<br><strong>${mt(v('hs'))}</strong> · ${escapar(estadoArmada(v('hs')))}</p>` +
      `<p>Período pico: <b>${s(v('tp'))}</b> · medio: <b>${s(v('tm'))}</b><br>Dirección media: <b>${dir(v('dm'))}</b></p>` +
      `<p>Mar de viento: <b>${isNaN(v('hw')) ? 'no significativo' : mt(v('hw'))}</b><br>Mar de fondo: <b>${isNaN(v('hsw')) ? 'no significativo' : mt(v('hsw')) + '</b> · ' + s(v('tsw')) + ' · ' + dir(v('dsw')) + '<b>'}</b></p>` +
      (p.tendencia ? '<p class="swan-tend-aviso">Tendencia, baja confianza (días 6 a 10)</p>' : '') + `<small>${gm(lat, 'S')} · ${gm(lng, 'W')} · malla ${escapar(I.nombre)}, ${celda}. Viento: ${escapar(p.viento || '–')}. Dirección de procedencia. Piloto en validación.</small></div>`).openOn(map);
  }
  async function binario(m, p) {
    const clave = m + p.archivo + idx[m].clave;
    let b = cache.get(clave);
    if (!b) {
      const r = await fetch(BASE + m + '/' + p.archivo + '?c=' + idx[m].clave, { signal: AbortSignal.timeout(45000) });
      if (!r.ok) throw Error('sin plazo');
      b = new Uint8Array(await r.arrayBuffer());
      if (b.length !== idx[m].nlat * idx[m].nlon * idx[m].campos.length) throw Error('tamaño inesperado');
      cache.set(clave, b);
    }
    return b;
  }
  async function mostrar(n) {
    if (!idx.regional || !activo()) return;
    const solicitud = ++token, P = idx.regional.plazos; indice = (n + P.length) % P.length;
    const p = P[indice]; selector.value = String(indice); slider.value = String(indice);
    estado.textContent = ww3Fecha(p.valido) + ' · +' + p.fhr + ' h';
    txtViento.textContent = 'Viento: ' + (p.viento || '–') + (p.tendencia ? ' · Tendencia, baja confianza' : '');
    txtViento.classList.toggle('swan-sinwrf', /sin WRF/.test(p.viento || ''));
    panel.classList.toggle('swan-tend', !!p.tendencia);
    try {
      // las mallas se emparejan por fecha válida: una bahía puede venir de la corrida anterior mientras corre la nueva
      const bs = await Promise.all(MALLAS.map((m, k) => { const q = k === 0 ? p : idx[m]?.plazos.find(x => x.valido === p.valido); return q ? binario(m, q).catch(() => null) : null; }));
      if (solicitud !== token || !activo()) return;
      MALLAS.forEach((m, k) => { campos[m] = bs[k]; if (bs[k]) pintarMalla(m, k); else if (overlays[m]) { grupo.removeLayer(overlays[m]); delete overlays[m]; } });
      if (!bs[0]) throw Error('sin regional');
      pintarFlechas(); map.closePopup();
    } catch (e) { if (solicitud === token) { detener(); estado.textContent = 'No se pudo mostrar esta fecha del oleaje SWAN.'; } }
  }
  async function cargar() {
    try {
      const nuevos = await Promise.all(MALLAS.map(async (m, k) => {
        const r = await fetch(BASE + m + '/indice.json?t=' + Date.now(), { cache: 'no-store', signal: AbortSignal.timeout(30000) }).catch(() => null);
        if (!r || !r.ok) { if (k === 0) throw Error('sin corrida'); return null; }   // solo la regional es obligatoria
        return r.json().catch(() => null);
      }));
      if (!nuevos[0]?.plazos?.length) throw Error('sin plazos');
      if (idx.regional && nuevos[0].clave === idx.regional.clave) return;
      MALLAS.forEach((m, k) => { if (!nuevos[k]) { delete idx[m]; delete campos[m]; return; } idx[m] = nuevos[k]; posicion[m] = Object.fromEntries(nuevos[k].campos.map((c, q) => [c.clave, [q, c.escala]])); });
      cache.clear();
      const P = idx.regional.plazos;
      selector.innerHTML = P.map((p, k) => `<option value="${k}">${escapar(ww3Fecha(p.valido))} · +${p.fhr} h${p.tendencia ? ' · tendencia' : /sin WRF/.test(p.viento || '') ? ' · sin WRF' : ''}</option>`).join('');
      slider.max = String(P.length - 1);
      panel.querySelector('.uv-tiempo').hidden = false;
      const det = idx.regional.horas_detalle;
      panel.querySelector('.uv-info').textContent = `Corrida ${ww3Fecha(idx.regional.corrida.replace(/Z$/, ':00Z'))} (hora de Chile), ${P.length} fechas hasta +${P.at(-1).fhr} h: cada ${idx.regional.paso_publicado_h || 1} h` + (det && P.at(-1).fhr > det ? ` hasta +${det} h y cada ${idx.regional.paso_tendencia_h} h después. Después de +${det} h (días 6 a 10) el viento es solo GFS y el resultado es una tendencia de baja confianza.` : '.') + ' Se actualiza una vez al día, después del WRF.';
      const ahora = Date.now();
      let k = 0; P.forEach((p, q) => { if (Math.abs(Date.parse(p.valido) - ahora) < Math.abs(Date.parse(P[k].valido) - ahora)) k = q; });
      await mostrar(k);
    } catch (e) { if (!idx.regional) estado.textContent = 'El oleaje SWAN aún no está disponible. Se publica una vez al día, después de la corrida WRF.'; }
  }
  selector.onchange = () => { detener(); mostrar(+selector.value); };
  slider.oninput = () => { detener(); mostrar(+slider.value); };
  panel.querySelector('.uv-anterior').onclick = () => { detener(); mostrar(indice - 1); };
  panel.querySelector('.uv-siguiente').onclick = () => { detener(); mostrar(indice + 1); };
  play.onclick = () => {
    if (timer) return detener();
    play.textContent = 'Pausa'; play.setAttribute('aria-pressed', 'true');
    timer = setInterval(() => mostrar(indice + 1), 1200);
  };
  chkFlechas.onchange = pintarFlechas;
  map.on('moveend zoomend', () => { if (activo()) pintarFlechas(); });
  grupo.on('add', () => { panel.hidden = false; flechas.addTo(map); cargar(); });
  grupo.on('remove', () => { panel.hidden = true; detener(); map.removeLayer(flechas); map.closePopup(); });
  setInterval(() => { if (activo()) cargar(); }, 30 * 60000);
  return grupo;
}
