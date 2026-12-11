// Capa de tipo de hielo OSI SAF (build/hielo_tipo.js) con Leaflet y DOM mínimos simulados.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');

function elemento() {
  const e = { hidden: false, textContent: '', innerHTML: '', className: '', hijos: [], attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; }, appendChild(h) { this.hijos.push(h); return h; } };
  const sel = {};
  e.querySelector = s => (sel[s] = sel[s] || elemento());
  return e;
}

function entorno(datos) {
  const capas = [], eventos = {};
  const grupo = { on: (n, f) => { eventos[n] = f; }, clearLayers: () => { capas.length = 0; } };
  const map = { panes: {}, getPane(n) { return this.panes[n]; }, createPane(n) { return (this.panes[n] = { style: {} }); },
    hasLayer: () => true, closePopup() {} };
  const L = {
    layerGroup: () => grupo,
    DomEvent: { disableClickPropagation() {}, disableScrollPropagation() {} },
    geoJSON: (fc, op) => { const feats = fc.features.map(f => ({ f, estilo: op.style(f), popup: null }));
      feats.forEach(x => op.onEachFeature(x.f, { bindPopup: h => { x.popup = h; } }));
      return { addTo: () => capas.push({ op, feats }) }; }
  };
  const ctx = { document: { createElement: elemento }, AbortSignal: { timeout: () => null }, Date, String, Math,
    fetch: async () => ({ ok: !!datos, status: datos ? 200 : 404, json: async () => datos }) };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'build/hielo_tipo.js'), 'utf8'), ctx);
  const cont = elemento();
  ctx.crearCapaHieloTipo(L, map, s => String(s).replace(/</g, '&lt;'), cont);
  return { panel: cont.hijos[0], capas, eventos, map };
}

const base = (resumen, clases) => ({
  version: 1, fecha: '2026-07-15', generado: '2026-07-15T18:20Z', fuente: 'EUMETSAT OSI SAF · Global Sea Ice Type (OSI-403-d)',
  url_fuente: 'https://thredds.met.no/x.nc', licencia: 'CC BY 4.0', cita: 'cita', resolucion_km: 10, area: [-120, -70, -53, -50],
  clases: [{ id: 'fy', nombre: 'Primer año', color: '#ffff00' }, { id: 'my', nombre: 'Multianual', color: '#c80000' }, { id: 'amb', nombre: 'Ambiguo (no clasificado)', color: '#9aa4ad' }],
  zonas: { type: 'FeatureCollection', features: clases.map(c => ({ type: 'Feature', properties: { clase: c, nombre: c, color: '#fff' }, geometry: null })) },
  resumen
});
const espera = () => new Promise(r => setTimeout(r, 0));

test('invierno: dibuja las clases, rotula la estimación y no muestra el aviso de temporada', async () => {
  const e = entorno(base({ celdas_hielo: 100, primer_ano_pct: 85.2, multianual_pct: 8.3, ambiguo_pct: 6.5, ambiguo_estacion_pct: 0, primer_ano_impuesto_pct: 0, temporada_ambigua: false }, ['fy', 'my', 'amb']));
  assert.equal(e.map.panes.hieloTipoPane.style.zIndex, 331);
  e.eventos.add(); await espera(); await espera();
  assert.equal(e.panel.hidden, false);
  assert.match(e.panel.innerHTML, /no reemplaza la carta de hielo oficial/);
  assert.match(e.panel.querySelector('.uv-estado').textContent, /^Campo del /);
  assert.equal(e.panel.querySelector('.hielo-aviso').hidden, true);
  assert.equal(e.panel.querySelector('.hielo-res').textContent, 'Del hielo en el área: primer año 85,2 %, multianual 8,3 %, ambiguo 6,5 %.');
  const feats = e.capas[0].feats;
  assert.equal(feats.length, 3);
  assert.equal(feats.find(x => x.f.properties.clase === 'amb').estilo.dashArray, '3 3');
  assert.match(feats[0].popup, /estimación automática/);
  assert.match(e.panel.querySelector('.hielo-fuente').innerHTML, /CC BY 4\.0/);
  assert.match(e.panel.querySelector('.hielo-fuente').innerHTML, /10 km/);
  e.eventos.remove(); assert.equal(e.panel.hidden, true);
});

test('temporada de fusión: avisa que todo el hielo es ambiguo', async () => {
  const e = entorno(base({ celdas_hielo: 100, primer_ano_pct: 0, multianual_pct: 0, ambiguo_pct: 100, ambiguo_estacion_pct: 100, primer_ano_impuesto_pct: 0, temporada_ambigua: true }, ['amb']));
  e.eventos.add(); await espera(); await espera();
  const aviso = e.panel.querySelector('.hielo-aviso');
  assert.equal(aviso.hidden, false);
  assert.match(aviso.textContent, /septiembre y febrero/);
});

test('sin archivo: explica que aún no hay análisis', async () => {
  const e = entorno(null);
  e.eventos.add(); await espera(); await espera();
  assert.match(e.panel.querySelector('.uv-estado').textContent, /Aún no hay un análisis/);
  assert.equal(e.capas.length, 0);
});

test('la capa vive solo en Desarrollo, es excluyente con los otros campos y tiene su paso en el flujo', () => {
  const plantilla = fs.readFileSync(path.join(root, 'build/plantilla.html'), 'utf8');
  assert.match(plantilla, /addLayerRow\(box, 'hielo_tipo', 'Tipo de hielo \(estimación, OSI SAF\)'.*false,/);
  assert.match(plantilla, /CAMPOS_COLOR = \['ecmwf', 'ww3', 'sst', 'hielo', 'hielo_tipo'\]/);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'build/plantilla_v2.html'), 'utf8'), /HIELO_TIPO_JS/);
  const wf = fs.readFileSync(path.join(root, '.github/workflows/actualizar.yml'), 'utf8');
  assert.equal((wf.match(/for f in [^\n]*hielo_tipo\.json/g) || []).length, 2);
  assert.match(wf, /python scripts\/hielo_tipo\.py/);
});
