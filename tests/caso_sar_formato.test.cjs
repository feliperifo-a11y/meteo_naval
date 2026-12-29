const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const m = require('../build/sitrep_sar.js');
const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../build/caso_sar.js'), 'utf8') + ';globalThis.x = { sarMsChile, sarIsoChile, sarNivelMedio, sarTextoIncompleto, sarEstadoMar, SAR_MEDIOS_BASE };', ctx);
const { x } = ctx;

test('la hora escrita es de Chile, con cualquier zona del equipo y en verano o invierno', () => {
  assert.equal(new Date(x.sarMsChile('2026-12-28T11:00')).toISOString(), '2026-12-28T14:00:00.000Z');
  assert.equal(new Date(x.sarMsChile('2026-07-01T11:30')).toISOString(), '2026-07-01T15:30:00.000Z');
  assert.equal(x.sarIsoChile(Date.parse('2026-12-28T14:00:00Z')), '2026-12-28T11:00');
  assert.ok(Number.isNaN(x.sarMsChile('')));
});
test('cada medio informa su estado y la variable que lo restringe', () => {
  const M = Object.fromEntries(x.SAR_MEDIOS_BASE.map(q => [q.id, q])), b = { viento: 24, rafaga: 33, ola: 4.5, vis: 11300 };
  assert.deepEqual({ ...x.sarNivelMedio(M.opv, b) }, { k: 'lim', limita: 'ola, 4,5 m de 5,0' });
  assert.deepEqual({ ...x.sarNivelMedio(M.helo, b) }, { k: 'lim', limita: 'ráfaga, 33 kt de 40' });
  assert.equal(x.sarNivelMedio(M.lancha, b).k, 'no');
  assert.equal(x.sarNivelMedio(M.menor, { viento: null, rafaga: null, ola: null, vis: null }).k, 'sd');
});
test('marca los textos del Derrotero que perdieron un número', () => {
  assert.ok(x.sarTextoIncompleto('profundidades entre 15 y metros sobre fango'));
  assert.ok(x.sarTextoIncompleto('una profundidad de metros sobre fondo de arena'));
  assert.ok(!x.sarTextoIncompleto('en 22 metros de agua, a un par de metros'));
});
test('estado del mar según la escala de la Armada', () => {
  assert.equal([0.4, 1, 2, 3, 4.5].map(x.sarEstadoMar).join(), 'Rizada,Marejadilla,Marejada,Gruesa,Muy gruesa');
});
test('SITREP: sin fase no asume precedencia; indica simulación y falta de plan', () => {
  const b = { idioma: 'es', forma: 'completa', fecha: new Date('2026-12-29T15:00:00Z'), posicion: [-47, -75], sinPlan: true };
  assert.match(m.sarSitrep(b), /^PRECEDENCIA POR CONFIRMAR\n/); assert.match(m.sarSitrep(b), /F\. CENTRO COORDINADOR: NO INFORMADO/); assert.match(m.sarSitrep(b), /K\. ÁREA DE BÚSQUEDA: SIN PLAN DE BÚSQUEDA CONFIRMADO/);
  assert.match(m.sarSitrep({ ...b, sim: true, fase: 'detresfa' }), /^SIMULACIÓN, NO ES UN CASO REAL\nSOCORRO\n/);
});
