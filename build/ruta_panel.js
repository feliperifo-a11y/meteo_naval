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
  const perfil = crear('section', 'rp-perfil', `<div class="rp-pcab"><h2>Perfil a la hora de paso</h2><span>Línea segmentada: racha. Flechas: hacia dónde sopla el viento. Umbrales en amarillo y rojo.</span><button type="button" class="rp-play">Recorrer la ruta</button></div>
    <div class="rp-graf"></div><input type="range" class="rp-rango" min="0" step="1" aria-label="Posición a lo largo de la ruta">`);
  const pie = crear('footer', 'rp-pie');
  main.append(kpis, card, perfil, pie);
  card.classList.add('rp-form');
  const graf = perfil.querySelector('.rp-graf'), rango = perfil.querySelector('.rp-rango'), play = perfil.querySelector('.rp-play');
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
  bZa.classList.add('az'); der.querySelector('.btnV.az:not(button)').classList.remove('az'); der.querySelector('a.btnV').textContent = '← Inicio'; bMia.title = 'Conversar con MIA, la asistente de MeteoIA';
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
  function parar() { clearInterval(reloj); reloj = null; play.textContent = 'Recorrer la ruta'; }
  play.onclick = () => {
    if (reloj) { parar(); return; }
    if (sel >= M().length - 1) ir(0);
    play.textContent = 'Detener'; reloj = setInterval(() => { if (!ult() || sel >= M().length - 1) parar(); else ir(sel + 1); }, 400);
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

  // ---------------- Perfil: avisos, viento, ola y visibilidad por milla y hora de paso
  function pintarPerfil() {
    const u = ult(); if (!u) return; const P = u.R.muestras, um = o.umb(), ancho = Math.max(280, graf.clientWidth || 900), ch = ancho < 700, I = ch ? 34 : 116, D = ch ? 10 : 34, W = ancho - I - D;
    const tot = Math.max(0.1, P[P.length - 1].mn), x = mn => I + mn / tot * W, f = v => v.toFixed(1);
    const bar = u.avisos.map(v => ({ of: 1, a: v.desde, b: v.hasta, t: `${v.a.tipo.replace(/^Aviso de (.)/i, (_, c) => c.toUpperCase())} · ${v.z.nombre}`, c: v.a.tipo })).concat(u.prob.filter(v => !cubierta(v)).map(v => ({ a: v.desde, b: v.hasta, t: `Probable: ${v.nom} · ${v.zona}`, c: 'Probable' })));
    const verB = bar.slice(0, 6), alto = verB.length * 19 + (bar.length > 6 ? 16 : 0), y0 = alto + 22;
    const mx = (k, b) => Math.max(b, ...P.map(s => s[k] || 0));
    const C = [{ k: 'viento', t: 'Viento', u: 'kt', c: '#7fb6ff', h: 82, max: Math.max(mx('viento', um.vientoR * 1.15), mx('rafaga', 0)) * 1.04, um: [[um.vientoA, 0], [um.vientoR, 1]], v: s => s.viento },
      { k: 'ola', t: 'Ola', u: 'm', c: '#22d3ee', h: 66, max: mx('ola', um.olaR * 1.15) * 1.04, um: [[um.olaA, 0], [um.olaR, 1]], v: s => s.ola },
      { k: 'vis', t: 'Visibilidad', u: 'mn', c: '#d6c4ff', h: 52, max: 11, um: [[um.visA, 0]], v: s => (s.vis == null ? null : Math.min(s.vis / 1852, 10)) }];
    let y = y0, g = '', tx = ''; const T = (X, Yy, t, c, a, w) => { tx += `<text x="${f(X)}" y="${f(Yy)}" fill="${c || '#a9bdd3'}" text-anchor="${a || 'start'}" font-weight="${w || 400}">${escH(t)}</text>`; };
    const camino = (fn, Y) => { let d = '', on = false; P.forEach(s => { const v = fn(s); if (v == null) { on = false; return; } d += `${on ? 'L' : 'M'}${f(x(s.mn))} ${f(Y(v))}`; on = true; }); return d; };
    C.forEach((q, n) => {
      const base = y + q.h; q.Y = v => base - Math.max(0, Math.min(v, q.max)) / q.max * (q.h - 8);
      g += `<line x1="${I}" x2="${I + W}" y1="${base}" y2="${base}" stroke="#2f5b88"/>`;
      q.um.forEach(([v, r]) => { if (v > q.max) return; g += `<line x1="${I}" x2="${I + W}" y1="${f(q.Y(v))}" y2="${f(q.Y(v))}" stroke="${r ? '#ff5a5a' : '#f7b718'}" stroke-dasharray="4 4" stroke-opacity=".8"/>`; T(I - 6, q.Y(v) + 4, nf(v, v % 1 ? 1 : 0), r ? '#ff9a9a' : '#f7b718', 'end'); });
      if (n === 0) g += `<path d="${camino(s => s.rafaga, q.Y)}" fill="none" stroke="${q.c}" stroke-width="1.5" stroke-dasharray="3 3"/>`;
      g += `<path d="${camino(q.v, q.Y)}" fill="none" stroke="${q.c}" stroke-width="2.5" stroke-linejoin="round"/>`;
      if (ch) T(I + 4, y + 2, `${q.t} (${q.u})`, q.c, 'start', 600); else { T(0, y + q.h / 2 + 2, q.t, q.c, 'start', 700); T(0, y + q.h / 2 + 18, q.u); }
      if (n === 0) { const cada = Math.max(1, Math.ceil(P.length / (ch ? 7 : 14))); P.forEach((s, i) => { if (i % cada === 0 && s.dir != null) g += `<path d="M0 -6 L0 6 M-3 2 L0 6 L3 2" transform="translate(${f(x(s.mn))} ${base + 12}) rotate(${Math.round(s.dir)})" fill="none" stroke="#c9d8e8" stroke-width="1.4"/>`; }); }
      y = base + 26;
    });
    const fin = y - 26;
    // Noche: sol bajo el horizonte en la posición y hora de paso
    let noche = '', ini = null; const Q = [];
    for (let i = 0; i < P.length - 1; i++) for (let k = 0; k < 6; k++) { const r = k / 6, a = P[i], b = P[i + 1]; Q.push([a.mn + (b.mn - a.mn) * r, new Date(a.eta.getTime() + (b.eta - a.eta) * r), a.p]); }
    Q.push([tot, P[P.length - 1].eta, P[P.length - 1].p]);
    Q.forEach(([mn, d, p], i) => { const osc = o.solElev(d, p[0], p[1]) < -0.833; if (osc && ini == null) ini = mn; if (ini != null && (!osc || i === Q.length - 1)) { const w = x(mn) - x(ini); if (w > 0.5) { noche += `<rect x="${f(x(ini))}" y="${y0 - 8}" width="${f(w)}" height="${fin - y0 + 8}" fill="#000713" fill-opacity=".62"/>`; if (w > 54) T(x(ini) + w / 2, y0 + 5, 'noche', '#a9bdd3', 'middle'); } ini = null; } });
    // Avisos
    let bs = ''; verB.forEach((b, i) => { const X = x(b.a), w = Math.max(4, x(b.b) - X), yy = i * 19 + 2, car = Math.floor((I + W - X - 8) / 6.6); let t = ch ? b.c : b.t; if (t.length > car) t = car > 5 ? t.slice(0, car - 1) + '…' : '';
      bs += `<rect x="${f(X)}" y="${yy}" width="${f(w)}" height="15" rx="3" fill="${b.of ? '#7d2230' : '#4a3a10'}" stroke="${b.of ? '#ff7b7b' : '#f7b718'}"${b.of ? '' : ' stroke-dasharray="4 3"'}><title>${escH(b.t)}</title></rect>`; T(X + 6, yy + 12, t, '#fff', 'start', 500); });
    if (bar.length > 6) T(I, alto + 2, `y ${bar.length - 6} más en Avisos`); if (!ch) T(0, 14, 'Avisos', '#e8f1fa', 'start', 700); if (!bar.length) T(I, 14, o.sinCob() ? (ch ? 'Sin avisos oficiales · alertas sin evaluar' : 'Sin avisos oficiales publicados para la hora de paso · alertas probables sin evaluar') : 'Sin avisos oficiales ni alertas a la hora de paso');
    // Horas de paso (hora de Chile) y millas
    const t0 = P[0].eta.getTime(), t1 = P[P.length - 1].eta.getTime(), hrs = (t1 - t0) / 36e5, paso = [0.25, 0.5, 1, 2, 3, 6, 12, 24, 48, 96].find(h => hrs / h <= (ch ? 4 : 9)) || 168, ms = paso * 36e5;
    const loc = Date.parse(sarHoraLocal(P[0].eta).slice(0, 16) + ':00Z') - Math.floor(t0 / 6e4) * 6e4;   // desfase de la hora de Chile
    let ultX = -99; for (let t = Math.ceil((t0 + loc) / ms) * ms - loc; t <= t1; t += ms) { const mn = rutaMillaEn(P, t); if (mn == null) continue; const X = x(mn); if (X - ultX < 44) continue; ultX = X; const a = X < I + 16 ? 'start' : X > I + W - 16 ? 'end' : 'middle';
      g += `<line x1="${f(X)}" x2="${f(X)}" y1="${fin}" y2="${fin + 5}" stroke="#e8f1fa"/>`; const h = hf(new Date(t)); T(X, fin + 18, paso >= 24 || (hrs > 48 && /00:00$/.test(h)) ? h.slice(0, -6) : h.slice(-5), '#e8f1fa', a, 500); T(X, fin + 33, `mn ${nf(mn, 0)}`, null, a); }
    const H = fin + 38;
    graf.innerHTML = `<svg width="${ancho}" height="${H}" viewBox="0 0 ${ancho} ${H}" role="img" aria-label="Avisos, viento, ola y visibilidad a lo largo de la ruta">${noche}${bs}${g}<g class="rp-cur"><line y1="0" y2="${fin}" stroke="#fff" stroke-width="1.5"/>${C.map(q => `<circle r="4.5" fill="${q.c}" stroke="#00101f" stroke-width="2"/>`).join('')}</g>${tx}</svg>`;
    geo = { I, W, tot, x, C, ancho }; rango.max = P.length - 1; rango.style.marginLeft = I - 8 + 'px'; rango.style.width = W + 16 + 'px'; moverCursor();
  }
  function moverCursor() {
    const c = graf.querySelector('.rp-cur'); if (!c || !geo || !ult()) return; const s = M()[sel], X = geo.x(s.mn).toFixed(1), l = c.querySelector('line'); l.setAttribute('x1', X); l.setAttribute('x2', X);
    c.querySelectorAll('circle').forEach((e, i) => { const v = geo.C[i].v(s); e.setAttribute('visibility', v == null ? 'hidden' : 'visible'); if (v != null) { e.setAttribute('cx', X); e.setAttribute('cy', geo.C[i].Y(v).toFixed(1)); } });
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
if (typeof module !== 'undefined') module.exports = { rutaProbableCubierta, rutaMillaEn, rutaExtremos, rutaMar };
