// ============================ Rutas: validación de entradas y cobertura ============================
// Funciones puras que usa build/ruta.js. Regla general: un dato inválido se rechaza y se avisa; nunca se reemplaza en silencio.
const RUTA_VEL_MIN = 0.5, RUTA_VEL_MAX = 60;   // kt; el máximo es un límite de digitación, no una norma
const rutaNumero = t => { const s = String(t == null ? '' : t).trim().replace(',', '.'); return /^[+-]?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN; };
function rutaVelocidad(t) {
  const v = rutaNumero(t);
  if (!isFinite(v)) return { error: String(t == null ? '' : t).trim() ? 'La velocidad debe ser un número.' : 'Falta la velocidad.' };
  if (v < RUTA_VEL_MIN || v > RUTA_VEL_MAX) return { error: `La velocidad debe estar entre ${String(RUTA_VEL_MIN).replace('.', ',')} y ${RUTA_VEL_MAX} kt.` };
  return { v };
}
// Pares del semáforo: viento y ola empeoran al subir; la visibilidad, al bajar.
const RUTA_PARES = [['vientoA', 'vientoR', 1, 'viento'], ['olaA', 'olaR', 1, 'ola'], ['visA', 'visR', -1, 'visibilidad']];
function rutaParError(a, r, s, nom) {
  if (![a, r].every(x => typeof x === 'number' && isFinite(x) && x > 0)) return `Los umbrales de ${nom} deben ser números mayores que cero.`;
  if (s * a >= s * r) return s > 0 ? `El amarillo de ${nom} debe ser menor que el rojo.` : `El amarillo de ${nom} debe ser mayor que el rojo.`;
  return null;
}
function rutaUmbralError(umb, k, texto) {
  const p = RUTA_PARES.find(x => x[0] === k || x[1] === k), u = { ...umb, [k]: rutaNumero(texto) };
  return p ? rutaParError(u[p[0]], u[p[1]], p[2], p[3]) : 'Umbral desconocido.';
}
// Umbrales guardados en el navegador: cada par inválido vuelve a su valor inicial.
function rutaUmbralesValidos(g, base) {
  const u = { ...base }; if (!g || typeof g !== 'object') return u;
  for (const [a, r, s, n] of RUTA_PARES) { const x = g[a] == null ? base[a] : g[a], y = g[r] == null ? base[r] : g[r]; if (!rutaParError(x, y, s, n)) { u[a] = x; u[r] = y; } }
  return u;
}
// Puntos de la ruta que una alerta preventiva alcanza a evaluar: con una zona a menos de 0,3° y datos para la fecha de paso.
const rutaCercaZona = (z, p) => (z.puntos || []).some(([la, lo]) => Math.abs(la - p[0]) < 0.3 && Math.abs(lo - p[1]) < 0.3 / Math.cos(p[0] * Math.PI / 180));
function rutaCobertura(muestras, d, fechaDe) {
  const M = muestras.filter(s => !s.tierra); if (!d || !Array.isArray(d.zonas)) return { hay: false, n: 0, total: M.length };
  return { hay: true, total: M.length, n: M.filter(s => { const f = fechaDe(s.eta); return d.zonas.some(z => (z.celdas || []).some(c => c.fecha === f && c.plazos !== 0) && rutaCercaZona(z, s.p)); }).length };
}
function rutaTextoCobertura(c) {
  const T = [['v', 'viento'], ['m', 'marejadas']], L = [];
  if (T.every(([k]) => c[k].hay && !c[k].n)) return ['Sin cobertura para evaluar alertas preventivas en esta ruta y fechas.'];
  for (const [k, n] of T) {
    if (!c[k].hay) L.push(`No se pudieron leer las alertas de ${n}: quedan sin evaluar.`);
    else if (!c[k].n) L.push(`Sin cobertura para evaluar alertas de ${n} en esta ruta y fechas.`);
    else if (c[k].n < c[k].total) L.push(`Alertas de ${n} evaluadas en ${c[k].n} de ${c[k].total} puntos.`);
  }
  return L;
}
if (typeof module !== 'undefined') module.exports = { rutaNumero, rutaVelocidad, rutaUmbralError, rutaUmbralesValidos, rutaCobertura, rutaTextoCobertura };
