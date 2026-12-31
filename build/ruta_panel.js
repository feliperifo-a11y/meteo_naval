// ============================ Panel de Rutas (solo rutas.html) ============================
// Presentación de la página pública de rutas: tarjetas de resumen arriba, mapa con la ruta en puntos, ficha con pestañas
// al costado y perfil de viento, ola y visibilidad abajo, todo sincronizado en un mismo punto de la ruta.
// No calcula pronósticos ni umbrales: usa lo que ya resolvió build/ruta.js, que lo crea solo en rutas.html.
// En la página Desarrollo la ficha de ruta sigue igual.

// Alerta preventiva de marejadas ya cubierta por un aviso oficial de marejadas a la misma hora y en las mismas millas.
// Solo se compara marejadas con marejadas: los avisos de viento no traen una categoría única en el nombre.
function rutaProbableCubierta(x, avisos, paso) {
  if (x.tipo !== 'm') return false;
  const tol = paso || 0;
  return avisos.some(v => /marejada/i.test(v.a.tipo) && v.desde <= x.desde + tol && v.hasta >= x.hasta - tol);
}
// Milla en que va la nave a una hora dada, interpolada entre los puntos de la ruta (considera estadías).
function rutaMillaEn(M, t) {
  for (let i = 0; i < M.length - 1; i++) {
    const a = M[i].eta.getTime(), b = M[i + 1].eta.getTime();
    if (t >= a && t <= b) return M[i].mn + (b > a ? (t - a) / (b - a) : 0) * (M[i + 1].mn - M[i].mn);
  }
  return null;
}
// Extremos de la ruta: índice del mayor viento, la mayor ola y la menor visibilidad (null si no hay datos).
function rutaExtremos(M) {
  const ex = (k, s) => M.reduce((b, q, i) => (q[k] == null ? b : b == null || s * q[k] > s * M[b][k] ? i : b), null);
  return { viento: ex('viento', 1), ola: ex('ola', 1), vis: ex('vis', -1) };
}
const rutaMar = h => (h == null ? '' : h < 0.5 ? 'rizada' : h < 1.25 ? 'marejadilla' : h < 2.5 ? 'marejada' : h < 4 ? 'gruesa' : h < 6 ? 'muy gruesa' : 'sobre 6 m');

// Días que abarca la ruta en hora de Chile: milla en que empieza y termina cada uno, con sus rótulos de más largo a más corto.
// loc: desfase de la hora de Chile respecto de UTC, en ms.
function rutaDias(P, loc) {
  const D = 864e5, t0 = P[0].eta.getTime(), t1 = P[P.length - 1].eta.getTime(), L = [], f = (d, o) => new Intl.DateTimeFormat('es-CL', { timeZone: 'UTC', ...o }).format(d).replace(/\./g, '');
  for (let k = Math.floor((t0 + loc) / D); k * D - loc < t1 || !L.length; k++) {
    const d = new Date(k * D), n = d.getUTCDate(), s = f(d, { weekday: 'long' });
    L.push({ a: L.length ? rutaMillaEn(P, k * D - loc) : 0, b: P[P.length - 1].mn, r: [`${s} ${n} de ${f(d, { month: 'long' })}`, `${s} ${n}`, `${s.slice(0, 3)} ${n}`, `${n}`].map(t => t.toUpperCase()) });
    if (L.length > 1) L[L.length - 2].b = L[L.length - 1].a;
  }
  return L;
}

// Reparte tramos [a, b] en carriles para que no se superpongan; devuelve el carril de cada uno.
function rutaCarriles(L) {
  const fin = [], car = L.map(() => 0);
  L.map((b, i) => [b, i]).sort((p, q) => p[0].a - q[0].a).forEach(([b, i]) => { let c = fin.findIndex(f => f <= b.a); if (c < 0) c = fin.length; fin[c] = b.b; car[i] = c; });
  return car;
}
// Puertos a la cuadra (al través, a 90° del rumbo): el punto de la ruta donde cada puerto queda más cerca.
// Devuelve milla, hora, distancia en mn y banda. No cuenta los de las primeras y últimas 5 mn, que son la salida y la entrada a puerto,
// ni las zonas de SITPORT que no son un puerto o bahía (sectores, canales, borde costero).
const RUTA_CUADRA_MN = 30, RUTA_NO_PUERTO = /^(Sector|Canal|Seno|Skyring|Primera Angostura|Boca)|Borde Costero/;
function rutaCuadras(M, puertos, max) {
  const out = [], tot = M[M.length - 1].mn, orilla = Math.min(5, tot * 0.05);
  for (const q of puertos) {
    if (RUTA_NO_PUERTO.test(q.n)) continue;
    let m = null; const cl = Math.cos(q.p[0] * Math.PI / 180), xy = p => [(((p[1] - q.p[1] + 540) % 360) - 180) * 60 * cl, (p[0] - q.p[0]) * 60];   // mn, con el puerto en el origen
    for (let i = 0; i < M.length - 1; i++) {
      const a = xy(M[i].p), b = xy(M[i + 1].p), dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy; if (!l2) continue;
      const t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / l2)), px = a[0] + t * dx, py = a[1] + t * dy, d = Math.hypot(px, py);
      if (!m || d < m.d) m = { d, i, t, babor: dx * -py - dy * -px > 0 };
    }
    if (!m || m.d > max || (m.i === 0 && m.t === 0) || (m.i === M.length - 2 && m.t === 1)) continue;
    const a = M[m.i], b = M[m.i + 1], mn = a.mn + m.t * (b.mn - a.mn); if (mn < orilla || mn > tot - orilla) continue;
    out.push({ id: q.id, n: q.n, d: m.d, babor: m.babor, mn, eta: new Date(a.eta.getTime() + m.t * (b.eta - a.eta)) });
  }
  return out.sort((a, b) => a.mn - b.mn);
}
const rutaPuertoCorto = n => { const m = n.match(/\(([^)]+)\)$/) || n.match(/^Bahía Concepción - (.+)$/); if (/^Bahía Moreno/.test(n) || /^Bahía Concepción/.test(n)) return m[1]; return /^Bahía (Chile|Paraíso|Fildes)$/.test(n) ? n : n.replace(/^Bahía (de |Rada |Puerto )?/, '').replace(/^Puerto de /, '').replace(/^Sector (Costero )?/, ''); };
// Si no caben todos los nombres, se rotulan primero los puertos principales y luego los más cercanos; el resto queda como marca.
const RUTA_PRINCIPALES = /Arica|Iquique|Mejillones|Antofagasta|Taltal|Chañaral$|Caldera|Huasco|Coquimbo|Quintero$|Valparaíso|San Antonio|Pichilemu|Constitución|Talcahuano|San Vicente|Coronel|Lebu|Corral|Puerto Montt|Bahía Ancud$|Castro|Quellón|Chaitén|Melinka|Cisnes|Chacabuco|Edén|Natales|Punta Arenas|Williams|Pascua|Crusoe/;
// Filas para rótulos centrados en x con ancho w: sin superponerse ni cruzar la guía de otro. -1 si no cabe.
function rutaRotulos(L, filas) {
  const P = []; const fila = L.map(() => -1);
  L.forEach((q, i) => { for (let r = 0; r < filas; r++) {
    if (P.some(o => (o.r === r && q.a < o.b + 8 && q.b > o.a - 8) || (o.r < r && q.x > o.a - 4 && q.x < o.b + 4) || (o.r > r && o.x > q.a - 4 && o.x < q.b + 4))) continue;
    fila[i] = r; P.push({ ...q, r }); return; } });
  return fila;
}
// Curva suave monótona (Fritsch-Carlson): pasa por todos los puntos y no crea máximos ni mínimos entre ellos.
function rutaCurva(p) {
  const f = v => v.toFixed(1), n = p.length; if (!n) return ''; if (n === 1) return `M${f(p[0][0])} ${f(p[0][1])}`;
  const d = p.slice(1).map((q, i) => (q[0] > p[i][0] ? (q[1] - p[i][1]) / (q[0] - p[i][0]) : 0)), m = p.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i])));
  return `M${f(p[0][0])} ${f(p[0][1])}` + p.slice(1).map((q, i) => { const a = p[i], h = (q[0] - a[0]) / 3; return h > 0 ? `C${f(a[0] + h)} ${f(a[1] + m[i] * h)} ${f(q[0] - h)} ${f(q[1] - m[i + 1] * h)} ${f(q[0])} ${f(q[1])}` : `L${f(q[0])} ${f(q[1])}`; }).join('');
}

function crearPanelRuta(o) {
  const { L, map, card, wrap, form, res, COL, TXT, nf, escH, hf, fmtPos, causas } = o;
  const crear = (tag, clase, html) => { const e = document.createElement(tag); e.className = clase || ''; if (html != null) e.innerHTML = html; return e; };
  const TX = { ok: '#4fd28a', lim: '#f7b718', no: '#ff7b72', sd: '#a9bdd3', tierra: '#e0a878' };   // mismos estados, legibles sobre fondo oscuro
  const main = wrap.parentElement; main.classList.add('rp-pagina');
  let sel = 0, vista = 'punto', modo = 'sem', geo = null, reloj = null, buque = null;
  const ult = () => o.ultimo(), M = () => ult().R.muestras;
  const visMn = v => (v == null ? '–' : v / 1852 >= 10 ? '10+ mn' : `${nf(v / 1852, 1)} mn`);
  const utc = d => d.toISOString().slice(11, 16);

  // ---------------- Estructura
  const kpis = crear('section', 'rp-kpis'); kpis.setAttribute('aria-label', 'Resumen de la ruta');
  const perfil = crear('section', 'rp-perfil', `<div class="rp-pcab"><div><h2>Perfil meteorológico a la hora de paso</h2><p>Pronóstico a lo largo de la ruta calculada, en hora de Chile</p></div><button type="button" class="rp-play">▶ Recorrer ruta</button><button type="button" class="rp-rest" title="Detiene el recorrido y vuelve al zarpe">↺ Restablecer</button></div>
    <div class="rp-chips"></div><div class="rp-leyp"><span><i class="m"></i>Viento medio</span><span><i class="r"></i>Racha</span><span><i class="a"></i>Umbral de precaución</span><span><i class="d"></i>Umbral desfavorable</span><span>Flechas: hacia dónde sopla el viento</span></div>
    <div class="rp-graf"></div><input type="range" class="rp-rango" min="0" step="1" aria-label="Posición a lo largo de la ruta">`);
  const pie = crear('footer', 'rp-pie');
  main.append(kpis, card, perfil, pie);
  card.classList.add('rp-form');
  const graf = perfil.querySelector('.rp-graf'), rango = perfil.querySelector('.rp-rango'), play = perfil.querySelector('.rp-play'), chips = perfil.querySelector('.rp-chips');
  perfil.querySelector('.rp-rest').onclick = () => { parar(); ir(0); };
  // Formulario: lo esencial a la vista y el resto en Opciones avanzadas
  const adv = crear('details', 'rp-adv', '<summary>Opciones avanzadas</summary><div class="rp-adv-c"></div>'), advC = adv.querySelector('.rp-adv-c');
  const tit = card.querySelector('.sar-cab h2');
  for (const k of ['buque', 'eslora', 'calado', 'aereo', 'margen']) advC.append(form[k].closest('label'));
  advC.append(form.querySelector('.ruta-abrir'));
  form.querySelector('button[type=submit]').before(adv);
  const volver = crear('button', 'rp-volver', 'Volver al resultado'); volver.type = 'button'; volver.hidden = true; form.append(volver);
  volver.onclick = () => { if (ult()) { o.restaurar(); o.repintar(); estado('res'); } };
  // Pestañas
  const VISTAS = [['punto', 'Punto'], ['ruta', 'Ruta'], ['avisos', 'Avisos'], ['puertos', 'Puertos'], ['abrigos', 'Abrigos'], ['zarpes', 'Zarpes'], ['mas', 'Más']];
  const alerta = crear('div', 'rp-alerta'); alerta.hidden = true; alerta.setAttribute('role', 'alert');
  const tabs = crear('div', 'rp-tabs', VISTAS.map(([k, t]) => `<button type="button" data-ir="${k}">${t}</button>`).join('')); tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', 'Secciones de la ruta');
  const punto = crear('div', 'rp-punto'), zarpes = crear('div', 'rp-zarpes'); punto.dataset.v = 'punto'; zarpes.dataset.v = 'zarpes';
  res.before(alerta, tabs, punto, zarpes);
  tabs.querySelectorAll('button').forEach(b => { b.onclick = () => ver(b.dataset.ir); });
  // Encabezado
  const hd = document.querySelector('.rutaHdr'), h1 = hd.querySelector('h1'), sub = hd.querySelector('.sub'), der = hd.querySelector('.hDer');
  const h1Base = h1.innerHTML, subBase = sub.textContent;
  document.getElementById('btnRutaAbrir').hidden = true;
  const bot = (t, f) => { const b = crear('button', 'btnV', t); b.type = 'button'; b.onclick = f; return b; };
  const bEd = bot('Editar ruta', () => { estado('form'); alFrente(card); }), bZa = bot('<span class="rp-lg">Comparar zarpes</span><span class="rp-co">Zarpes</span>', () => { ver('zarpes'); alFrente(card); });
  const bBo = bot('Borrar ruta', () => { o.borrar(); alFrente(card); }); bBo.classList.add('rp-borrar'); bBo.title = 'Borra la ruta y vuelve a preguntar zarpe y recalada';
  const bEx = bot('Exportar', () => { menu.hidden = !menu.hidden; bEx.setAttribute('aria-expanded', String(!menu.hidden)); }), bMia = bot('MIA', () => { if (window.MIA) window.MIA.abrir(); });
  bZa.classList.add('az'); der.querySelector('.btnV.az:not(button)').classList.remove('az'); der.querySelector('a.btnV').textContent = '← Laboratorio'; bMia.title = 'Conversar con MIA, la asistente de MeteoIA';
  const menu = crear('div', 'rp-menu', '<button type="button" data-x=".ruta-word">Informe Word</button><button type="button" data-x=".ruta-pdf">Imprimir o guardar PDF</button><button type="button" data-x=".ruta-gpx">Ruta GPX</button><button type="button" data-inf="1">Elegir contenido del informe</button>'); menu.hidden = true;
  const caja = crear('span', 'rp-exp'); caja.append(bEx, menu); der.prepend(bEd, bBo, bZa, caja, bMia);
  menu.onclick = e => { const b = e.target.closest('button'); if (!b) return; menu.hidden = true; bEx.setAttribute('aria-expanded', 'false');
    if (b.dataset.inf) { ver('ruta'); const d = res.querySelector('.ruta-inf-opc'); if (d) { d.open = true; d.scrollIntoView({ block: 'center' }); } return; }
    const x = res.querySelector(b.dataset.x); if (x) x.click(); };
  document.addEventListener('click', e => { if (!menu.hidden && !caja.contains(e.target)) { menu.hidden = true; bEx.setAttribute('aria-expanded', 'false'); } });
  // Controles sobre el mapa: color de los puntos y avisos
  const ctl = crear('div', 'rp-ctl', `<div class="rp-modos" role="group" aria-label="Colorear los puntos por"><button type="button" data-m="sem">Semáforo</button><button type="button" data-m="v">Viento</button><button type="button" data-m="o">Ola</button></div><button type="button" class="rp-av"></button>`);
  const ley = crear('div', 'rp-ley'); wrap.append(ctl, ley);
  L.DomEvent.disableClickPropagation(ctl); L.DomEvent.disableClickPropagation(ley);
  ctl.querySelectorAll('[data-m]').forEach(b => { b.onclick = () => { modo = b.dataset.m; colorear(); }; });
  const bAv = ctl.querySelector('.rp-av'), chkAv = () => document.getElementById('chk_av');
  const rotAv = () => { const c = chkAv(); bAv.hidden = !c; if (c) bAv.textContent = c.checked ? 'Ocultar avisos' : 'Mostrar avisos'; };
  bAv.onclick = () => { const c = chkAv(); if (c) { c.click(); rotAv(); } };
  document.addEventListener('change', e => { if (e.target && e.target.id === 'chk_av') rotAv(); });

  // ---------------- Estados: 'form' (editar), 'carga' (consultando), 'res' (resultado)
  const angosta = () => window.innerWidth <= 1050;
  function alFrente(e) { if (angosta()) e.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }
  function estado(k) {
    card.classList.toggle('rp-form', k === 'form'); card.classList.toggle('rp-carga', k === 'carga');
    main.classList.toggle('rp-con', !!ult()); main.classList.toggle('rp-edita', k === 'form');
    volver.hidden = !(k === 'form' && ult());
    for (const b of [bZa, caja, bEd, bBo]) b.hidden = !ult();
    tit.textContent = ult() ? 'Editar ruta' : '¿De qué puerto zarpa y dónde recala?';
    ctl.hidden = ley.hidden = !ult();
    if (!ult()) { h1.innerHTML = h1Base; sub.textContent = subBase; parar(); quitarBuque(); }
    aplicar(); if (k !== 'form') card.scrollTop = 0;
  }
  function aplicar() {
    const f = card.classList.contains('rp-form') || card.classList.contains('rp-carga');
    card.querySelectorAll('[data-v]').forEach(e => { e.hidden = f || e.dataset.v !== vista; });
    tabs.hidden = f; tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ir === vista)));
    if (f) alerta.hidden = true; else pintarAlerta();
  }
  function ver(v) {
    vista = v;
    if (card.classList.contains('rp-form') && ult()) { o.restaurar(); o.repintar(); estado('res'); } else aplicar();
    if (v === 'zarpes' && ult()) pintarZarpes();
    card.scrollTop = 0;
  }

  // ---------------- Tarjetas
  function pintarKpis() {
    const { R, avisos } = ult(), P = R.muestras, X = rutaExtremos(P);
    const peor = ['tierra', 'no', 'lim', 'ok', 'sd'].find(k => P.some(s => s.nivel === k)) || 'sd', n = P.filter(s => s.nivel === peor).length, sd = P.filter(s => s.nivel === 'sd').length, parcial = sd > 0 && peor !== 'sd';
    const mot = o.motivos(P, true), libres = o.separarProb().lib.length, conDatos = P.some(s => s.viento != null || s.ola != null);
    const lug = i => (i == null ? 'sin datos' : `milla ${nf(P[i].mn, 0)} · ${hf(P[i].eta)}`);
    const nv = (i, k) => (i == null ? TX.sd : causas(P[i]).includes(k) ? TX[P[i].nivel] : '');
    const v = X.viento, l = X.ola, q = X.vis;
    const F = [
      ['Llegada estimada', hf(R.eta), `${utc(R.eta)} UTC`, '', 'punto', P.length - 1],
      ['Condición más exigente', TXT[peor][0].toUpperCase() + TXT[peor].slice(1) + (parcial && peor === 'ok' ? ', parcial' : ''), parcial ? `${n} de ${P.length} puntos${mot ? ' · ' + mot : ''} · ${sd} sin datos` : !conDatos ? 'sin pronóstico' : peor === 'ok' ? `en los ${P.length} puntos` : `${n} de ${P.length} puntos${mot ? ' · ' + mot : ''}`, parcial && peor === 'ok' ? TX.sd : TX[peor], 'punto', Math.max(0, P.findIndex(s => s.nivel === peor))],
      ['Ola máxima', l == null ? '–' : `${nf(P[l].ola, 1)} m · ${rutaMar(P[l].ola)}`, lug(l), nv(l, 'ola'), 'punto', l, 'o'],
      ['Viento máximo', v == null ? '–' : `${nf(P[v].viento, 0)} kt ${sarCompas(P[v].dir)}`, lug(v), nv(v, 'viento'), 'punto', v, 'v'],
      ['Visibilidad mínima', q == null ? '–' : visMn(P[q].vis), lug(q), nv(q, 'visibilidad'), 'punto', q],
      ['Avisos al paso', avisos.length ? `${avisos.length} ${avisos.length === 1 ? 'oficial' : 'oficiales'}` : 'Ninguno oficial', libres ? `y ${libres} ${libres === 1 ? 'alerta probable adicional' : 'alertas probables adicionales'}` : o.sinCob() ? 'alertas probables sin evaluar' : o.cobertura().length ? 'sin alertas en los puntos evaluados' : 'sin alertas probables adicionales', avisos.length ? '#ff8f8f' : '', 'avisos', null]
    ];
    kpis.innerHTML = F.map((f, i) => `<button type="button" data-i="${i}"${f[3] ? ` style="--rp:${f[3]}"` : ''}${i === 1 || (i === 5 && avisos.length) ? ' class="rp-borde"' : ''}><span>${f[0]}</span><b>${escH(f[1])}</b><small>${escH(f[2])}</small></button>`).join('');
    kpis.querySelectorAll('button').forEach(b => { b.onclick = () => { const f = F[+b.dataset.i]; if (f[6]) { modo = f[6]; colorear(); } if (f[5] != null) ir(f[5]); ver(f[4]); if (f[4] === 'avisos') alFrente(card); }; });
  }
  const cubierta = x => o.separarProb().cub.includes(x);
  function pintarAlerta() {
    const u = ult(); if (!u) { alerta.hidden = true; return; }
    const A = [], sA = u.alts && u.alts.find(x => x.sel), at = sA ? sA.pasos.filter(x => x.prob.length).length : 0;
    A.push(...o.txtPron(true));
    if (u.R.sinPaso.length) A.push('Hay tramos sin paso por mar: revisa la traza.');
    if (u.noNav && u.noNav.length) A.push(`La ruta pasa por ${u.noNav.map(x => x.q.n).join(', ')}, no navegable según el Derrotero.`);
    if (at) A.push(`${at} ${at === 1 ? 'paso requiere' : 'pasos requieren'} atención con este buque u hora.`);
    alerta.hidden = !A.length; if (!A.length) { alerta.innerHTML = ''; return; }
    alerta.innerHTML = A.map(t => `<div>${escH(t)}</div>`).join('') + (vista !== 'ruta' ? '<button type="button">Ver en Ruta</button>' : '');
    const b = alerta.querySelector('button'); if (b) b.onclick = () => ver('ruta');
  }

  // ---------------- Punto seleccionado
  function pintarPunto() {
    const s = M()[sel], cs = causas(s), u = ult(), col = k => (cs.includes(k) ? TX[s.nivel] : '');
    const av = u.avisos.filter(v => s.mn >= v.desde - 0.01 && s.mn <= v.hasta + 0.01).map(v => `<b>${escH(v.a.tipo)}</b> · ${escH(v.z.nombre)}, hasta ${hf(v.e.fin)}`)
      .concat(u.prob.filter(v => !cubierta(v) && s.mn >= v.desde - 0.01 && s.mn <= v.hasta + 0.01).map(v => `<i>Probable, no oficial:</i> ${escH(v.nom)} · ${escH(v.zona)}`));
    const f = (t, v, d, c) => `<div class="rp-dato"><span>${t}</span><div><b${c ? ` style="color:${c}"` : ''}>${v}</b><small>${d}</small></div></div>`;
    punto.innerHTML = `<div class="rp-pt"><h3>${s.puerto ? escH(s.puerto) + ' · milla ' : 'Milla '}${nf(s.mn, 0)}</h3><strong style="color:${TX[s.nivel]}">${TXT[s.nivel]}</strong></div>
      <p>${hf(s.eta)} (Chile) · ${utc(s.eta)} UTC<br><span>${fmtPos(s.p)}</span></p>` +
      f('Viento', s.viento == null ? '–' : `${sarCompas(s.dir)} ${nf(s.viento, 0)} kt`, s.rafaga == null ? 'sin dato de racha' : `racha ${nf(s.rafaga, 0)} kt`, col('viento') || col('rachas')) +
      f('Oleaje', s.ola == null ? '–' : `${nf(s.ola, 1)} m`, s.ola == null ? 'sin dato' : `${rutaMar(s.ola)} · ${nf(s.tp, 0)} s del ${sarCompas(s.dola)}`, col('ola')) +
      f('Visibilidad', visMn(s.vis), 'modelo global, referencial', col('visibilidad')) +
      (cq => (cq ? f('Puerto a la cuadra más próximo', escH(rutaPuertoCorto(cq.n)), `milla ${nf(cq.mn, 0)} · a ${nf(cq.d, 1)} mn por ${cq.babor ? 'babor' : 'estribor'}`) : ''))(cuadras().reduce((a, c) => (!a || Math.abs(c.mn - s.mn) < Math.abs(a.mn - s.mn) ? c : a), null)) +
      `<div class="rp-dato rp-avp"><span>Avisos al paso</span><div>${av.length ? av.map(t => `<p>${t}</p>`).join('') : 'Ninguno en este punto'}</div></div>`;
  }
  function ir(i, desde) {
    if (!ult()) return; const P = M(); sel = Math.max(0, Math.min(P.length - 1, i)); rango.value = sel; rango.setAttribute('aria-valuetext', `Milla ${nf(P[sel].mn, 0)}, ${hf(P[sel].eta)}`);
    pintarPunto(); moverCursor(); moverBuque();
    const tb = res.querySelector('.ruta-tabla tbody'); if (tb) { tb.querySelectorAll('tr.sel').forEach(t => t.classList.remove('sel')); const tr = tb.querySelector(`tr[data-i="${sel}"]`); if (tr) tr.classList.add('sel'); }
    if (desde) { parar(); if (vista !== 'punto' || card.classList.contains('rp-form')) ver('punto'); }
  }
  function quitarBuque() { if (buque) { map.removeLayer(buque); buque = null; } }
  function moverBuque() {
    const s = M()[sel]; quitarBuque();
    buque = L.marker(s.p, { interactive: false, keyboard: false, zIndexOffset: 3000, icon: L.divIcon({ className: 'rp-buque', iconSize: [38, 38], iconAnchor: [19, 19], html: `<svg viewBox="-19 -19 38 38" width="38" height="38" aria-hidden="true"><circle r="17" fill="#22d3ee" fill-opacity=".2" stroke="#22d3ee" stroke-width="1.6"/><path d="M0 -11 L7 9 L0 5 L-7 9 Z" fill="#fff" stroke="#00101f" stroke-width="1.4" transform="rotate(${Math.round(s.rumbo || 0)})"/></svg>` }) }).addTo(map);
    if (reloj && !map.getBounds().contains(s.p)) map.panTo(s.p);
  }
  function parar() { clearInterval(reloj); reloj = null; play.textContent = '▶ Recorrer ruta'; }
  play.onclick = () => {
    if (reloj) { parar(); return; }
    if (sel >= M().length - 1) ir(0);
    play.textContent = '❚❚ Detener'; reloj = setInterval(() => { if (!ult() || sel >= M().length - 1) parar(); else ir(sel + 1); }, 400);
  };
  rango.oninput = () => { parar(); ir(+rango.value); };

  // ---------------- Mapa: color y tamaño de los puntos
  const rampa = f => { f = Math.max(0, Math.min(1, f)); const S = [[52, 103, 181], [37, 183, 201], [255, 242, 160]], k = f < 0.5 ? 0 : 1, u = f * 2 - k; return `rgb(${S[k].map((c, j) => Math.round(c + (S[k + 1][j] - c) * u)).join(',')})`; };
  function colorear() {
    const u = ult(); if (!u) return; const um = o.umb(), P = M();
    o.marcas().forEach((m, i) => { const s = P[i], v = modo === 'v' ? s.viento : s.ola; m.setStyle({ fillColor: modo === 'sem' || s.tierra ? COL[s.nivel] : v == null ? COL.sd : rampa(v / (modo === 'v' ? um.vientoR : um.olaR)) }); });
    ctl.querySelectorAll('[data-m]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.m === modo)));
    ley.innerHTML = modo === 'sem' ? [['ok', 'Favorable'], ['lim', 'Precaución'], ['no', 'Desfavorable'], ['sd', 'Sin datos']].map(([k, t]) => `<span><i style="background:${COL[k]}"></i>${t}</span>`).join('')
      : `<span>0</span><b></b><span>${modo === 'v' ? nf(um.vientoR, 0) + ' kt o más' : nf(um.olaR, um.olaR % 1 ? 1 : 0) + ' m o más'}</span><span><i style="background:${COL.sd}"></i>Sin datos</span>`;
    rotAv();
  }
  function tamano() {   // los puntos crecen al acercar y no se montan entre sí al alejar
    if (!ult()) return; const P = M(), m = o.marcas(); if (P.length < 2) return;
    const px = P.slice(1).map((s, i) => map.latLngToLayerPoint(s.p).distanceTo(map.latLngToLayerPoint(P[i].p))).filter(d => d > 0.5).sort((a, b) => a - b);
    const r = Math.max(3, Math.min(6.5, (px[Math.floor(px.length / 2)] || 10) * 0.44)); o.radio(r); m.forEach(x => x.setStyle({ radius: r }));
  }
  map.on('zoomend', tamano);

  // ---------------- Perfil: avisos, viento, ola, visibilidad y condición por tramo, por milla y hora de paso
  const CP = { viento: '#4aa8ff', ola: '#22d3ee', vis: '#c9a6ff' };
  const ICO = { viento: 'M2 9h12a3 3 0 1 0-3-3M2 14h17a3 3 0 1 1-3 3M2 19h8a2.5 2.5 0 1 1-2.5 2.5', ola: 'M2 8q3-4 6 0t6 0 6 0M2 14q3-4 6 0t6 0 6 0M2 20q3-4 6 0t6 0 6 0', vis: 'M1 13q11-13 22 0q-11 13-22 0zM15.500 13a3.500 3.500 0 1 1-7 0a3.500 3.500 0 1 1 7 0' };
  const icono = k => `<path d="${ICO[k]}" fill="none" stroke="${CP[k]}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  const visR = v => (v == null ? null : Math.min(v / 1852, 10));
  let cuR = null, cuL = [];
  const cuadras = () => { if (cuR !== ult().R) { cuR = ult().R; cuL = rutaCuadras(cuR.muestras, o.puertos, RUTA_CUADRA_MN); } return cuL; };
  function pintarChips() {
    const P = M(), F = [['viento', 'Viento', P.map(s => s.viento), v => `${nf(v, 0)} kt`], ['ola', 'Oleaje', P.map(s => s.ola), v => `${nf(v, 1)} m`], ['vis', 'Visibilidad', P.map(s => s.vis), visMn]];
    chips.innerHTML = F.map(([k, t, L, fm]) => { const V = L.filter(v => v != null), r = f => (V.length ? fm(f(...V)) : '–'); return `<div><svg viewBox="0 0 24 26" width="26" height="28" aria-hidden="true">${icono(k)}</svg><b>${t}</b><span>Máx. <strong>${r(Math.max)}</strong></span><span>Mín. <strong>${r(Math.min)}</strong></span></div>`; }).join('');
  }
  function pintarPerfil() {
    const u = ult(); if (!u) return; pintarChips();
    const P = u.R.muestras, um = o.umb(), ancho = Math.max(280, graf.clientWidth || 900), ch = ancho < 700, I = ch ? 36 : 196, D = ch ? 8 : 16, W = ancho - I - D;
    const tot = Math.max(0.1, P[P.length - 1].mn), x = mn => I + mn / tot * W, f = v => v.toFixed(1), fin = I + W;
    let g = '', tx = ''; const T = (X, Yy, t, c, a, w, s) => { tx += `<text x="${f(X)}" y="${f(Yy)}" fill="${c || '#a9bdd3'}" text-anchor="${a || 'start'}" font-weight="${w || 400}"${s ? ` font-size="${s}"` : ''}>${escH(t)}</text>`; };
    const t0 = P[0].eta.getTime(), t1 = P[P.length - 1].eta.getTime(), loc = Date.parse(sarHoraLocal(P[0].eta).slice(0, 16) + ':00Z') - Math.floor(t0 / 6e4) * 6e4;   // loc: desfase de la hora de Chile
    // Fecha: una franja por día, y una línea en cada medianoche que baja hasta el eje
    let y = 34, bs = ''; const dias = rutaDias(P, loc);
    if (!ch) T(26, 18, 'Fecha', '#e8f1fa', 'start', 600, 14);
    dias.forEach((q, i) => { const a = x(q.a), w = x(q.b) - a, z = ch ? 13 : 14, t = q.r.find(v => v.length * z * 0.7 + 12 <= w);
      bs += `<rect x="${f(a + (i ? 1 : 0))}" y="0" width="${f(Math.max(1, w - (i ? 1 : 0)))}" height="26" rx="4" fill="#16385c"><title>${q.r[0].toLowerCase()} · millas ${nf(q.a, 0)} a ${nf(q.b, 0)}</title></rect>`; if (t) T(a + w / 2, 18, t, '#fff', 'middle', 700, z); });
    // Avisos oficiales y alertas probables, en filas separadas; los que se superponen bajan a otro carril
    const filas = [
      { t: 'Avisos oficiales', of: 1, vacio: 'Ninguno a la hora de paso', L: u.avisos.map(v => ({ a: v.desde, b: v.hasta, t: `${v.a.tipo.replace(/^Aviso de (.)/i, (_, c) => c.toUpperCase())} · ${v.z.nombre}`, c: /meteorol/i.test(v.a.tipo) ? 'Aviso met.' : v.a.tipo.replace(/^Aviso de (.)/i, (_, c) => c.toUpperCase()) })) },
      { t: 'Alertas probables', vacio: o.sinCob() ? 'Sin cobertura para evaluarlas' : o.cobertura().length ? 'Ninguna en los puntos evaluados' : u.prob.length ? 'Ninguna adicional a los avisos oficiales' : 'Ninguna', L: u.prob.filter(v => !cubierta(v)).map(v => ({ a: v.desde, b: v.hasta, t: `${v.nom} · ${v.zona}`, c: v.nom })) }];
    for (const q of filas) {
      const car = rutaCarriles(q.L), max = Math.min(4, Math.max(1, ...car.map(c => c + 1))), col = q.of ? '#ff5d6c' : '#f7b718', resto = car.filter(c => c >= 4).length;
      if (ch) { T(0, y + 13, q.t, '#e8f1fa', 'start', 600); y += 19; } else { bs += `<path d="M9 ${y + 5}l8 14H1z" fill="${col}"/><path d="M9 ${y + 10}v4.500M9 ${y + 16}v1" stroke="#0a1c30" stroke-width="1.8"/>`; T(26, y + 17, q.t, '#e8f1fa', 'start', 600, 14); }
      const X0 = ch ? 0 : I;
      for (let c = 0; c < max; c++) {
        bs += `<rect x="${X0}" y="${y}" width="${fin - X0}" height="23" rx="4" fill="#0d2742"/>`;
        q.L.forEach((b, i) => { if (car[i] !== c) return; const X = x(b.a), w = Math.max(4, x(b.b) - X), cabe = Math.floor((w - 14) / 7); let t = b.t.length <= cabe ? b.t : b.c.length <= cabe ? (b.t.slice(0, cabe - 1).length > b.c.length + 6 ? b.t.slice(0, cabe - 1) + '…' : b.c) : cabe > 6 ? b.c.slice(0, cabe - 1) + '…' : '';
          bs += `<rect x="${f(X + 1)}" y="${y + 1}" width="${f(Math.max(3, w - 2))}" height="21" rx="4" fill="${q.of ? '#8a1f38' : '#4d3b0c'}" stroke="${col}" stroke-width="1.6"><title>${escH(b.t)} · millas ${nf(b.a, 0)} a ${nf(b.b, 0)}</title></rect>`; if (t) T(X + w / 2, y + 16, t, '#fff', 'middle', 600); });
        y += 27;
      }
      if (!q.L.length) T(X0 + 10, y - 11, q.vacio, '#c9d8e8');
      if (resto) { T(X0, y + 10, `y ${resto} más en la pestaña Avisos`, '#c9d8e8'); y += 18; }
      y += 3;
    }
    const yGlobo = y + 2, y0 = y + (ch ? 62 : 50);
    const mx = (k, b) => Math.max(b, ...P.map(s => s[k] || 0)), techo = (v, p) => Math.ceil(v / p) * p, k = ch ? 0.82 : 1;
    const C = [{ k: 'viento', t: 'Viento', u: 'kt', h: 128 * k, max: techo(Math.max(mx('viento', um.vientoR), mx('rafaga', 0)) * 1.06, 10), p: 10, um: [[um.vientoA, 0], [um.vientoR, 1]], v: s => s.viento, fm: v => `${nf(v, 0)} kt`, sep: ch ? 42 : 32 },
      { k: 'ola', t: 'Oleaje', u: 'Hs, m', h: 104 * k, max: techo(mx('ola', um.olaR) * 1.06, 1), p: 1, um: [[um.olaA, 0], [um.olaR, 1]], v: s => s.ola, fm: v => `${nf(v, 1)} m`, sep: ch ? 24 : 14 },
      { k: 'vis', t: 'Visibilidad', u: 'mn', h: 92 * k, max: Math.max(11, um.visA * 1.1), p: 5, inv: 1, um: [[um.visA, 0], [um.visR, 1]], v: s => visR(s.vis), fm: v => (v >= 10 ? '10+ mn' : `${nf(v, 1)} mn`), sep: 0 }];
    y = y0; for (const q of C) { q.y = y; q.b = y + q.h; q.Y = v => q.b - Math.max(0, Math.min(v, q.max)) / q.max * q.h; y = q.b + q.sep; }
    const yFin = C[2].b;
    // Horas de paso (hora de Chile) y millas, con zarpe y llegada siempre rotulados
    const hrs = (t1 - t0) / 36e5, paso = [0.25, 0.5, 1, 2, 3, 6, 12, 24, 48, 96].find(h => hrs / h <= (ch ? 4 : 8)) || 168, ms = paso * 36e5;
    const aire = ch ? 66 : 84, marcas = [[t0, 0, 'start'], [t1, tot, 'end']];
    let ultX = I + aire * 0.6; for (let t = Math.ceil((t0 + loc) / ms) * ms - loc; t < t1; t += ms) { const mn = rutaMillaEn(P, t); if (mn == null) continue; const X = x(mn); if (X - ultX < aire * 0.9 || fin - X < aire * 1.5) continue; ultX = X; marcas.push([t, mn, 'middle']); }
    // Fondo de cada gráfico: rejilla y bandas de precaución y desfavorable
    for (const q of C) {
      const [A, R] = q.um.map(z => z[0]), yA = q.Y(A), yR = q.Y(R);
      g += `<rect x="${I}" y="${f(q.y)}" width="${W}" height="${f(q.h)}" fill="#0b2340"/>` +
        (q.inv ? `<rect x="${I}" y="${f(yA)}" width="${W}" height="${f(yR - yA)}" fill="#f7b718" fill-opacity=".12"/><rect x="${I}" y="${f(yR)}" width="${W}" height="${f(q.b - yR)}" fill="#ff4d5e" fill-opacity=".2"/>`
          : `<rect x="${I}" y="${f(yR)}" width="${W}" height="${f(yA - yR)}" fill="#f7b718" fill-opacity=".1"/><rect x="${I}" y="${f(q.y)}" width="${W}" height="${f(yR - q.y)}" fill="#ff4d5e" fill-opacity=".15"/>`);
      for (const [, mn] of marcas) g += `<line x1="${f(x(mn))}" x2="${f(x(mn))}" y1="${f(q.y)}" y2="${f(q.b)}" stroke="#3a658f" stroke-opacity=".35"/>`;
      for (let v = 0; v <= q.max + 1e-6; v += q.p) { const yy = q.Y(v); g += `<line x1="${I}" x2="${fin}" y1="${f(yy)}" y2="${f(yy)}" stroke="#3a658f" stroke-opacity="${v ? .3 : .9}"/>`; if (q.um.every(z => Math.abs(q.Y(z[0]) - yy) > (q.inv && !v ? 20 : 13)) && (v === 0 || q.p !== 1 || q.h / q.max > 13 || v % 2 === 0)) T(I - 7, yy + 4, nf(v, 0) + (q.inv && v === 10 ? '+' : ''), '#c9d8e8', 'end'); }
    }
    const medias = dias.slice(1).map(q => f(x(q.a))); bs = medias.map(X => `<line x1="${X}" x2="${X}" y1="26" y2="${f(yFin)}" stroke="#7fa3c7" stroke-opacity=".55"/>`).join('') + bs;
    for (const q of C) for (const X of medias) g += `<line x1="${X}" x2="${X}" y1="${f(q.y)}" y2="${f(q.b)}" stroke="#a9c6e3" stroke-opacity=".6" stroke-width="1.4"/>`;
    // Noche: sol bajo el horizonte en la posición y hora de paso
    let noche = '', ini = null; const Q = [];
    for (let i = 0; i < P.length - 1; i++) for (let j = 0; j < 6; j++) { const r = j / 6, a = P[i], b = P[i + 1]; Q.push([a.mn + (b.mn - a.mn) * r, new Date(a.eta.getTime() + (b.eta - a.eta) * r), a.p]); }
    Q.push([tot, P[P.length - 1].eta, P[P.length - 1].p]);
    Q.forEach(([mn, d, p], i) => { const osc = o.solElev(d, p[0], p[1]) < -0.833; if (osc && ini == null) ini = mn; if (ini != null && (!osc || i === Q.length - 1)) { const w = x(mn) - x(ini); if (w > 0.5) { for (const q of C) noche += `<rect x="${f(x(ini))}" y="${f(q.y)}" width="${f(w)}" height="${f(q.h)}" fill="#000510" fill-opacity=".5"/>`; const md = (ini + mn) / 2, cer = P.reduce((a, s) => (Math.abs(s.mn - md) < Math.abs(a.mn - md) ? s : a)); if (w > 50 && cer.viento != null) T(x(ini) + w / 2, y0 + 15, 'Noche', '#c9d8e8', 'middle'); } ini = null; } });
    // Altura del rótulo de cada umbral: si los dos quedan muy juntos, se separan
    const yR = (q, r) => { const [a, b] = q.um.map(z => q.Y(z[0]) + 4), falta = 14 - Math.abs(a - b); if (falta <= 0) return r ? b : a; const s = a < b ? 1 : -1; return r ? b + s * falta / 2 : a - s * falta / 2; };
    // Curvas: pasan por cada valor calculado, sin inventar máximos entre puntos; donde falta el dato se marca
    for (const q of C) {
      const serie = fn => { const S = []; let t = null; P.forEach(s => { const v = fn(s); if (v == null) { t = null; return; } if (!t) S.push(t = []); t.push([x(s.mn), q.Y(v)]); }); return S; };
      const S = serie(q.v); g += '<g>' + S.map(t => (t.length > 1 ? `<path d="${rutaCurva(t)}L${f(t[t.length - 1][0])} ${f(q.b)}L${f(t[0][0])} ${f(q.b)}Z" fill="url(#rpG_${q.k})"/>` : '')).join('') + '</g>';
      q.um.forEach(([v, r]) => { if (v > q.max) return; const c = r ? '#ff5d6c' : '#f7b718'; g += `<line x1="${I}" x2="${fin}" y1="${f(q.Y(v))}" y2="${f(q.Y(v))}" stroke="${c}" stroke-width="1.6" stroke-dasharray="7 5"/>`; T(I - 7, yR(q, r), nf(v, v % 1 ? 1 : 0) + (ch ? '' : ' ' + (q.k === 'ola' ? 'm' : q.u)), r ? '#ff8590' : '#f7b718', 'end', 700); });
      if (q.k === 'viento') g += serie(s => s.rafaga).map(t => `<path d="${rutaCurva(t)}" fill="none" stroke="#cfe6ff" stroke-width="2" stroke-dasharray="2 5" stroke-linecap="round"/>`).join('');
      g += S.map(t => (t.length > 1 ? `<path d="${rutaCurva(t)}" fill="none" stroke="${CP[q.k]}" stroke-width="2.8" stroke-linecap="round"/>` : `<circle cx="${f(t[0][0])}" cy="${f(t[0][1])}" r="3" fill="${CP[q.k]}"/>`)).join('');
      for (let i = 0; i < P.length; i++) { if (q.v(P[i]) != null) continue; let j = i; while (j + 1 < P.length && q.v(P[j + 1]) == null) j++; const a = x(P[Math.max(0, i - 1)].mn), b = x(P[Math.min(P.length - 1, j + 1)].mn); g += `<rect x="${f(a)}" y="${f(q.y)}" width="${f(Math.max(2, b - a))}" height="${f(q.h)}" fill="#0a1c30"/><rect x="${f(a)}" y="${f(q.y)}" width="${f(Math.max(2, b - a))}" height="${f(q.h)}" fill="url(#rpRay)"/>`; if (b - a > 62) T((a + b) / 2, (q.y + q.b) / 2 + 5, 'Sin datos', '#d5e2ef', 'middle', 600, 14); i = j; }
      if (ch) T(I, q.y - 5, `${q.t} (${q.u})`, CP[q.k], 'start', 700);
      else { g += `<rect x="0" y="${f(q.y)}" width="136" height="${f(q.h)}" rx="8" fill="#0d2742" stroke="#1d4168"/><g transform="translate(12 ${f(q.y + q.h / 2 - 13)})">${icono(q.k)}</g>`; T(46, q.y + q.h / 2 - 1, q.t, '#fff', 'start', 700, 15); T(46, q.y + q.h / 2 + 17, `(${q.u})`, '#c9d8e8', 'start', 400, 13); }
    }
    // Hacia dónde sopla el viento
    const yD = C[0].b + (ch ? 10 : 16), cada = Math.max(1, Math.ceil(P.length / (ch ? 8 : 14))); P.forEach((s, i) => { if (i % cada === 0 && s.dir != null) g += `<path d="M0 -8 L0 8 M-4 3 L0 8 L4 3" transform="translate(${f(Math.max(I + 8, Math.min(fin - 8, x(s.mn))))} ${f(yD)}) rotate(${Math.round(s.dir)})" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><title>Sopla del ${sarCompas(s.dir)}</title></path>`; });
    if (!ch) T(0, yD + 5, 'Dirección del viento', '#c9d8e8', 'start', 400, 13);
    for (const [t, mn, a] of marcas) { const X = x(mn), h = hf(new Date(t)); g += `<line x1="${f(X)}" x2="${f(X)}" y1="${f(yFin)}" y2="${f(yFin + 6)}" stroke="#c9d8e8"/>`; T(X, yFin + 20, h.slice(0, -6), '#e8f1fa', a, 500); T(X, yFin + 36, h.slice(-5), '#e8f1fa', a, 600); T(X, yFin + 54, `${nf(mn, 0)} mn`, '#c9d8e8', a); }
    // Condición por tramo: el mismo semáforo de los puntos del mapa
    const yC = yFin + (ch ? 82 : 68); if (ch) T(I, yC - 6, 'Condición por tramo', '#e8f1fa', 'start', 600); else T(0, yC + 14, 'Condición por tramo', '#fff', 'start', 700, 14);
    let tr = ''; for (let i = 0; i < P.length; i++) { let j = i; while (j + 1 < P.length && P[j + 1].nivel === P[i].nivel) j++; const a = i ? (P[i - 1].mn + P[i].mn) / 2 : 0, b = j < P.length - 1 ? (P[j].mn + P[j + 1].mn) / 2 : tot, w = x(b) - x(a), n = TXT[P[i].nivel], t = n[0].toUpperCase() + n.slice(1);
      tr += `<rect x="${f(x(a))}" y="${yC}" width="${f(Math.max(1.5, w - 1.5))}" height="20" rx="4" fill="${TX[P[i].nivel]}"><title>${t} · millas ${nf(a, 0)} a ${nf(b, 0)}</title></rect>`; if (w > t.length * 7.5 + 12) T(x(a) + w / 2, yC + 15, t, '#06121f', 'middle', 700); i = j; }
    // Puertos a la cuadra, debajo de la condición por tramo
    const cu = cuadras(), yP = yC + 27, nF = 3; tr += `<line x1="${I}" x2="${fin}" y1="${yP}" y2="${yP}" stroke="#3a658f"/>`; let nMax = 0;
    if (ch) T(I, yP + 17, 'Puerto a la cuadra', '#e8f1fa', 'start', 600); else { T(0, yP + 14, 'Puerto a la cuadra', '#fff', 'start', 700, 14); T(0, yP + 30, 'y distancia al través', '#c9d8e8', 'start', 400, 12); }
    const yN = yP + (ch ? 36 : 19), rot = cu.map(c => { const n = rutaPuertoCorto(c.n), dt = ch ? '' : ` ${nf(c.d, 0)} mn`, X = x(c.mn), w = (n.length + dt.length) * 6.9, a = Math.max(I, Math.min(fin - w, X - w / 2)); return { c, n, dt, x: X, a, b: a + w }; })
      .sort((p, q) => RUTA_PRINCIPALES.test(q.c.n) - RUTA_PRINCIPALES.test(p.c.n) || p.c.d - q.c.d), fl = rutaRotulos(rot, nF);
    rot.forEach((q, i) => { const en = fl[i], yy = yN + en * 18, t = `${escH(q.c.n)}: a la cuadra en la milla ${nf(q.c.mn, 0)}, ${hf(q.c.eta)}, a ${nf(q.c.d, 1)} mn por ${q.c.babor ? 'babor' : 'estribor'}`; nMax = Math.max(nMax, en);
      if (en > 0 || (ch && en === 0)) tr += `<line x1="${f(q.x)}" x2="${f(q.x)}" y1="${yP + (ch ? 21 : 0)}" y2="${yy - 12}" stroke="#5f86ad" stroke-opacity=".7"/>`;
      tr += `<circle cx="${f(q.x)}" cy="${yP}" r="${en < 0 ? 2.5 : 4}" fill="${en < 0 ? '#7f9bb8' : '#ffd479'}" stroke="#0a1c30"><title>${t}</title></circle>`;
      if (en >= 0) tx += `<text x="${f((q.a + q.b) / 2)}" y="${yy}" text-anchor="middle" fill="#fff" font-weight="600">${escH(q.n)}${q.dt ? `<tspan fill="#a9bdd3" font-weight="400">${q.dt}</tspan>` : ''}<title>${t}</title></text>`; });
    if (!cu.length) T(I + 6, yN, `Ninguno a menos de ${RUTA_CUADRA_MN} mn de la ruta`, '#c9d8e8');
    const H = Math.round(Math.max(yN + nMax * 18, ch ? 0 : yP + 30) + 8);
    graf.innerHTML = `<svg width="${ancho}" height="${H}" viewBox="0 0 ${ancho} ${H}" role="img" aria-label="Fecha, avisos, viento, oleaje, visibilidad y condición a lo largo de la ruta"><defs><pattern id="rpRay" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="8" stroke="#6f8daa" stroke-opacity=".5" stroke-width="1.5"/></pattern>${C.map(q => `<linearGradient id="rpG_${q.k}" x1="0" y1="${f(q.y)}" x2="0" y2="${f(q.b)}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${CP[q.k]}" stop-opacity="${q.k === 'viento' ? .22 : .5}"/><stop offset="1" stop-color="${CP[q.k]}" stop-opacity=".1"/></linearGradient>`).join('')}</defs>${bs}${g.replace('<g>', noche + '<g>')}${tr}${tx}
      <g class="rp-cur"><line y1="${yGlobo + 40}" y2="${yP}" stroke="#fff" stroke-width="2"/><g class="rp-globo"><rect x="-68" y="${yGlobo}" width="136" height="38" rx="8" fill="#0a1c30" stroke="#fff" stroke-width="1.5"/><text y="${yGlobo + 16}" text-anchor="middle" fill="#fff" font-weight="700" font-size="13"></text><text y="${yGlobo + 31}" text-anchor="middle" fill="#c9d8e8" font-size="12"></text></g>
      <circle class="rp-rch" r="4" fill="#fff" stroke="#0a1c30" stroke-width="1.5"/>${C.map(q => `<g class="rp-lec"><circle r="6" fill="${CP[q.k]}" stroke="#fff" stroke-width="2"/><rect height="20" rx="5" fill="#0a1c30" fill-opacity=".92" stroke="${CP[q.k]}"/><text fill="#fff" font-weight="700" font-size="12.5" text-anchor="middle"></text></g>`).join('')}</g></svg>`;
    geo = { I, W, tot, x, C, ancho, fin }; rango.max = P.length - 1; rango.style.marginLeft = I - 9 + 'px'; rango.style.width = W + 18 + 'px'; moverCursor();
  }
  function moverCursor() {
    const c = graf.querySelector('.rp-cur'); if (!c || !geo || !ult()) return; const s = M()[sel], X = geo.x(s.mn), l = c.querySelector('line'), pon = (e, a) => { for (const k in a) e.setAttribute(k, a[k]); };
    pon(l, { x1: X.toFixed(1), x2: X.toFixed(1) }); rango.style.setProperty('--av', `${(100 * s.mn / geo.tot).toFixed(2)}%`);
    const gl = c.querySelector('.rp-globo'), tt = gl.querySelectorAll('text'); pon(gl, { transform: `translate(${Math.max(69, Math.min(geo.ancho - 69, X)).toFixed(1)} 0)` }); tt[0].textContent = hf(s.eta).replace(/ (\d\d:\d\d)$/, ' · $1'); tt[1].textContent = `Milla ${nf(s.mn, 0)}`;
    const rc = c.querySelector('.rp-rch'), V = geo.C[0]; pon(rc, { visibility: s.rafaga == null ? 'hidden' : 'visible', cx: X.toFixed(1), cy: V.Y(s.rafaga || 0).toFixed(1) });
    c.querySelectorAll('.rp-lec').forEach((e, i) => { const q = geo.C[i], v = q.v(s); pon(e, { visibility: v == null ? 'hidden' : 'visible' }); if (v == null) return; const t = q.fm(v), w = t.length * 7.4 + 12, yy = q.Y(v), der = X + 12 + w < geo.fin, xx = der ? X + 12 : X - 12 - w, yr = Math.max(q.y + 1, Math.min(q.b - 21, yy - 10));
      pon(e.querySelector('circle'), { cx: X.toFixed(1), cy: yy.toFixed(1) }); pon(e.querySelector('rect'), { x: xx.toFixed(1), y: yr.toFixed(1), width: w.toFixed(1) }); const tx = e.querySelector('text'); pon(tx, { x: (xx + w / 2).toFixed(1), y: (yr + 14.5).toFixed(1) }); tx.textContent = t; });
  }
  const desdeGraf = e => { if (!geo || !ult() || (reloj && e.type === 'pointermove')) return; const r = graf.getBoundingClientRect(), mn = (e.clientX - r.left - geo.I) / geo.W * geo.tot; if (mn < -geo.tot * 0.03) return; const P = M(); let b = 0; P.forEach((s, i) => { if (Math.abs(s.mn - mn) < Math.abs(P[b].mn - mn)) b = i; }); if (b !== sel) ir(b); };
  graf.addEventListener('pointermove', desdeGraf); graf.addEventListener('pointerdown', e => { parar(); desdeGraf(e); });
  let wAnt = 0; if (window.ResizeObserver) new ResizeObserver(() => { const w = graf.clientWidth; if (w && w !== wAnt) { wAnt = w; pintarPerfil(); } }).observe(graf);

  // ---------------- Zarpes: el actual, zarpar ahora y las mejores ventanas, con los mismos valores del cálculo
  function pintarZarpes() {
    const u = ult(); zarpes.innerHTML = '<p class="sar-cargando">Comparando horas de zarpe…</p>';
    setTimeout(() => {
      if (ult() !== u) return; const V = o.ventanas();
      if (!V) { zarpes.innerHTML = '<p class="sar-error">No hay pronóstico disponible para comparar horas de zarpe.</p>'; return; }
      const P = u.R.muestras, X = rutaExtremos(P), sA = u.alts && u.alts.find(x => x.sel), um = o.umb(), multi = (u.cand || []).length > 1;
      const act = { t0: u.R.t0, llegada: u.R.eta, rojo: P.filter(s => s.nivel === 'no').length, amar: P.filter(s => s.nivel === 'lim').length, sd: P.filter(s => s.nivel === 'sd').length, avisos: u.avisos.length, vmax: X.viento == null ? -1 : P[X.viento].viento, omax: X.ola == null ? -1 : P[X.ola].ola, vmin: X.vis == null ? null : P[X.vis].vis, alt: sA && sA.a, actual: true };
      const F = [act], pon = (x, rot) => { if (!x || x.sinDatos) return; const alt = x.c && x.c.a; if (F.some(y => Math.abs(y.t0 - x.t0) < 6e4 && (y.alt && y.alt.id) === (alt && alt.id))) return; F.push({ ...x, alt, rot }); };
      pon(V.lista[0], 'Ahora'); V.top.forEach(x => pon(x)); const cab = F.splice(1).sort((a, b) => a.t0 - b.t0); F.push(...cab);
      const c = (v, a, r, inv) => (v == null || v < 0 ? '' : (inv ? v < r : v >= r) ? TX.no : (inv ? v < a : v >= a) ? TX.lim : ''), td = (t, k) => `<td${k ? ` style="color:${k}"` : ''}>${t}</td>`;
      zarpes.innerHTML = `<table class="rp-tz"><thead><tr><th scope="col">Zarpe</th><th scope="col">Viento máx. kt</th><th scope="col">Ola máx. m</th><th scope="col">Vis. mín. mn</th><th scope="col">Avisos</th></tr></thead><tbody>` +
        F.map((x, i) => `<tr><th scope="row"><button type="button" data-i="${i}" aria-pressed="${!!x.actual}">${x.actual ? `<em>Elegido${V.lista[0] && Math.abs(V.lista[0].t0 - x.t0) < 6e4 ? ' · ahora' : ''}</em>` : x.rot ? `<em>${x.rot}</em>` : ''}${hf(x.t0)}<small>${x.rojo ? `${x.rojo} en rojo, ` : ''}${x.amar} en amarillo${x.sd ? `, ${x.sd} sin datos` : ''}${x.noche ? ` · ${x.noche} ${x.noche === 1 ? 'paso' : 'pasos'} de noche que exigen luz` : ''}${x.noApta ? ' · excede eslora o calado' : ''}${multi && x.alt ? ' · ' + escH(x.alt.nombre) : ''}</small></button></th>` +
          td(x.vmax < 0 ? '–' : nf(x.vmax, 0), c(x.vmax, um.vientoA, um.vientoR)) + td(x.omax < 0 ? '–' : nf(x.omax, 1), c(x.omax, um.olaA, um.olaR)) + td(x.vmin == null ? '–' : visMn(x.vmin).replace(' mn', ''), x.vmin == null ? '' : c(x.vmin / 1852, um.visA, um.visR, true)) + td(x.avisos, x.avisos ? '#ff9a9a' : '') + '</tr>').join('') +
        `</tbody></table><div class="rp-barra"></div><p class="sar-nota">Elige un zarpe para recalcular la ruta. La comparación muestra valores según el pronóstico y los umbrales; no califica ninguna ventana como segura. En los próximos días pueden publicarse nuevos avisos.</p>`;
      zarpes.querySelectorAll('.rp-tz button').forEach(b => { b.onclick = () => { const x = F[+b.dataset.i]; if (!x.actual) o.usarZarpe(x.t0, x.alt && x.alt.id); }; });
      o.barraVentanas(zarpes.querySelector('.rp-barra'));
    }, 20);
  }

  // ---------------- Entradas desde ruta.js
  let previo = null, consulta = new Date();
  return {
    estado, ir, sinRuta: () => { previo = null; vista = 'punto'; modo = 'sem'; pie.innerHTML = ''; estado('form'); },
    cargando: () => { parar(); estado('carga'); },
    listo: () => { estado('res'); if (vista === 'zarpes') pintarZarpes(); if (angosta()) alFrente(wrap); },
    pintar: () => {
      const u = ult(); if (u.R !== previo) { previo = u.R; consulta = new Date(); const X = rutaExtremos(u.R.muestras); sel = X.ola != null ? X.ola : 0; }   // parte en el punto de mayor ola
      const n = res.querySelector('[data-v=pie]'); if (n) { pie.innerHTML = ''; pie.append(n); n.hidden = false; pie.append(crear('p', 'sar-nota', `Pronóstico consultado el ${hf(consulta)} (${utc(consulta)} UTC). Viento, racha y visibilidad: ECMWF IFS (CC-BY-4.0), con GFS de respaldo; oleaje: Météo-France; vía Open-Meteo. Avisos: DIRECTEMAR.`)); }
      h1.textContent = `${o.corto(false)} → ${o.corto(true)}`; const R = u.R;
      sub.textContent = `Zarpe ${hf(R.t0)} · ${nf(R.total, 1)} mn a ${nf(R.v, 1)} kt · ${nf(R.total / R.v, 1)} h${R.espera ? ` + ${nf(R.espera, 1)} h en puerto` : ''} · hora de Chile`;
      main.classList.add('rp-con'); pintarKpis(); pintarPerfil(); aplicar(); if (vista === 'zarpes' && !card.classList.contains('rp-form')) pintarZarpes();
    },
    mapa: () => { colorear(); tamano(); ir(sel); }
  };
}
if (typeof module !== 'undefined') module.exports = { rutaProbableCubierta, rutaMillaEn, rutaExtremos, rutaMar, rutaDias, rutaCarriles, rutaCurva, rutaCuadras, rutaPuertoCorto, rutaRotulos };
