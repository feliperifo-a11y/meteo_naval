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

test('la trayectoria del dátum se detiene en el primer contacto con la costa', () => {
  const t = m.sarMascaraMosaico([[[-40, -73.3], [-33, -73.3], [-33, -70], [-40, -70]]], 800), tray = [[-36.5, -73.5], [-36.5, -73.4], [-36.5, -73.2], [-36.5, -73]];
  const c = m.sarContactoCosta(tray, [0, 1, 2, 3], t);
  assert.equal(c.tramo, 2); assert.ok(!t(...c.punto) && Math.abs(c.punto[1] + 73.3) < 0.006); assert.ok(Math.abs(c.horas - 1.5) < 0.05);
  assert.equal(m.sarContactoCosta(tray.slice(0, 2), [0, 1], t), null);
  assert.equal(m.sarContactoCosta([[-36.5, -72], [-36.5, -71]], [0, 1], t), null, 'si parte en tierra no se recorta: se advierte');
  assert.equal(m.sarContactoCosta(tray, [0, 1, 2, 3], null), null);
});

test('el SITREP dice cuándo la deriva llega a la costa', () => {
  const { sarSitrep } = require(path.join(raiz, 'build', 'sitrep_sar.js')), area = { tipo: 'circ', radio: 8, datum: [-46.8, -74.6], hora: new Date(Date.UTC(2026, 11, 29, 18)) };
  const d = { idioma: 'es', forma: 'completa', numero: 1, fase: 'detresfa', fecha: new Date(Date.UTC(2026, 11, 29, 18)), posicion: [-47.3, -75.1] };
  assert.match(sarSitrep({ ...d, area: { ...area, costa: new Date(Date.UTC(2026, 11, 29, 8)) } }), /LLEGA A LA COSTA 290800/); assert.doesNotMatch(sarSitrep({ ...d, area }), /LLEGA A LA COSTA/);
});

test('Caso SAR abre con los avisos apagados y sin el límite del puerto de Valparaíso', () => {
  const h = fs.readFileSync(path.join(raiz, 'build', 'plantilla.html'), 'utf8');
  assert.match(h, /addLayerRow\(box, 'av'[^\n]*!DEV && !SOLO_SAR, buildAvisos\)/); assert.match(h, /if \(!SOLO_SAR\) addLayerRow\(valpo,'valpo_limite'/);
  assert.match(h, /SOLO_SAR \? \{\} : \{ 'Límite Puerto Valparaíso/);
});
