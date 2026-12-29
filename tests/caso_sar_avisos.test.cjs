const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../build/caso_sar.js'), 'utf8') + ';globalThis.f = sarAvisosEn;', ctx);
const cuadro = (n, s) => ({ type: 'Polygon', coordinates: [[[-80, s], [-72, s], [-72, n], [-80, n], [-80, s]]] });
const estado = z => ({ k: z.k });

test('entrega los avisos que cubren la posición y omite los lejanos y expirados', () => {
  const lista = ['V', 'P', 'X'].map(k => ({ a: { tipo: k, zonas: [{ k, geom: cuadro(-41, -47) }] } }));
  lista.push({ a: { tipo: 'lejos', zonas: [{ k: 'V', geom: cuadro(-20, -25) }] } });
  const r = ctx.f(-44, -76, lista, estado, 0);
  assert.equal(r.avisos.map(x => x.a.tipo).join(), 'V,P');
  assert.equal(r.sinZona.length, 0);
});
test('un aviso sin zona legible nunca se omite en silencio', () => {
  const r = ctx.f(-44, -76, [{ a: { tipo: 'Aviso de mal tiempo', zonas: [], revisar: true } }], estado, 0);
  assert.equal(r.avisos.length, 0);
  assert.equal(r.sinZona.map(a => a.tipo).join(), 'Aviso de mal tiempo');
});
