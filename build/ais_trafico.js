// ============================ Tráfico AIS, zona central (página Desarrollo, prueba) ============================
// Muestra el mapa incrustable gratuito de VesselFinder (app/ais_vesselfinder.html) en un panel sobre el mapa.
// No hay datos AIS propios: las posiciones vienen de la red de receptores terrestres de VesselFinder y se ven en su
// propio mapa, no como capa de Leaflet. aisstream.io se descartó porque cierra el 31-dic-2026 y ya no entrega claves nuevas.
function crearTraficoAIS(L, map, h) {
  const escH = h.escH;
  const ZONAS = [
    { id: 'central', nombre: 'Zona central', lat: -33.25, lon: -71.75, z: 9, area: [[-33.80, -72.30], [-32.60, -71.35]] },
    { id: 'quintero', nombre: 'Quintero – Ventanas', lat: -32.77, lon: -71.52, z: 12, area: [[-32.86, -71.62], [-32.70, -71.44]] },
    { id: 'valpo', nombre: 'Valparaíso', lat: -33.02, lon: -71.62, z: 12, area: [[-33.09, -71.72], [-32.95, -71.52]] },
    { id: 'sanantonio', nombre: 'San Antonio', lat: -33.58, lon: -71.63, z: 12, area: [[-33.65, -71.73], [-33.51, -71.55]] }
  ];
  if (!document.getElementById('aisEstilo')) {
    const st = document.createElement('style'); st.id = 'aisEstilo';
    st.textContent = '#traficoAIS .ais-zonas{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}'
      + '#traficoAIS .ais-zonas button{border:1px solid var(--line);background:transparent;color:inherit;border-radius:6px;padding:6px 10px;font-size:12px;cursor:pointer;min-height:32px}'
      + '#traficoAIS .ais-zonas button[aria-pressed=true]{background:#2f7bff;border-color:#2f7bff;color:#fff}'
      + '#traficoAIS .ais-op{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;margin:4px 0 8px}'
      + '#traficoAIS .ais-marco{position:relative;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:#0b1d33}'
      + '#traficoAIS iframe{display:block;width:100%;border:0}'
      + '#traficoAIS .ais-nota{font-size:11.5px;color:var(--muted);line-height:1.45;margin:8px 0 0}'
      + '@media(max-width:600px){#mapWrap #traficoAIS{left:8px!important;right:8px!important;width:auto!important;max-width:none!important;max-height:80%!important}}';
    document.head.appendChild(st);
  }
  const card = document.createElement('section');
  card.className = 'card mar-card ev-card'; card.id = 'traficoAIS'; card.hidden = true;
  card.innerHTML = `<div class="mar-cab"><h2>Tráfico AIS · zona central</h2><span class="mar-etq">Prueba · mapa incrustado de VesselFinder</span>
      <button type="button" class="mar-min" aria-label="Minimizar panel" title="Minimizar / ampliar">▾</button><button type="button" class="mar-cerrar" aria-label="Cerrar panel">✕</button></div>
    <div class="ais-zonas" role="group" aria-label="Zona">${ZONAS.map(z => `<button type="button" data-z="${z.id}" aria-pressed="false">${escH(z.nombre)}</button>`).join('')}</div>
    <div class="ais-op"><label><input type="checkbox" class="ais-nombres"> Mostrar nombres de las naves</label>
      <a href="https://www.vesselfinder.com/" target="_blank" rel="noopener noreferrer">Abrir VesselFinder ↗</a></div>
    <div class="ais-marco"><iframe title="Posiciones AIS de naves (VesselFinder)" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe></div>
    <p class="ais-nota">Posiciones AIS recibidas por las estaciones terrestres de la red VesselFinder; la cobertura y la antigüedad de cada posición dependen de los receptores cercanos.
      No aparecen las naves sin AIS o con el equipo apagado, como unidades navales en operación y buena parte de la pesca artesanal. Uso referencial: no reemplaza el VTS de la Autoridad Marítima.
      El recuadro naranjo en el mapa de MeteoIA marca la zona elegida, para cruzarla con viento, oleaje y avisos.</p>`;
  const wrap = document.getElementById('mapWrap');
  wrap.appendChild(card);
  L.DomEvent.disableClickPropagation(card); L.DomEvent.disableScrollPropagation(card);
  const marco = card.querySelector('iframe'), chk = card.querySelector('.ais-nombres');
  const recuadro = L.rectangle(ZONAS[0].area, { color: '#ff8c1a', weight: 2, dashArray: '6 4', fill: false, interactive: false });
  let zona = ZONAS[0], abierto = false;
  const alto = () => window.innerWidth <= 600 ? 300 : 420;

  function cargar() {
    const q = new URLSearchParams({ lat: zona.lat, lon: zona.lon, z: zona.z, h: alto(), n: chk.checked ? '1' : '0' });
    marco.style.height = alto() + 'px';
    marco.src = 'app/ais_vesselfinder.html?' + q;
    card.querySelectorAll('.ais-zonas button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.z === zona.id)));
    recuadro.setBounds(zona.area);
  }
  card.querySelectorAll('.ais-zonas button').forEach(b => b.onclick = () => { zona = ZONAS.find(z => z.id === b.dataset.z) || ZONAS[0]; cargar(); });
  chk.onchange = cargar;
  card.querySelector('.mar-min').onclick = () => card.classList.toggle('mar-minimizada');
  card.querySelector('.mar-cerrar').onclick = () => cerrar();

  function abrir() {
    card.hidden = false; wrap.classList.add('mar-abierto'); abierto = true;
    recuadro.addTo(map); cargar();
  }
  function cerrar() {
    card.hidden = true; wrap.classList.remove('mar-abierto'); abierto = false;
    map.removeLayer(recuadro); marco.removeAttribute('src');   // corta la conexión del mapa externo al cerrar
  }
  return { abrir, cerrar, get abierto() { return abierto; } };
}
