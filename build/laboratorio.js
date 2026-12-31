// ============================ Laboratorio (página Desarrollo) ============================
// Portada del laboratorio y vista de mapa. Las herramientas no cambian: cada tarjeta pulsa el botón que ya existía
// en el encabezado (btnAlertaMar, btnQC…), que sigue en la página, oculto. Al abrir una, el mapa pasa a pantalla completa.
(function laboratorio() {
  const raiz = document.documentElement; if (!raiz.classList.contains('modoDev')) return;
  const $ = id => document.getElementById(id), HASH = '#mapa';
  const VISTA = [[-59, -100], [-17, -55]], CHILE = [[-56.5, -82], [-17.5, -66]];
  const CIUDADES = [['Arica', -18.48, -70.33], ['Antofagasta', -23.65, -70.4], ['Valparaíso', -33.03, -71.63], ['Concepción', -36.83, -73.05], ['Puerto Montt', -41.47, -72.94], ['Punta Arenas', -53.16, -70.91]];
  const ciudades = L.layerGroup(CIUDADES.map(([n, la, lo]) => L.marker([la, lo], { pane: 'lblPane', interactive: false, keyboard: false, icon: L.divIcon({ className: 'labCiu', html: `<span>${n}</span>`, iconSize: [10, 10] }) })));
  // Capas con datos reales que acompañan la vista del laboratorio; se apagan al abrir una herramienta y vuelven al regresar.
  let guardadas = ['iso'], baseLimpia = true;
  // Los frentes IA se encienden solos únicamente si la corrida publicada tiene un plazo a menos de 6 h de la hora actual
  leerJSON('data/frentes_ff.json').then(f => {
    if (!f.pasos.some(p => Math.abs(new Date(p.valida.replace(/Z$/, ':00:00Z')) - Date.now()) <= 6 * 3600e3)) return;
    if (baseLimpia) poner('frentes_ff', true); else guardadas.push('frentes_ff');
  }).catch(() => {});
  const poner = (k, v) => { const c = $('chk_' + k); if (c && c.checked !== v) { c.checked = v; LAYERS[k].set(v); } };
  const tonos = () => raiz.classList.toggle('labClaro', map.hasLayer(sat));
  map.on('layeradd layerremove', e => { if (e.layer === sat) tonos(); });
  function baseSatelite() {
    if (map.hasLayer(offline) || map.hasLayer(sat)) return;
    for (const l of [ocean, osm]) if (map.hasLayer(l)) map.removeLayer(l);
    sat.addTo(map);
  }
  function prepararHerramienta() {                  // el mapa queda como lo esperan las fichas: base Esri Océano y sin capas de adorno
    if (!baseLimpia) return;
    baseLimpia = false;
    guardadas = ['iso', 'frentes_ff'].filter(k => $('chk_' + k).checked); guardadas.forEach(k => poner(k, false));
    if (map.hasLayer(sat)) { map.removeLayer(sat); ocean.addTo(map); }
  }
  function vista(mapa) {
    raiz.classList.toggle('enMapa', mapa); raiz.classList.toggle('enLab', !mapa);
    $('labTabMapa').toggleAttribute('aria-current', mapa); $('labTabLab').toggleAttribute('aria-current', !mapa);
    $('layerBox').classList.remove('labVer'); $('labCapas').setAttribute('aria-expanded', 'false');
    map.scrollWheelZoom[mapa ? 'enable' : 'disable']();          // en el laboratorio la rueda y el dedo desplazan la página
    if (L.Browser.mobile) map.dragging[mapa ? 'enable' : 'disable']();
    if (mapa) map.removeLayer(ciudades);
    else { cerrarPaneles(); map.closePopup(); ciudades.addTo(map); baseSatelite(); if (!baseLimpia) { baseLimpia = true; guardadas.forEach(k => poner(k, true)); } }
    map.invalidateSize({ animate: false });
    map.fitBounds(mapa ? CHILE : VISTA, { animate: false });
    window.scrollTo(0, 0);
  }
  function ir(mapa) {
    if (mapa === raiz.classList.contains('enMapa')) return;
    try { history.pushState(null, '', mapa ? HASH : location.pathname + location.search); } catch (e) {}
    vista(mapa);
  }
  window.addEventListener('popstate', () => { const m = location.hash === HASH; if (m !== raiz.classList.contains('enMapa')) vista(m); });
  $('labTabMapa').onclick = () => ir(true);
  $('labTabLab').onclick = () => ir(false);
  $('labExplorar').onclick = () => $('labHerr').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  // Tarjetas y accesos: data-abre lleva el id del botón original
  document.querySelectorAll('.lab [data-abre]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation(); $('labCapMenu').hidden = true; $('labCap').setAttribute('aria-expanded', 'false');
    ir(true); prepararHerramienta(); $(b.dataset.abre).click();
  }));
  $('labCap').onclick = e => { e.stopPropagation(); const m = $('labCapMenu'); m.hidden = !m.hidden; $('labCap').setAttribute('aria-expanded', String(!m.hidden)); };
  document.addEventListener('click', () => { $('labCapMenu').hidden = true; $('labCap').setAttribute('aria-expanded', 'false'); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('labCapMenu').hidden) { $('labCapMenu').hidden = true; $('labCap').setAttribute('aria-expanded', 'false'); $('labCap').focus(); } });
  $('labCapas').onclick = () => $('labCapas').setAttribute('aria-expanded', String($('layerBox').classList.toggle('labVer')));
  // «Actualizar» del mapa: el mismo botón de siempre, con su estado
  const act = $('btnRefresh'), actLab = $('labActualizar');
  actLab.onclick = () => act.click();
  const espejo = () => { actLab.disabled = act.disabled; actLab.querySelector('span').textContent = act.textContent; };
  new MutationObserver(espejo).observe(act, { childList: true, characterData: true, subtree: true, attributes: true }); espejo();
  // Pie: estaciones y hora de los datos, más la corrida y validez de las capas encendidas
  const pie = () => {
    const t = [$('hdrSub').textContent];
    const iso = $('isoInfo'); if (iso && $('chk_iso').checked) { const m = /GFS.*?UTC.*?UTC/.exec(iso.textContent); if (m) t.push('Isobaras ' + m[0]); }
    const ff = document.querySelector('.ff-panel .uv-estado'); if (ff && $('chk_frentes_ff').checked && /Válido/.test(ff.textContent)) { const c = /corrida ([^.]*?UTC)/.exec(document.querySelector('.ff-fuente').textContent); t.push('Frentes IA FrontFinder sobre ECMWF IFS (prueba sin validar)' + (c ? ', corrida ' + c[1] : '') + ', ' + ff.textContent.split(' · ')[0].replace('Válido', 'válidos')); }
    const s = t.filter(Boolean).join(' · '); if ($('labPie').textContent !== s) $('labPie').textContent = s;
  };
  setInterval(pie, 3000); setTimeout(pie, 800);
  const enlace = new URLSearchParams(location.search).get('caso') !== null;   // ?caso= abre directo la ficha SAR en el mapa
  if (enlace) { baseLimpia = false; raiz.classList.add('enMapa'); raiz.classList.remove('enLab'); $('labTabMapa').setAttribute('aria-current', ''); $('labTabLab').removeAttribute('aria-current'); map.invalidateSize({ animate: false }); }
  else { baseSatelite(); guardadas.forEach(k => poner(k, true)); vista(location.hash === HASH); }
})();
