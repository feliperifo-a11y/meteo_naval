// Costa detallada de la deriva (app/costa_chile.json) y pestaña Meteo del Caso SAR.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const raiz = path.join(__dirname, '..'), m = require(path.join(raiz, 'build', 'deriva_sar.js'));
const C = JSON.parse(fs.readFileSync(path.join(raiz, 'app', 'costa_chile.json'), 'utf8')), caso = fs.readFileSync(path.join(raiz, 'build', 'caso_sar.js'), 'utf8');
function decodificar(s) { const o = []; let i = 0, la = 0, lo = 0; while (i < s.length) { for (let k = 0; k < 2; k++) { let r = 0, h = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << h; h += 5; } while (b >= 32); const v = r & 1 ? ~(r >> 1) : r >> 1; if (k) lo += v; else la += v; } o.push([la / C.escala, lo / C.escala]); } return o; }

test('la costa detallada distingue agua y tierra en puntos conocidos', () => {
  const f = m.sarMascaraMosaico(C.anillos.map(decodificar), 800);
  for (const [n, la, lo] of [['bahía de Valparaíso', -33.02, -71.62], ['golfo de Penas', -47.3, -75.1], ['estrecho de Magallanes', -53.4, -70.7], ['bahía de Concepción', -36.66, -73.03]]) assert.equal(f(la, lo), false, n);
  for (const [n, la, lo] of [['Valparaíso', -33.06, -71.6], ['Punta Arenas', -53.16, -70.95], ['Rapa Nui', -27.12, -109.36], ['Robinson Crusoe', -33.64, -78.85], ['Santiago', -33.45, -70.66]]) assert.equal(f(la, lo), true, n);
});

test('la costa declara fuente y licencia, y se publica con la carpeta app', () => {
  assert.match(C.fuente, /GSHHG/); assert.equal(C.licencia, 'LGPL-3.0-or-later');
  for (const a of ['LEEME.txt', 'COPYING.txt', 'COPYING.LESSER.txt']) assert.ok(fs.existsSync(path.join(raiz, 'app', 'licencias_gshhg', a)), a);
  assert.match(caso, /pedirJson\('app\/costa_chile\.json'/);
});

test('la pestaña Meteo trae aviso, pronóstico, observaciones y evolución de 72 h', () => {
  for (const t of ['Pronóstico en la posición', 'Observaciones cercanas', 'Evolución meteorológica · Próximas 72 h', 'Fuentes y metodologías', 'Ver valores en tabla']) assert.ok(caso.includes(t), t);
});
