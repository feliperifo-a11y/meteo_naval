// MIA, la asistente de MeteoIA, para insertar en otros sitios. Generado por scripts/construir_index.py desde build/mia.js y build/mia.css.
(function () {
  if (window.__miaEmbed) return; window.__miaEmbed = true;
  window.MIA_BASE = window.MIA_BASE || 'https://meteoia.cl/';
  var st = document.createElement('style'); st.textContent = "/* ============================ MIA \u00b7 mascota y chat de la portada ============================ */\n#mia{font:14px/1.45 \"Inter\",system-ui,-apple-system,\"Segoe UI\",Roboto,Arial,sans-serif}\n#mia [hidden]{display:none!important}\n.mia-vuela{position:fixed;left:0;top:0;z-index:4500;will-change:transform;transform:translate3d(calc(100vw - 120px),calc(100vh - 200px),0)}\n.mia-btn{display:block;border:0;background:none;padding:0;cursor:pointer;width:94px;height:120px;filter:drop-shadow(0 8px 16px rgba(0,0,0,.45));transition:transform .18s;-webkit-tap-highlight-color:transparent;touch-action:manipulation}\n.mia-btn img{width:100%;height:100%;object-fit:contain;display:block}\n.mia-btn:hover{transform:translateY(-3px) scale(1.04)}\n.mia-btn:focus-visible{outline:2px solid #5fb0ff;outline-offset:4px;border-radius:14px}\n#mia.pensando .mia-btn{animation:miaFlota 1.4s ease-in-out infinite}\n@keyframes miaFlota{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}\n\n.mia-globo{position:absolute;right:0;bottom:calc(100% + 8px);width:max-content;max-width:min(285px,calc(100vw - 24px));background:#fff;color:#0f2a44;border-radius:14px;padding:9px 30px 9px 12px;font-size:13px;font-weight:600;box-shadow:0 8px 22px rgba(0,0,0,.4);animation:miaEntra .35s ease-out}\n.mia-globo span{cursor:pointer;white-space:pre-line}\n.mia-vuela.izq .mia-globo{right:auto;left:0}\n.mia-vuela.izq .mia-globo:after{right:auto;left:34px}\n.mia-globo:after{content:\"\";position:absolute;right:34px;bottom:-7px;border:7px solid transparent;border-top-color:#fff;border-bottom:0}\n.mia-gx{position:absolute;top:4px;right:6px;border:0;background:none;color:#5a7690;font-size:13px;cursor:pointer;padding:2px 4px}\n.mia-ocultar{position:absolute;top:-4px;right:-6px;width:24px;height:24px;border-radius:50%;border:1px solid rgba(255,255,255,.35);background:rgba(11,29,49,.85);color:#e8f1fa;font-size:11px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;box-shadow:0 2px 6px rgba(0,0,0,.4);opacity:.85;-webkit-tap-highlight-color:transparent}\n.mia-ocultar:hover,.mia-ocultar:focus-visible{opacity:1;background:#16365a}\n.mia-ocultar::before{content:\"\";position:absolute;inset:-8px}\n.mia-volver{position:fixed;right:10px;bottom:calc(env(safe-area-inset-bottom,0px) + 34px);z-index:4500;width:40px;height:40px;border-radius:50%;padding:2px;border:1px solid rgba(255,255,255,.3);background:rgba(11,29,49,.8);cursor:pointer;opacity:.7;box-shadow:0 4px 12px rgba(0,0,0,.4);transition:opacity .2s}\n.mia-volver:hover,.mia-volver:focus-visible{opacity:1}\n.mia-volver img{width:100%;height:100%;border-radius:50%;display:block;background:#e8f4ff}\n@keyframes miaEntra{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}\n\n.mia-panel{position:fixed;right:12px;bottom:calc(env(safe-area-inset-bottom,0px) + 196px);z-index:4501;width:min(380px,calc(100vw - 28px));height:min(560px,calc(100vh - 230px));display:flex;flex-direction:column;background:linear-gradient(180deg,#0f243b,#0b1c30);border:1px solid #2f5f8f;border-radius:16px;box-shadow:0 18px 50px rgba(0,0,0,.55);overflow:hidden;color:#e8f1fa;animation:miaEntra .25s ease-out}\n.mia-cab{display:flex;align-items:center;gap:10px;padding:10px 12px;background:linear-gradient(180deg,#16365a,#0e2540);border-bottom:1px solid #1d3a58;flex-wrap:wrap}\n.mia-cab img{width:40px;height:40px;border-radius:50%;background:#e8f4ff;flex:none}\n.mia-cab b{display:block;font-size:16px;letter-spacing:.5px}.mia-cab small{display:block;font-size:11.5px;color:#9fb6cc}\n.mia-x{margin-left:auto;width:32px;height:32px;border-radius:50%;border:1px solid #1d3a58;background:#0b1d31;color:#e8f1fa;cursor:pointer;font-size:14px;flex:none}\n.mia-est{order:5;flex-basis:100%;display:flex;align-items:flex-start;gap:6px;font-size:11.5px;color:#c9d9ea}\n.mia-est i{width:8px;height:8px;border-radius:50%;background:#f0a030;margin-top:4px;flex:none}\n.mia-est.on i{background:#34c26b}.mia-est.mal i{background:#f0a030}.mia-est.off i{background:#e5534b}\n.mia-est em{font-style:normal}\n.mia-reint{margin-left:4px;background:none;border:1px solid #39618b;border-radius:7px;color:#a8d3ff;font:600 11px system-ui,sans-serif;padding:2px 8px;cursor:pointer}\n.mia-chat{flex:1;overflow-y:auto;overscroll-behavior:contain;padding:12px;display:flex;flex-direction:column;gap:8px}\n.mia-m{max-width:88%;padding:8px 11px;border-radius:13px;font-size:13.5px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word}\n.mia-a{align-self:flex-start;background:#13304f;border:1px solid #1d4670;border-bottom-left-radius:4px}\n.mia-u{align-self:flex-end;background:#2f8cff;color:#fff;border-bottom-right-radius:4px}\n.mia-err{border-color:#8a3a36;background:#3a1715}\n.mia-espera{color:#9fb6cc;font-style:italic}\n.mia-espera:after{content:\"\";display:inline-block;width:1.2em;text-align:left;animation:miaPuntos 1.2s steps(4) infinite}\n@keyframes miaPuntos{0%{content:\"\"}25%{content:\".\"}50%{content:\"..\"}75%{content:\"...\"}}\n.mia-ver{display:inline-block;margin-top:8px;background:#0b1d31;border:1px solid #2f8cff;color:#a8d3ff;border-radius:8px;padding:4px 10px;font:600 12px system-ui,sans-serif;cursor:pointer}\n.mia-ver:hover{background:#12305a}\n.mia-foco{animation:miaFoco 1s ease-in-out 3}\n@keyframes miaFoco{0%,100%{box-shadow:0 0 0 0 rgba(63,169,245,0)}50%{box-shadow:0 0 0 3px rgba(63,169,245,.85)}}\n.mia-h{margin-top:6px;font-size:10.5px;color:#8fa7bf;font-style:normal}\n.mia-ej{display:flex;flex-wrap:wrap;gap:6px;padding:0 12px 8px}\n.mia-ej button{font:inherit;font-size:12px;text-align:left;background:#0b1d31;color:#cfe2f5;border:1px solid #1d3a58;border-radius:10px;padding:6px 9px;cursor:pointer}\n.mia-ej button:hover{border-color:#2f8cff}\n.mia-f{display:flex;gap:8px;padding:10px 12px;border-top:1px solid #1d3a58;background:#0a1a2c}\n.mia-f textarea{flex:1;resize:none;font:inherit;font-size:16px;background:#0b1d31;color:#e8f1fa;border:1px solid #1d3a58;border-radius:10px;padding:8px 10px}\n.mia-f textarea:focus{outline:none;border-color:#2f8cff}\n.mia-f button{background:linear-gradient(180deg,#2f8cff,#1c62c4);color:#fff;border:0;border-radius:10px;padding:0 14px;font-weight:700;cursor:pointer}\n.mia-f button:disabled{opacity:.5;cursor:wait}\n.mia-pasea{display:flex;align-items:center;gap:6px;padding:6px 12px 0;font-size:11.5px;color:#9fb6cc;cursor:pointer;border-top:1px solid #1d3a58}\n.mia-pasea input{accent-color:#2f8cff}\n.mia-como{padding:4px 12px 10px;font-size:11.5px;color:#9fb6cc}\n.mia-como summary{cursor:pointer;color:#a8d3ff}\n.mia-como p{margin:6px 0}\n\n@media (max-width:760px){\n  .mia-btn{width:72px;height:92px}\n  #mia.abierto .mia-vuela{display:none}\n  .mia-panel{left:0;right:0;bottom:0;width:100%;height:min(82vh,640px);border-radius:16px 16px 0 0;padding-bottom:env(safe-area-inset-bottom)}\n}\n@media (prefers-reduced-motion:reduce){#mia *,#mia{animation:none!important;transition:none!important}.mia-pasea{display:none}}\n@media print{#mia{display:none}}\n"; document.head.appendChild(st);
  function iniciar() {
// ============================ MIA · asistente de MeteoIA en la portada ============================
// Mascota flotante (app/mia.webp) que abre un chat con el asistente local (mac/asistente_local.py + Ollama), publicado por el
// túnel de Cloudflare en MIA_URL. Mismo protocolo que el panel de la página Desarrollo (build/asistente_ia.js):
//   GET  /salud      → { ok, modelo, ollama, version }
//   POST /preguntar  → { respuesta, herramientas:[{nombre,pos}], segundos } o { error }
// La consulta va como text/plain para evitar la petición previa (OPTIONS). El límite de consultas por persona lo aplica el
// servidor (5 por minuto, 40 por día). Si el Mac está apagado, MIA lo dice y el resto de la portada sigue igual.
(function () {
  if (document.getElementById('mia')) return;   // una sola MIA por página
  const MIA_URL = 'https://asistente.meteoia.cl';
  // Base de las imágenes y enlaces: vacía en meteoia.cl; https://meteoia.cl/ cuando MIA se carga en otro sitio (app/mia_embed.js).
  const BASE = window.MIA_BASE || '';
  const EN = window.METEOIA_LANG === 'en';
  const T = EN ? {
    hola: 'Hi! I\'m MIA, the MeteoIA assistant.\nWhat are we planning today?', abrir: 'Talk to MIA, the MeteoIA assistant', cerrar: 'Close', ocultar: 'Hide MIA', volver: 'Show MIA, the MeteoIA assistant',
    sub: 'MeteoIA assistant · local AI', con: 'Connecting with MIA…', ok: 'Online', okMal: 'the AI engine is not responding',
    off: 'MIA is resting: she runs on a local computer that may be off or offline. Try again later.', reint: 'Retry',
    ph: 'Ask about a place and day, warnings, a bay or a route…', env: 'Send', esp: 'Checking the data…',
    perdi: 'Connection with MIA was lost', sinR: 'no answer in 3 min', vacio: 'No answer.',
    bienv: 'Hi! I\'m MIA, the MeteoIA assistant. I answer with the same data shown on this page: wind, sea state, warnings, port status and routes. Answers are in Spanish.',
    ej: ['How will the sea be in Valparaíso in three days?', 'Are there warnings for Talcahuano?', 'How will the wind be in Puerto Montt this weekend?', 'Can I sail from Puerto Montt today?'],
    como: 'How it works',
    txt: '<p>A language model running on a local computer (Ollama, no paid services) reads your question and calls MeteoIA tools: conditions at a point (Open-Meteo: ECMWF IFS wind, marine wave model), current and upcoming warnings, 5-day trend, port status and route comparison. The answer uses only that data and cites the source and time.</p><p>One question at a time (max. 5 per minute and 40 per day per person); each answer may take 10 to 40 s.</p><p><b>Reference information generated by AI from model data. It does not replace the official forecasts and warnings of the Chilean Navy.</b></p>',
    pasea: 'MIA wanders around the page', nombres: { condicion_punto: 'point conditions', avisos_vigentes: 'warnings', pronostico_bahia: 'WRF + AI', comparar_rutas: 'routes', tendencia_punto: 'trend', estado_puerto: 'port status' }
  } : {
    hola: '¡Hola! Soy MIA, la asistente de MeteoIA.\n¿Qué planificamos hoy?', abrir: 'Conversar con MIA, la asistente de MeteoIA', cerrar: 'Cerrar', ocultar: 'Ocultar a MIA', volver: 'Mostrar a MIA, la asistente de MeteoIA',
    sub: 'Asistente de MeteoIA · IA local', con: 'Conectando con MIA…', ok: 'En línea', okMal: 'el motor de IA no responde',
    off: 'MIA está descansando: corre en un equipo local que puede estar apagado o sin internet. Intente más tarde.', reint: 'Reintentar',
    ph: 'Pregunte por un lugar y día, avisos, una bahía o una ruta…', env: 'Enviar', esp: 'Consultando los datos…',
    perdi: 'Se perdió la conexión con MIA', sinR: 'sin respuesta en 3 min', vacio: 'Sin respuesta.',
    bienv: '¡Hola! Soy MIA, la asistente de MeteoIA. Respondo con los mismos datos de esta página: viento, estado del mar, avisos, estado de puerto y rutas.',
    ej: ['¿Cómo estará el mar en Valparaíso en tres días?', '¿Hay avisos vigentes para Talcahuano?', '¿Cómo estará el viento en Puerto Montt el fin de semana?', '¿Puedo zarpar hoy de Puerto Montt?'],
    como: 'Cómo funciona',
    txt: '<p>Un modelo de lenguaje que corre en un equipo local (Ollama, sin servicios de pago) interpreta la pregunta y llama a las herramientas de MeteoIA: condición en un punto (Open-Meteo: viento ECMWF IFS, oleaje del modelo marino), avisos vigentes y próximos, tendencia a 5 días, estado de puerto y comparación de rutas. La respuesta se redacta solo con esos datos y cita la fuente y la hora.</p><p>Atiende una consulta a la vez (máximo 5 por minuto y 40 al día por persona); cada respuesta puede tardar de 10 a 40 s. El estado del mar se expresa con la escala de la Armada.</p><p><b>Información referencial generada por IA con datos de modelos. No reemplaza los pronósticos ni los avisos oficiales de la Armada de Chile.</b></p>',
    pasea: 'MIA pasea por la página', nombres: { condicion_punto: 'condición en el punto', avisos_vigentes: 'avisos', pronostico_bahia: 'WRF + IA', comparar_rutas: 'rutas', tendencia_punto: 'tendencia', estado_puerto: 'estado de puerto' }
  };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const loc = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
  const ses = { get: k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) {} } };
  const evento = n => { try { window.mnEvento && mnEvento(n); } catch (e) {} };

  // ---- Mascota flotante y globo de saludo
  const raiz = document.createElement('div');
  raiz.id = 'mia'; raiz.dataset.i18n = 'no';
  raiz.innerHTML = `
    <div class="mia-vuela">
      <div class="mia-globo" hidden><span>${esc(T.hola)}</span><button type="button" class="mia-gx" aria-label="${esc(T.cerrar)}">✕</button></div>
      <button type="button" class="mia-btn" aria-haspopup="dialog" aria-expanded="false" aria-controls="miaPanel" title="${esc(T.abrir)}">
        <picture><source srcset="${BASE}app/mia.png" media="(prefers-reduced-motion: reduce)"><img src="${BASE}app/mia.webp" alt="${esc(T.abrir)}" width="125" height="160" decoding="async" draggable="false"></picture>
      </button>
      <button type="button" class="mia-ocultar" aria-label="${esc(T.ocultar)}" title="${esc(T.ocultar)}">✕</button>
    </div>
    <button type="button" class="mia-volver" aria-label="${esc(T.volver)}" title="${esc(T.volver)}" hidden><img src="${BASE}app/mia_avatar.png" alt="" width="36" height="36"></button>
    <section class="mia-panel" id="miaPanel" role="dialog" aria-modal="false" aria-labelledby="miaTit" hidden>
      <header class="mia-cab">
        <img src="${BASE}app/mia_avatar.png" alt="" width="40" height="40">
        <div><b id="miaTit">MIA</b><small>${esc(T.sub)}</small></div>
        <span class="mia-est" aria-live="polite"><i></i><em>${esc(T.con)}</em></span>
        <button type="button" class="mia-x" aria-label="${esc(T.cerrar)}" title="${esc(T.cerrar)} (Esc)">✕</button>
      </header>
      <div class="mia-chat" aria-live="polite"></div>
      <div class="mia-ej" hidden>${T.ej.map(t => `<button type="button">${esc(t)}</button>`).join('')}</div>
      <form class="mia-f" hidden><textarea rows="2" maxlength="1000" placeholder="${esc(T.ph)}" aria-label="${esc(T.ph)}"></textarea><button type="submit">${esc(T.env)}</button></form>
      <label class="mia-pasea"><input type="checkbox"> ${esc(T.pasea)}</label>
      <details class="mia-como"><summary>${esc(T.como)}</summary>${T.txt}</details>
    </section>`;
  document.body.appendChild(raiz);

  const vuela = raiz.querySelector('.mia-vuela'), btn = raiz.querySelector('.mia-btn'), globo = raiz.querySelector('.mia-globo'), panel = raiz.querySelector('.mia-panel'),
        chat = panel.querySelector('.mia-chat'), ej = panel.querySelector('.mia-ej'), form = panel.querySelector('.mia-f'),
        q = form.querySelector('textarea'), enviarBtn = form.querySelector('button'), est = panel.querySelector('.mia-est');
  const hist = [];
  let listo = false, ocupado = false, marcas = null;

  // Ocultar a MIA: queda solo un botón pequeño en la esquina para traerla de vuelta; se recuerda en este navegador.
  const volver = raiz.querySelector('.mia-volver');
  let oculta = loc.get('mia_oculta') === '1';
  function ponerOculta(v) {
    oculta = v; loc.set('mia_oculta', v ? '1' : '0');
    vuela.hidden = v; volver.hidden = !v; globo.hidden = true;
    raiz.classList.toggle('oculta', v);
    if (v && !panel.hidden) { panel.hidden = true; raiz.classList.remove('abierto'); btn.setAttribute('aria-expanded', 'false'); }
  }
  ponerOculta(oculta);
  raiz.querySelector('.mia-ocultar').onclick = e => { e.stopPropagation(); ponerOculta(true); volver.focus(); evento('mia_ocultar'); };
  volver.onclick = () => { ponerOculta(false); btn.focus(); };

  // Saludo una vez por sesión, a los 4 s, y se va solo a los 12 s.
  if (!ses.get('mia_globo')) setTimeout(() => {
    if (!panel.hidden || oculta) return;
    globo.hidden = false; ses.set('mia_globo', '1');
    setTimeout(() => { globo.hidden = true; }, 12000);
  }, 4000);
  globo.querySelector('.mia-gx').onclick = e => { e.stopPropagation(); globo.hidden = true; };
  globo.querySelector('span').onclick = () => abrir();

  btn.onclick = () => (panel.hidden ? abrir() : cerrar());
  panel.querySelector('.mia-x').onclick = () => cerrar();
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) cerrar(); });

  function abrir() {
    if (oculta) ponerOculta(false);
    panel.hidden = false; globo.hidden = true; raiz.classList.add('abierto'); btn.setAttribute('aria-expanded', 'true');
    paseo.aCasa();
    if (!chat.children.length) burbuja(T.bienv, 'mia-a');
    evento('mia');
    if (!listo) conectar(); else q.focus();
  }
  function cerrar() {
    panel.hidden = true; raiz.classList.remove('abierto'); btn.setAttribute('aria-expanded', 'false'); btn.focus();
    paseo.retomar(6000);
  }
  function estado(cls, html) { est.className = 'mia-est ' + cls; est.querySelector('em').innerHTML = html; }

  async function conectar() {
    estado('', esc(T.con));
    try {
      const r = await fetch(MIA_URL + '/salud', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const s = await r.json();
      listo = true;
      estado(s.ollama ? 'on' : 'mal', s.ollama ? esc(T.ok) : esc(T.okMal));
      form.hidden = false; if (chat.children.length < 2) ej.hidden = false;
      q.focus();
    } catch (e) {
      listo = false;
      estado('off', esc(T.off) + ` <button type="button" class="mia-reint">${esc(T.reint)}</button>`);
      est.querySelector('.mia-reint').onclick = conectar;
      form.hidden = true; ej.hidden = true;
    }
  }

  function burbuja(txt, cls) {
    const d = document.createElement('div'); d.className = 'mia-m ' + cls; d.textContent = txt;
    chat.appendChild(d); chat.scrollTop = chat.scrollHeight; return d;
  }

  // ---- MIA lleva el mapa de la portada a lo que se preguntó:
  //   ruta  → dibuja las alternativas (la recomendada en azul continuo) y encuadra el trayecto;
  //   aviso → ubica en el mapa el aviso de la lista «Alertas y avisos» (mismo efecto que hacerle clic);
  //   lugar → vuela a la bahía más cercana, abre su pronóstico marítimo en el mapa y en la tarjeta «Pronóstico marítimo».
  const hayMapa = () => typeof L !== 'undefined' && typeof map !== 'undefined';
  const km = (a1, o1, a2, o2) => { const r = Math.PI / 180, x = (o2 - o1) * r * Math.cos((a1 + a2) / 2 * r), y = (a2 - a1) * r; return 6371 * Math.hypot(x, y); };
  function capaMIA() { if (!marcas) marcas = L.layerGroup().addTo(map); marcas.clearLayers(); return marcas; }
  function destello(el) { if (!el) return; el.classList.remove('mia-foco'); void el.offsetWidth; el.classList.add('mia-foco'); setTimeout(() => el.classList.remove('mia-foco'), 3200); }
  function verElMapa() { try { if (typeof verMapa === 'function') verMapa(); } catch (e) {} }

  function dibujarRuta(rutas) {
    const g = capaMIA(), todos = [];
    [...rutas].sort((x, y) => x.recomendada - y.recomendada).forEach(r => {   // la recomendada queda encima
      if (!r.coords || r.coords.length < 2) return;
      L.polyline(r.coords, r.recomendada ? { color: '#3fa9f5', weight: 4.5, opacity: .95 } : { color: '#c9d9ea', weight: 2.5, opacity: .8, dashArray: '7 7' })
        .bindTooltip(esc(r.nombre) + (r.recomendada && rutas.length > 1 ? (EN ? ' (recommended)' : ' (recomendada)') : ''), { sticky: true }).addTo(g);
      todos.push(...r.coords);
    });
    if (!todos.length) return false;
    const ini = rutas[0].coords[0], fin = rutas[0].coords[rutas[0].coords.length - 1];
    [[ini, EN ? 'Departure' : 'Zarpe'], [fin, EN ? 'Arrival' : 'Recalada']].forEach(([q, t]) =>
      L.circleMarker(q, { radius: 7, color: '#0f2a44', weight: 2, fillColor: '#f2c230', fillOpacity: 1 }).bindTooltip(t, { direction: 'top' }).addTo(g));
    map.flyToBounds(L.latLngBounds(todos), { padding: [40, 40], maxZoom: 9, duration: .9 });
    verElMapa(); return true;
  }

  function mostrarAvisos(avisos) {
    const els = [...document.querySelectorAll('#listaAlertas .alerta[data-k^="a:"]')];
    const busca = a => els.find(e => { const k = e.dataset.k.slice(2).split('|'); return k[0] === a.tipo && k.slice(1).includes(a.zona); })
                    || els.find(e => e.dataset.k.slice(2).split('|')[0] === a.tipo);
    const orden = [...avisos].sort((x, y) => (x.estado === 'vigente' ? 0 : 1) - (y.estado === 'vigente' ? 0 : 1));
    const hallados = [...new Set(orden.map(busca).filter(Boolean))];
    if (!hallados.length) return false;
    capaMIA();                                         // quita la ruta o el lugar de la consulta anterior
    hallados[0].click();                               // ubica el aviso en el mapa, como al hacerle clic en la lista
    hallados.forEach(destello);
    hallados[0].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return true;
  }

  function irALugar(h) {
    const [n, la, lo] = h.pos, g = capaMIA();
    const bahias = (typeof PRON !== 'undefined' && PRON && PRON.items || []).filter(i => i.tipo === 'bahia' && Array.isArray(i.pos));
    const cerca = bahias.map(i => [km(la, lo, i.pos[0], i.pos[1]), i]).sort((x, y) => x[0] - y[0])[0];
    const it = cerca && cerca[0] <= 60 ? cerca[1] : null;
    const a = h.argumentos || {}, hoy = typeof hoyChile === 'function' ? hoyChile() : new Date().toISOString().slice(0, 10);
    const f = /^\d{4}-\d{2}-\d{2}$/.test(a.fecha || '') ? a.fecha : (typeof sumarDias === 'function' ? sumarDias(hoy, Math.max(0, +a.dias || 0)) : hoy);
    let html = `<b>${esc(it ? it.nombre : n)}</b>`;
    if (it) {
      let ps = (it.periodos || []).filter(q => q.fecha === f), dia = f;
      if (!ps.length) { ps = (it.periodos || []).filter(q => q.fecha >= hoy).slice(0, 2); dia = ps[0] && ps[0].fecha; }
      const etiqueta = dia ? new Date(dia + 'T12:00:00').toLocaleDateString(EN ? 'en-GB' : 'es-CL', { weekday: 'long', day: 'numeric', month: 'short' }) : '';
      const vc = q => typeof vientoCorto === 'function' ? vientoCorto(q) : (q.viento || '–'), mc = q => typeof marCorto === 'function' ? marCorto(q) : (q.mar || '–');
      html += `<div style="font-size:11.5px;color:#8fa7bf;margin:2px 0 6px">${EN ? 'Marine forecast' : 'Pronóstico marítimo'} · ${esc(etiqueta)}</div>` +
        (ps.length ? ps.map(q => `<div style="margin:3px 0"><span style="color:#8fa7bf">${esc(q.horario || '')}</span><br>${EN ? 'Wind' : 'Viento'} ${esc(vc(q))} · ${EN ? 'Sea' : 'Mar'} ${esc(mc(q))}</div>`).join('')
                   : `<div>${EN ? 'No forecast for that day.' : 'Sin pronóstico para ese día.'}</div>`) +
        `<div style="margin-top:6px"><a href="${BASE}pronosticos.html?lugar=${encodeURIComponent(it.codigo)}">${EN ? 'Full forecast →' : 'Ver pronóstico completo →'}</a></div>`;
      try {                                            // la tarjeta «Pronóstico marítimo» también pasa a esa bahía
        TAB = 'bahia'; LUGAR.bahia = it.codigo; pintarPron(); destello(document.getElementById('pronostico'));
      } catch (e) {}
    }
    const q = it ? it.pos : [la, lo];
    const m = L.circleMarker(q, { radius: 9, color: '#0f2a44', weight: 2, fillColor: '#3fa9f5', fillOpacity: .95 }).bindPopup(html, { maxWidth: 280 }).addTo(g);
    map.flyTo(q, Math.max(map.getZoom(), 9), { duration: .9 });
    map.once('moveend', () => m.openPopup());
    verElMapa(); return true;
  }

  // Elige qué mostrar: ruta, si no aviso, si no lugar. Devuelve la acción para el botón «Ver en el mapa».
  function accionMapa(herr) {
    if (!hayMapa()) return null;
    const ok = (herr || []).filter(h => !h.error);
    const r = ok.find(h => h.mapa && (h.mapa.rutas || []).length);
    if (r) return () => dibujarRuta(r.mapa.rutas);
    const av = ok.find(h => h.mapa && (h.mapa.avisos || []).length);
    if (av && document.querySelector('#listaAlertas .alerta[data-k^="a:"]')) return () => mostrarAvisos(av.mapa.avisos) || (av.pos && irALugar(av));
    const pt = [...ok].reverse().find(h => Array.isArray(h.pos) && isFinite(h.pos[1]) && isFinite(h.pos[2]));
    if (pt) return () => irALugar(pt);
    return null;
  }
  const esMovil = () => document.documentElement.clientWidth < 760;

  async function enviar(t) {
    t = (t || '').trim();
    if (!t || ocupado || !listo) return;
    ocupado = true; ej.hidden = true; enviarBtn.disabled = true;
    burbuja(t, 'mia-u'); q.value = '';
    const d = burbuja(T.esp, 'mia-a mia-espera');
    raiz.classList.add('pensando');
    try {
      const r = await fetch(MIA_URL + '/preguntar', { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ pregunta: t, historial: hist.slice(-6) }), signal: AbortSignal.timeout(180000) });
      const j = await r.json();
      d.classList.remove('mia-espera');
      d.textContent = j.respuesta || j.error || T.vacio;
      if (!j.respuesta) d.classList.add('mia-err');
      const herr = j.herramientas || [];
      const pie = [herr.map(x => T.nombres[x.nombre] || x.nombre).join(' → '), j.segundos ? `${String(j.segundos).replace('.', EN ? '.' : ',')} s` : ''].filter(Boolean).join(' · ');
      if (pie) { const p = document.createElement('div'); p.className = 'mia-h'; p.textContent = pie; d.appendChild(p); }
      if (j.respuesta) hist.push({ rol: 'usuario', texto: t }, { rol: 'asistente', texto: j.respuesta });
      const accion = j.respuesta ? accionMapa(herr) : null;
      if (accion) {
        const v = document.createElement('button'); v.type = 'button'; v.className = 'mia-ver'; v.textContent = EN ? 'Show on the map ↗' : 'Ver en el mapa ↗';
        v.onclick = () => { if (esMovil()) cerrar(); setTimeout(accion, esMovil() ? 250 : 0); };
        d.appendChild(v);
        if (!esMovil()) { try { accion(); } catch (e) {} }   // en pantalla grande el mapa queda a la vista: se muestra de inmediato
      }
      chat.scrollTop = chat.scrollHeight;
    } catch (e) {
      d.classList.remove('mia-espera'); d.classList.add('mia-err');
      d.textContent = `${T.perdi} (${e.name === 'TimeoutError' ? T.sinR : e.message}).`;
      conectar();
    } finally {
      ocupado = false; enviarBtn.disabled = false; raiz.classList.remove('pensando');
    }
  }
  window.MIA = { abrir, cerrar };   // otras partes de la página pueden abrir el chat (botón MIA de la página Desarrollo)
  form.onsubmit = e => { e.preventDefault(); enviar(q.value); };
  q.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(q.value); } });
  ej.querySelectorAll('button').forEach(b => { b.onclick = () => enviar(b.textContent); });


  // ---- Paseo: MIA se desplaza sola por la pantalla con movimiento suave (dirección con aceleración y frenado, flotación
  // vertical e inclinación según la velocidad). Hace pausas, se detiene al pasar el cursor o enfocarla, vuelve a su esquina
  // al abrir el chat y no pasea si la persona prefiere menos movimiento o desactiva la opción en el chat.
  const paseo = (function () {
    const menosMov = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    const chk = panel.querySelector('.mia-pasea input');
    let activo = loc.get('mia_pasea') !== '0';
    chk.checked = activo;
    let x = 0, y = 0, vx = 0, vy = 0, tx = 0, ty = 0, pausaHasta = 0, quieta = false, casa = true, ult = 0, t0 = performance.now(), espera = 0;
    const tam = () => ({ w: btn.offsetWidth || 94, h: btn.offsetHeight || 120 });
    const vw = () => document.documentElement.clientWidth, vh = () => window.innerHeight;
    const movil = () => vw() < 760;
        function puntoCasa() { const { w, h } = tam(); return [vw() - w - 12, vh() - h - 70]; }
    function nuevoDestino() {
      const { w, h } = tam(), W = vw(), H = vh(), m = 14;
      if (movil()) {   // en el celular solo recorre el borde derecho, para no tapar lo que se toca
        tx = W - w - 6 - Math.random() * 18;
        ty = H * 0.32 + Math.random() * (H * 0.62 - h - 70);
      } else {         // en pantalla grande pasea por toda la ventana bajo la cabecera, con preferencia por los bordes
        const borde = Math.random() < 0.55;
        tx = borde ? (Math.random() < 0.5 ? m + Math.random() * 90 : W - w - m - Math.random() * 90) : m + Math.random() * (W - w - 2 * m);
        ty = 150 + Math.random() * Math.max(40, H - h - 70 - 150);
      }
      // a veces vuelve a descansar a su esquina
      if (Math.random() < 0.18) [tx, ty] = puntoCasa();
    }
    function puede() { return activo && !menosMov.matches && panel.hidden && !vuela.hidden; }
    function pintar(ahora) {
      const vel = Math.hypot(vx, vy);
      const flota = Math.sin((ahora - t0) / 520) * (vel > 4 ? 5 : 3);
      const giro = Math.max(-12, Math.min(12, vx / 7));
      vuela.style.transform = `translate3d(${x.toFixed(1)}px, ${(y + flota).toFixed(1)}px, 0) rotate(${giro.toFixed(1)}deg)`;
      // el globo se abre hacia el lado con más espacio
      vuela.classList.toggle('izq', x < 260);
    }
    function paso(ahora) {
      const dt = Math.min(0.05, (ahora - (ult || ahora)) / 1000); ult = ahora;
      const enCasa = !puede();
      if (enCasa) [tx, ty] = puntoCasa();
      const dx = tx - x, dy = ty - y, d = Math.hypot(dx, dy);
      const vmax = enCasa && !casa ? 260 : (movil() ? 45 : 70);   // px/s: paseo tranquilo, regreso más rápido
      if (quieta || ahora < pausaHasta || (enCasa && d < 1)) {
        vx *= Math.pow(0.02, dt); vy *= Math.pow(0.02, dt);       // frena suave
      } else {
        const acel = enCasa ? 420 : 140;                          // px/s²: aceleración limitada, giros amplios
        const vlleg = Math.min(vmax, Math.sqrt(2 * acel * d) * 0.85);   // velocidad que permite frenar a tiempo
        const dvx = dx / (d || 1) * vlleg, dvy = dy / (d || 1) * vlleg;
        const fmax = acel * dt;
        let sx = dvx - vx, sy = dvy - vy; const sm = Math.hypot(sx, sy);
        if (sm > fmax) { sx = sx / sm * fmax; sy = sy / sm * fmax; }
        vx += sx; vy += sy;
        if (!enCasa && d < 6) { pausaHasta = ahora + 2500 + Math.random() * 6000; nuevoDestino(); }
      }
      x += vx * dt; y += vy * dt;
      const { w, h } = tam();                                     // nunca fuera de la ventana
      x = Math.max(4, Math.min(x, vw() - w - 4)); y = Math.max(4, Math.min(y, vh() - h - 8));
      casa = enCasa && d < 2;
      pintar(ahora);
      requestAnimationFrame(paso);
    }
    function iniciar() {
      [x, y] = puntoCasa(); [tx, ty] = [x, y];
      pausaHasta = performance.now() + 9000;     // primero saluda desde la esquina
      nuevoDestino();
      requestAnimationFrame(paso);
    }
    vuela.addEventListener('pointerenter', () => { quieta = true; });
    vuela.addEventListener('pointerleave', () => { quieta = false; });
    btn.addEventListener('focus', () => { if (btn.matches(':focus-visible')) quieta = true; });   // solo con teclado
    btn.addEventListener('blur', () => { quieta = false; });
    window.addEventListener('resize', () => { const { w, h } = tam(); x = Math.min(x, vw() - w - 6); y = Math.min(y, vh() - h - 10); nuevoDestino(); });
    chk.onchange = () => { activo = chk.checked; loc.set('mia_pasea', activo ? '1' : '0'); };
    if (document.readyState === 'complete') iniciar(); else window.addEventListener('load', iniciar);
    return {
      aCasa() { pausaHasta = 0; },
      retomar(ms) { pausaHasta = performance.now() + ms; nuevoDestino(); }
    };
  })();

  // ?mia en la dirección abre el chat directamente (útil para compartir el enlace).
  if (new URLSearchParams(location.search).has('mia')) abrir();
})();

  }
  if (document.body) iniciar(); else document.addEventListener('DOMContentLoaded', iniciar);
})();
