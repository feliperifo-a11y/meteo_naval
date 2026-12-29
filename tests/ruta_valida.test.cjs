const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const m = require('../build/ruta_valida.js');
const B = { vientoA: 22, vientoR: 34, olaA: 2.5, olaR: 4, visA: 2, visR: 0.5 };

test('la velocidad inválida se rechaza y no se reemplaza', () => {
  for (const t of ['0', '-5', '', 'abc', '12x', '999', '0,4', '60,1', null, '1e1']) assert.ok(m.rutaVelocidad(t).error, String(t));
  assert.equal(m.rutaVelocidad('12,5').v, 12.5); assert.equal(m.rutaVelocidad(' 0.5 ').v, 0.5); assert.equal(m.rutaVelocidad('60').v, 60);
});
test('umbrales: orden según la variable, sin iguales, negativos ni texto', () => {
  assert.match(m.rutaUmbralError(B, 'vientoA', '40'), /menor que el rojo/); assert.ok(m.rutaUmbralError(B, 'vientoA', '34')); assert.ok(m.rutaUmbralError(B, 'vientoA', '-3')); assert.ok(m.rutaUmbralError(B, 'olaR', '2,5')); assert.ok(m.rutaUmbralError(B, 'olaR', '4m'));
  assert.match(m.rutaUmbralError(B, 'visA', '0,4'), /mayor que el rojo/); assert.equal(m.rutaUmbralError(B, 'visA', '3'), null); assert.equal(m.rutaUmbralError(B, 'vientoA', '20'), null);
});
test('umbrales guardados: el par inválido vuelve al inicial y el válido se respeta', () => {
  assert.deepEqual(m.rutaUmbralesValidos({ vientoA: 40, vientoR: 34, olaA: 2, olaR: 3 }, B), { ...B, olaA: 2, olaR: 3 });
  assert.deepEqual(m.rutaUmbralesValidos(null, B), B);
});
test('cobertura de alertas por zona y fecha', () => {
  const z = { zonas: [{ puntos: [[-33, -72]], celdas: [{ fecha: 'd1', plazos: 8 }, { fecha: 'd2', plazos: 0 }] }] }, s = (la, eta, tierra) => ({ p: [la, -72], eta, tierra }), f = x => x;
  const c = m.rutaCobertura([s(-33, 'd1'), s(-33, 'd2'), s(-33, 'd9'), s(-40, 'd1'), s(-33, 'd1', true)], z, f);
  assert.deepEqual(c, { hay: true, total: 4, n: 1 }); assert.deepEqual(m.rutaCobertura([s(-33, 'd1')], null, f), { hay: false, n: 0, total: 1 });
  const nula = { hay: true, n: 0, total: 4 }, toda = { hay: true, n: 4, total: 4 };
  assert.deepEqual(m.rutaTextoCobertura({ v: nula, m: nula }), ['Sin cobertura para evaluar alertas preventivas en esta ruta y fechas.']);
  assert.deepEqual(m.rutaTextoCobertura({ v: toda, m: toda }), []); assert.match(m.rutaTextoCobertura({ v: c, m: toda })[0], /1 de 4 puntos/); assert.match(m.rutaTextoCobertura({ v: { hay: false, n: 0, total: 4 }, m: toda })[0], /No se pudieron leer/);
});
test('coordenadas: minutos y segundos menores que 60 (Rutas y Caso SAR)', () => {
  const x = vm.createContext({ console }); vm.runInContext(fs.readFileSync(path.join(__dirname, '../build/caso_sar.js'), 'utf8') + ';globalThis.x = { sarLeerCoord, sarCoordSexagesimalMala, sarDM };', x); const { sarLeerCoord: l, sarCoordSexagesimalMala: q, sarDM } = x.x;
  for (const t of ['32 61,0 S', '32 60 S', '33 01 61 S', '33 75']) assert.ok(Number.isNaN(l(t, true)), t);
  assert.equal(l('32 59,9 S', true).toFixed(4), '-32.9983'); assert.equal(l('-36.5', true), -36.5); assert.equal(l('36 30 15 S', true).toFixed(4), '-36.5042');
  assert.ok(q('32 61,0 S 71 50,0 W')); assert.ok(!q('33 01,5 S 71 38,0 W'));
  for (const v of [-32.99999, -33.0166, -71.9999]) assert.ok(Math.abs(l(sarDM(v, 'N', 'S'), false) - v) < 0.001);   // lo que escribe la página siempre se puede volver a leer
});
