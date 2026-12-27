const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const leer = f => fs.readFileSync(path.join(root, f), 'utf8');

// Las dos listas de bahías viven en Python; se leen con una expresión regular en vez de
// ejecutarlas, que es lo que ya hacen las otras pruebas del repositorio con los scripts.
function bahiasEval() {
  const s = leer('scripts/evaluacion_ia.py');
  const bloque = /^BAHIAS = \[([\s\S]*?)^\]/m.exec(s)[1];
  return [...bloque.matchAll(/\{"id": "([^"]+)", "nombre": "([^"]+)", "wrf": "([^"]+)", "prof": "([^"]+)", "est": "([^"]+)"/g)]
    .map(m => ({ id: m[1], nombre: m[2], wrf: m[3], prof: m[4], est: m[5] }));
}
function bahiasBorrador() {
  const s = leer('scripts/entradas_borrador.py');
  const bloque = /^BAHIAS = \[(?:.*?)\n([\s\S]*?)^\]/m.exec(s)[1];
  return [...bloque.matchAll(/\("([^"]+)", "([^"]+)", "([^"]+)", \((-?[\d.]+), (-?[\d.]+)\)\)/g)]
    .map(m => ({ prof: m[1], nombre: m[2], wrf: m[3], lat: +m[4], lon: +m[5] }));
}

const NUEVAS = ['Constitución', 'Lirquén', 'Coronel', 'Lota', 'Lebu'];

test('las cinco bahías de Constitución a Corral están en las dos listas', () => {
  const ev = bahiasEval(), bo = bahiasBorrador();
  for (const n of NUEVAS) {
    assert.ok(ev.find(b => b.nombre === n), `${n} falta en evaluacion_ia.py`);
    assert.ok(bo.find(b => b.nombre === n), `${n} falta en entradas_borrador.py`);
  }
  assert.equal(ev.length, 13);
  assert.equal(bo.length, 13);
});

test('las dos listas coinciden en código de bahía y punto del WRF', () => {
  const ev = bahiasEval(), bo = bahiasBorrador();
  for (const b of bo) {
    const e = ev.find(x => x.prof === b.prof);
    assert.ok(e, `${b.nombre} está en el borrador y no en la evaluación`);
    assert.equal(e.wrf, b.wrf, `${b.nombre}: el punto del WRF no coincide entre las dos listas`);
    assert.equal(e.nombre, b.nombre);
  }
  assert.equal(ev.length, bo.length, 'las dos listas tienen las mismas bahías');
});

test('los identificadores y los códigos no se repiten', () => {
  const ev = bahiasEval();
  for (const k of ['id', 'prof', 'wrf', 'est']) {
    const vals = ev.map(b => b[k]);
    assert.equal(new Set(vals).size, vals.length, `hay ${k} repetidos: ${vals.join(', ')}`);
  }
});

test('el mapa conoce todas las bahías del borrador', () => {
  const html = leer('build/plantilla_wrfia.html');
  const bloque = /const BAHIAS = \{([\s\S]*?)\};/.exec(html)[1];
  const enMapa = new Map([...bloque.matchAll(/(\w+): \{ pos: \[(-?[\d.]+), (-?[\d.]+)\], id: '(\w+)'/g)]
    .map(m => [m[1], { lat: +m[2], lon: +m[3], id: m[4] }]));
  const ev = bahiasEval();
  for (const b of ev) {
    const m = enMapa.get(b.prof);
    assert.ok(m, `${b.nombre} no tiene punto en el mapa de la página`);
    assert.equal(m.id, b.id, `${b.nombre}: el identificador del mapa no coincide con el de la evaluación`);
  }
  assert.equal(enMapa.size, ev.length);
});

test('el punto del mapa cae cerca del que usa el borrador', () => {
  const html = leer('build/plantilla_wrfia.html');
  const bloque = /const BAHIAS = \{([\s\S]*?)\};/.exec(html)[1];
  const enMapa = new Map([...bloque.matchAll(/(\w+): \{ pos: \[(-?[\d.]+), (-?[\d.]+)\]/g)]
    .map(m => [m[1], [+m[2], +m[3]]]));
  for (const b of bahiasBorrador()) {
    const [la, lo] = enMapa.get(b.prof);
    const km = Math.hypot((la - b.lat) * 111.19, (lo - b.lon) * 111.19 * Math.cos(la * Math.PI / 180));
    assert.ok(km < 3, `${b.nombre}: el punto del mapa está a ${km.toFixed(1)} km del punto del borrador`);
  }
});

test('la página separa las etiquetas en vez de depender de ajustes a mano', () => {
  const html = leer('build/plantilla_wrfia.html');
  assert.match(html, /function separarEtiquetas\(\)/);
  assert.match(html, /requestAnimationFrame\(separarEtiquetas\)/, 'se recalcula tras dibujar');
  assert.match(html, /map\.on\('zoomend moveend'/, 'y al mover o acercar el mapa');
  assert.match(html, /addEventListener\('resize'/, 'y al cambiar el tamaño de la ventana');
  // El desplazamiento se compone con el translate que centra la etiqueta; un margin no la mueve.
  assert.match(html, /translate\(-50%,-50%\) translateY\(/);
  // Con separación automática, las cuatro bahías del Biobío ya no llevan dy escrito a mano.
  const bloque = /const BAHIAS = \{([\s\S]*?)\};/.exec(html)[1];
  for (const n of ['lirquen', 'talcahuano', 'coronel', 'lota', 'lebu', 'constitucion']) {
    const e = new RegExp(`${n}: \\{[^}]*\\}`).exec(bloque)[0];
    assert.doesNotMatch(e, /dy:/, `${n} no debería necesitar un desplazamiento a mano`);
  }
});

test('el resumen declara si la bahía tiene boletín oficial y cuántos hay archivados', () => {
  const py = leer('scripts/evaluacion_ia.py');
  assert.match(py, /boletin_oficial=emite\.get\(b\["prof"\]\)/);
  assert.match(py, /boletines_archivados=len\(prof\.get\(b\["prof"\], \[\]\)\)/);
  // "emite" sale del pliego vigente, no del archivo: una bahía recién agregada no tiene
  // historia archivada y no por eso deja de tener boletín.
  assert.match(py, /vigentes = \{it\.get\("codigo"\)[^\n]*pronosticos\.json/);
  assert.match(py, /b\["prof"\] in vigentes if vigentes else None/);

  const html = leer('build/plantilla_wrfia.html');
  assert.match(html, /boletin_oficial === false/, 'la página distingue "no hay boletín"');
  assert.match(html, /!conOficial\.boletines_archivados/, 'de "todavía no hay historia"');
  assert.match(html, /Bahía recién incorporada/);
  assert.match(html, /la Armada no emite boletín para esta bahía/);
});
