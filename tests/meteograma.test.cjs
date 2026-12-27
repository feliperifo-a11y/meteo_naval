const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const fuente = fs.readFileSync(path.join(root, 'build/meteograma.js'), 'utf8');
const contexto = { window: {}, fetch: async () => ({ ok: false }), Date };
vm.runInNewContext(fuente, contexto);
const MG = contexto.window.Meteograma;

// Serie de prueba: dos días, con lluvia y viento del SSO, en la vertical de Valparaíso.
const horas = 49;
const serie = (f) => Array.from({ length: horas }, (_, i) => f(i));
const datos = {
  nombre: 'Bahía de prueba', resolucion: '3 km', modelo: 'WRF 4.8.1 · ARW',
  condiciones_iniciales: 'NOAA GFS 0,25°', punto: { lat: -33.0026, lon: -71.6261 },
  inicio_utc: '2026-12-25 00:00:00', huso: 'UTC', n: horas, paso_h: 1,
  serie: {
    temp: serie(i => 15 + 5 * Math.sin(i / 24 * 2 * Math.PI)),
    viento: serie(i => 10 + (i % 7)),
    racha: serie(i => 14 + (i % 7)),
    dir: serie(() => 194),
    precip: serie(i => (i === 10 ? 3.2 : 0)),
    nube_baja: serie(i => (i < 12 ? 80 : 0)),
    nube_media: serie(() => 0),
    nube_alta: serie(i => (i % 3 ? 100 : 0)),
  },
};

test('otro sitio puede leer los datos desde meteoia con Meteograma.base', () => {
  assert.equal(MG.base, '', 'por omisión las rutas son relativas');
  assert.match(fuente, /function raiz\(\)/);
  // las dos lecturas de datos pasan por la raíz
  assert.equal((fuente.match(/fetch\(raiz\(\) \+ 'data\/horario\//g) || []).length, 2);
  assert.doesNotMatch(fuente, /fetch\('data\/horario\//, 'ninguna ruta se salta la raíz');
});

test('la clave de archivo quita tildes, espacios y signos', () => {
  assert.equal(MG.clave('Valparaíso'), 'valparaiso');
  assert.equal(MG.clave('Juan Fernández'), 'juan_fernandez');
  assert.equal(MG.clave('Base O’Higgins'), 'base_o_higgins');
  assert.equal(MG.clave(''), '');
});

test('dibuja el meteograma completo y avisa cuando no hay serie', () => {
  const svg = MG.dibujar(datos, Date.UTC(2026, 11, 25, 18));
  assert.match(svg, /^<svg class="mg" viewBox="0 0 360 \d+"/);
  assert.match(svg, /<\/svg>$/);
  assert.equal((svg.match(/<svg/g) || []).length, 1, 'un solo elemento svg');
  // los cuatro paneles
  assert.match(svg, /class="mg-dia"/, 'nombres de día');
  assert.match(svg, /stroke="#ffb46b"/, 'curva de temperatura');
  assert.match(svg, /fill="#dbe8f5"/, 'nubosidad');
  assert.match(svg, /fill="#4aa3ff"/, 'barras de precipitación');
  assert.match(svg, /stroke="#2f8cff"/, 'curva de viento');
  assert.match(svg, /class="mg-ejeX"/, 'eje de horas');

  const vacio = MG.dibujar({ nombre: 'x', n: 0, serie: {} }, Date.now());
  assert.match(vacio, /no trae serie horaria/);
  assert.doesNotMatch(vacio, /<svg/);
});

test('la flecha apunta hacia donde sopla el viento, como en el resto del sitio', () => {
  // El modelo entrega la dirección de procedencia; la flecha del sitio gira 180°.
  const svg = MG.dibujar(datos, Date.UTC(2026, 11, 25, 18));
  assert.match(svg, /rotate\(14\)/, 'viento del 194 (SSO) dibujado hacia el 14 (NNE)');
  assert.doesNotMatch(svg, /rotate\(194\)/);
});

test('el eje va en hora de Chile aunque la serie venga en UTC', () => {
  // La corrida parte a las 00 UTC del 25, que en Chile continental es el 24 a las 21:
  // el primer cambio de día cae a las 3 horas, no a las 24.
  const svg = MG.dibujar(datos, Date.UTC(2026, 11, 25, 18));
  const cortes = [...svg.matchAll(/<line x1="([\d.]+)" y1="0"/g)].map(m => Number(m[1]));
  assert.equal(cortes.length, 2, 'dos cambios de día en 49 horas');
  const px = (360 - 26 - 6) / 48;
  assert.ok(Math.abs(cortes[0] - (26 + 3 * px)) < 0.6,
    `el día cambia en la hora 3 (x≈${(26 + 3 * px).toFixed(1)}), no en la 24; salió ${cortes[0]}`);
  assert.ok(Math.abs(cortes[1] - cortes[0] - 24 * px) < 0.6, 'el segundo corte va 24 h después');
  assert.match(svg, />vie 25\/12</);
  assert.match(svg, /class="mg-dia fin">sáb 26\/12</, 'el fin de semana se marca aparte');
  // el tramo del 24 son tres horas: no caben las letras y se deja sin rótulo
  assert.doesNotMatch(svg, />jue 24\/12</);
});

test('sin precipitación el panel se achica y lo dice', () => {
  const seco = JSON.parse(JSON.stringify(datos));
  seco.serie.precip = serie(() => 0);
  const svgSeco = MG.dibujar(seco, Date.UTC(2026, 11, 25, 18));
  const svgMojado = MG.dibujar(datos, Date.UTC(2026, 11, 25, 18));
  const alto = s => Number(/viewBox="0 0 360 (\d+)"/.exec(s)[1]);
  assert.match(svgSeco, /sin precipitación/);
  assert(alto(svgSeco) < alto(svgMojado), 'el meteograma seco es más bajo');
  assert.doesNotMatch(svgSeco, /fill="#4aa3ff"/, 'sin barras de lluvia');
});

test('sombrea la noche y no el día', () => {
  const svg = MG.dibujar(datos, Date.UTC(2026, 11, 25, 18));
  const franjas = svg.match(/fill="#00040a"/g) || [];
  // 25 y 26 de diciembre en Valparaíso: noche inicial más dos noches completas
  assert(franjas.length >= 2 && franjas.length <= 4, `franjas de noche: ${franjas.length}`);
});

test('el pie declara modelo, corrida, punto y huso', () => {
  const pie = MG.pie(datos);
  assert.match(pie, /WRF 3 km/);
  assert.match(pie, /2026-12-25 00 UTC/);
  assert.match(pie, /NOAA GFS 0,25°/);
  assert.match(pie, /33\.00° S 71\.63° O/);
  assert.match(pie, /hora de Chile continental/);
});

test('el meteograma vive en la página WRF + IA y el workflow exporta la serie', () => {
  const wrfia = fs.readFileSync(path.join(root, 'build/plantilla_wrfia.html'), 'utf8');
  assert.match(wrfia, /\/\*METEOGRAMA\*\//, 'hueco para el módulo en la plantilla');
  assert.match(wrfia, /id="mgCard"/);
  assert.match(wrfia, /pintarMeteograma\(b\)/, 'se llama al pintar el panel de la bahía');

  // y no en la página de pronósticos WRF, que no lo inyecta
  const ia = fs.readFileSync(path.join(root, 'build/plantilla_ia.html'), 'utf8');
  assert.doesNotMatch(ia, /METEOGRAMA|mgCard/);

  const constructor = fs.readFileSync(path.join(root, 'scripts/construir_index.py'), 'utf8');
  const linea = constructor.split('\n').find(l => l.includes('/*METEOGRAMA*/'));
  assert.ok(linea, 'el constructor reemplaza el hueco');
  assert.match(constructor, /html_wrfia = [\s\S]*?\/\*METEOGRAMA\*\//,
    'se inyecta al armar wrfia.html');
  assert.match(constructor, /leer\(B \/ "meteograma\.js", ""\) \+ leer\(B \/ "i18n\.js", ""\)/,
    'entra en el hash de versión para que el service worker renueve la caché');

  const flujo = fs.readFileSync(path.join(root, '.github/workflows/actualizar.yml'), 'utf8');
  assert.match(flujo, /python scripts\/exportar_horario\.py/);
  // trombasmarinas.cl carga este módulo desde aquí: si deja de publicarse, allá
  // desaparece el meteograma sin que nada en este repositorio falle.
  assert.match(flujo, /cp build\/meteograma\.js _site\/assets\/meteograma\.js/);

  const salida = path.join(root, 'wrfia.html');
  if (fs.existsSync(salida)) {
    const html = fs.readFileSync(salida, 'utf8');
    assert.doesNotMatch(html, /\/\*METEOGRAMA\*\//, 'el hueco quedó reemplazado al construir');
    assert.match(html, /global\.Meteograma = \{/, 'el módulo quedó incrustado en la página');
  }
});
