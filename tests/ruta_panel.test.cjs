const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const m = require('../build/ruta_panel.js');
const av = (tipo, desde, hasta) => ({ a: { tipo }, desde, hasta });

test('una marejada probable queda cubierta solo por un aviso oficial de marejadas en las mismas millas', () => {
  const of = [av('Aviso de marejadas', 84, 250), av('Aviso meteorológico', 0, 112)], p = (tipo, desde, hasta) => ({ tipo, desde, hasta });
  assert.equal(m.rutaProbableCubierta(p('m', 84, 168), of, 7), true);
  assert.equal(m.rutaProbableCubierta(p('m', 0, 77), of, 7), false);
  assert.equal(m.rutaProbableCubierta(p('v', 90, 100), of, 7), false);
  assert.equal(m.rutaProbableCubierta(p('m', 90, 100), [of[1]], 7), false);
});
test('milla a una hora dada, con estadía en puerto', () => {
  const t = h => new Date(Date.UTC(2026, 11, 29, h)), M = [{ mn: 0, eta: t(0) }, { mn: 50, eta: t(5) }, { mn: 50, eta: t(9) }, { mn: 100, eta: t(14) }];
  assert.equal(m.rutaMillaEn(M, t(2).getTime()), 20);
  assert.equal(m.rutaMillaEn(M, t(7).getTime()), 50);
  assert.equal(m.rutaMillaEn(M, t(10).getTime()), 60);
  assert.equal(m.rutaMillaEn(M, t(20).getTime()), null);
});
test('extremos: ignora los puntos sin datos', () => {
  assert.deepEqual(m.rutaExtremos([{ viento: null, ola: 1, vis: 9000 }, { viento: 12, ola: 3.1, vis: null }, { viento: 24, ola: 3.1, vis: 3000 }]), { viento: 2, ola: 1, vis: 2 });
  assert.deepEqual(m.rutaExtremos([{ viento: null, ola: null, vis: null }]), { viento: null, ola: null, vis: null });
});
test('estado del mar según la escala de la Armada', () => {
  assert.equal([0.4, 0.5, 1.25, 2.5, 4, null].map(m.rutaMar).join(), 'rizada,marejadilla,marejada,gruesa,muy gruesa,');
});
test('el panel se crea solo en rutas.html y va antes que ruta.js', () => {
  const ruta = fs.readFileSync(path.join(__dirname, '../build/ruta.js'), 'utf8'), py = fs.readFileSync(path.join(__dirname, '../scripts/construir_index.py'), 'utf8');
  assert.match(ruta, /pagina = cls\.contains\('soloRuta'\) && !cls\.contains\('soloSAR'\)/);
  assert.match(ruta, /if \(pagina\) panel = crearPanelRuta\(/);
  assert.ok(py.indexOf('leer(B / "ruta_panel.js", "").split') < py.indexOf('leer(B / "ruta.js", ""))'));
});
test('rutas.html parte desde cero: sin ruta guardada, sin capas y sin marcar en el mapa', () => {
  const ruta = fs.readFileSync(path.join(__dirname, '../build/ruta.js'), 'utf8'), pl = fs.readFileSync(path.join(__dirname, '../build/plantilla.html'), 'utf8');
  assert.match(ruta, /const g = pagina \? null : JSON\.parse\(localStorage\.getItem\('meteoia_ruta'\)/);
  assert.match(ruta, /const guardar = \(\) => \{ if \(pagina\) return;/);
  assert.match(ruta, /if \(!pagina && tipo === 'coord' && sinMarcar !== true\) modoMarcar\(true\)/);
  assert.match(pl, /function addLayerRow\([^)]*\) \{\s*if \(RUTA_PANEL\) on = false;/);
});
test('carriles: los avisos que se superponen no comparten fila', () => {
  assert.deepEqual(m.rutaCarriles([{ a: 0, b: 112 }, { a: 84, b: 250 }, { a: 119, b: 250 }]), [0, 1, 0]);
  assert.deepEqual(m.rutaCarriles([]), []);
});
test('la curva pasa por los puntos y no sobrepasa los valores calculados', () => {
  const p = [[0, 10], [10, 30], [20, 30], [30, 5], [40, 5]], n = m.rutaCurva(p).match(/-?[\d.]+/g).map(Number), ys = n.filter((_, i) => i % 2);
  assert.ok(Math.max(...ys) <= 30 && Math.min(...ys) >= 5); assert.equal(m.rutaCurva([]), ''); assert.equal(m.rutaCurva([[1, 2]]), 'M1.0 2.0');
});
