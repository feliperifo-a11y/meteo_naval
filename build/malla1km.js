// ---- Malla del WRF propio de 1 km en la bahía de Talcahuano (d04, desde
// 2026-12-20). Dibuja cada celda del modelo, sin interpolar, con el color del
// viento de la hora más cercana; un clic sobre una celda abre su serie cada 3 h.
// Datos: data/nubes_mia/talcahuano/wrf_grilla_1km.json (extraer_grilla_talcahuano.py).
// Uso: const capa = instalarMalla1km(map, { activa: () => true, leyenda: true });
function instalarMalla1km(map, opc = {}) {
  const activa = opc.activa || (() => true);
  const URL_M1 = 'data/nubes_mia/talcahuano/wrf_grilla_1km.json';
  const CAJA = L.latLngBounds([-36.94, -73.38], [-36.50, -72.83]);
  const ESC = [[0, [59, 31, 158]], [5, [34, 83, 214]], [10, [31, 162, 224]], [15, [33, 199, 154]], [20, [155, 226, 60]], [25, [245, 226, 58]], [30, [245, 154, 35]], [35, [229, 57, 53]], [40, [178, 31, 208]]];
  const color = v => { if (v >= 40) return ESC[8][1]; for (let i = 1; i < ESC.length; i++) if (v <= ESC[i][0]) { const [a, ca] = ESC[i - 1], [b, cb] = ESC[i], t = (v - a) / (b - a); return ca.map((c, k) => Math.round(c + (cb[k] - c) * t)); } return ESC[0][1]; };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const P16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
  const card = g => P16[Math.floor(((g % 360) + 371.25) / 22.5) % 16];
  const gm = (v, h) => { const a = Math.abs(v); let g = Math.floor(a), m = Math.round((a - g) * 600) / 10; if (m >= 60) { g++; m = 0; } return `${g}°${m.toFixed(1).replace('.', ',')}' ${h}`; };
  const ciclo = c => { const m = String(c || '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})/); return m ? `${m[3]}/${m[2]} ${m[4]}Z` : esc(c || '–'); };
  const fmtH = new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', weekday: 'short', day: 'numeric', hour: '2-digit', hour12: false });
  const hCorta = t => { const p = Object.fromEntries(fmtH.formatToParts(t).map(x => [x.type, x.value])); return `${p.weekday.replace('.', '')} ${p.day}, ${p.hour} h`; };

  if (!document.getElementById('cssMalla1')) {
    const st = document.createElement('style'); st.id = 'cssMalla1';
    st.textContent = `.mt1 .leaflet-popup-content-wrapper,.mt1 .leaflet-popup-tip,.mt1 th{background:rgba(10,26,44,.97);color:#e8f1fb}
.mt1 .leaflet-popup-content-wrapper{border:1px solid #1e3a58;border-radius:10px;box-shadow:0 6px 18px rgba(0,0,0,.4)}
.mt1 .leaflet-popup-content{margin:9px 11px;font-size:12px;line-height:1.4}.mt1 a.leaflet-popup-close-button{color:#93a9c0}.mt1 small{color:#93a9c0}
.mt1 .tb{max-height:190px;overflow-y:auto;margin-top:6px}.mt1 table{width:100%;border-collapse:collapse;font-size:11.5px}
.mt1 th{position:sticky;top:0;color:#93a9c0;font-weight:600;text-align:right;padding:2px 4px}.mt1 th:first-child,.mt1 td:first-child{text-align:left}
.mt1 td{text-align:right;padding:2px 4px;border-top:1px solid rgba(255,255,255,.08);white-space:nowrap}
.leyM1{position:absolute;left:10px;bottom:80px;z-index:850;background:rgba(10,26,44,.92);color:#e8f1fb;border:1px solid #1e3a58;border-radius:10px;padding:6px 10px 5px;font-size:11.5px;width:min(240px,calc(100% - 20px));pointer-events:none}
.leyM1 .b{height:9px;border-radius:5px;margin:4px 0 2px;background:linear-gradient(90deg,#3b1f9e 0%,#2253d6 12.5%,#1fa2e0 25%,#21c79a 37.5%,#9be23c 50%,#f5e23a 62.5%,#f59a23 75%,#e53935 87.5%,#b21fd0 100%)}
.leyM1 .e{display:flex;justify-content:space-between;font-size:10px;color:#c9d9ea}.leyM1 small{color:#93a9c0}`;
    document.head.appendChild(st);
  }
  if (!map.getPane('mallaPane')) { const p = map.createPane('mallaPane'); p.style.zIndex = 338; p.style.pointerEvents = 'none'; p.style.opacity = 0.8; }
  let ley = null;
  if (opc.leyenda) { ley = document.createElement('div'); ley.className = 'leyM1'; ley.hidden = true; map.getContainer().appendChild(ley); }

  let D = null, carga = null, sel = -1, sinDatos = false;
  const vigente = () => D && Date.now() <= D.t0 + (D.n - 1) * 36e5;
  const hora = () => D ? Math.max(0, Math.min(D.n - 1, Math.round((Date.now() - D.t0) / 36e5))) : 0;
  const cargar = () => {
    if (!carga) carga = fetch(`${URL_M1}?t=${Date.now()}`, { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(d => {
      const z = d.zonas && d.zonas.tal; if (!z) throw new Error('sin zona');
      D = Object.assign({ ciclo: d.ciclo, t0: Date.parse(d.t0), n: d.horas }, z); capa._dib();
    }).catch(() => { D = null; sinDatos = true; capa._dib(); });
    return carga;
  };
  const popup = L.popup({ className: 'mt1', maxWidth: 250, minWidth: 220, autoPanPadding: [14, 14] });
  popup.on('remove', () => { sel = -1; capa._dib(); });

  const Capa = L.Layer.extend({
    onAdd(m) { this._m = m; this._c = L.DomUtil.create('canvas', ''); this._c.style.position = 'absolute'; m.getPane('mallaPane').appendChild(this._c); m.on('moveend zoomend resize', this._dib, this); this._dib(); },
    onRemove(m) { m.off('moveend zoomend resize', this._dib, this); this._c.remove(); this._m = null; m.closePopup(popup); if (ley) ley.hidden = true; },
    _dib() {
      const m = this._m; if (!m) return;
      const sz = m.getSize(), c = this._c, r = window.devicePixelRatio || 1;
      c.width = sz.x * r; c.height = sz.y * r; c.style.width = sz.x + 'px'; c.style.height = sz.y + 'px';
      L.DomUtil.setPosition(c, m.containerPointToLayerPoint([0, 0]));
      const ctx = c.getContext('2d'); ctx.scale(r, r); ctx.clearRect(0, 0, sz.x, sz.y);
      let pinta = false;
      if (activa() && m.getBounds().intersects(CAJA)) {
        if (!D && m.getZoom() >= 7) cargar();
        const p0 = m.latLngToContainerPoint(CAJA.getNorthWest()), p1 = m.latLngToContainerPoint(CAJA.getSouthEast());
        if (vigente() && m.getZoom() >= 9) {
          pinta = true;
          const h = hora(), dla = (parseFloat(D.resolucion) || 1) / 111.19 / 2 * 1.2, fino = m.getZoom() >= 11;
          ctx.lineWidth = 0.5; ctx.strokeStyle = 'rgba(255,255,255,.3)';
          const caja = k => { const [la, lo] = D.celdas[k], dlo = dla / Math.cos(la * Math.PI / 180); return [m.latLngToContainerPoint([la + dla, lo - dlo]), m.latLngToContainerPoint([la - dla, lo + dlo])]; };
          for (let k = 0; k < D.celdas.length; k++) {
            const v = D.vel[k][h]; if (v == null) continue;
            const [a, b] = caja(k); if (b.x < 0 || b.y < 0 || a.x > sz.x || a.y > sz.y) continue;
            ctx.fillStyle = `rgb(${color(v).join(',')})`; ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
            if (fino) ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
          }
          if (sel >= 0) { const [a, b] = caja(sel); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); }
          flechas(ctx, sz, h);
          if (ley) ley.innerHTML = `<b>Viento WRF ${esc(D.resolucion)} (kt)</b> <small>${hCorta(new Date(D.t0 + h * 36e5))} Chile</small><div class="b"></div><div class="e"><span>0</span><span>10</span><span>20</span><span>30</span><span>40+</span></div><small>Flechas: hacia donde sopla; largo según intensidad</small>`;
        }
        ctx.setLineDash([6, 4]); ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.strokeRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y); ctx.setLineDash([]);
        if (p1.x - p0.x > 50) { ctx.font = '600 11px system-ui,sans-serif'; ctx.fillStyle = '#fff'; ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = 3;
          ctx.fillText(sinDatos ? 'WRF 1 km · sin datos publicados todavía' : D && !vigente() ? 'WRF 1 km · corrida vencida' : !D ? 'WRF 1 km · cargando…' : m.getZoom() >= 9 ? 'WRF 1 km · clic en una celda' : 'WRF 1 km · acerque para ver la malla', p0.x + 3, p0.y - 5); ctx.shadowBlur = 0; }
      }
      if (ley) ley.hidden = !pinta;
    }
  });
  const capa = new Capa();

  // Flechas de dirección. Las celdas se agrupan en casillas de pantalla de ~40 px
  // y cada casilla dibuja una flecha con el promedio vectorial de sus celdas, así
  // el mapa no se satura al alejarse y al acercarse queda una flecha por celda.
  // D.dir viene en decenas de grados (dirección de donde sopla, como el meteograma).
  function flechas(ctx, sz, h) {
    const m = capa._m, P = 40, cas = new Map(), rad = Math.PI / 180;
    for (let k = 0; k < D.celdas.length; k++) {
      const v = D.vel[k][h], d = D.dir[k][h]; if (v == null || d == null) continue;
      const p = m.latLngToContainerPoint(D.celdas[k]); if (p.x < 0 || p.y < 0 || p.x > sz.x || p.y > sz.y) continue;
      const clave = Math.floor(p.x / P) + ',' + Math.floor(p.y / P), hacia = (d * 10 + 180) * rad;
      let c = cas.get(clave); if (!c) cas.set(clave, c = { x: 0, y: 0, e: 0, n: 0, v: 0, k: 0 });
      c.x += p.x; c.y += p.y; c.e += Math.sin(hacia) * v; c.n += Math.cos(hacia) * v; c.v += v; c.k++;
    }
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const c of cas.values()) {
      const x = c.x / c.k, y = c.y / c.k, vm = c.v / c.k, mod = Math.hypot(c.e, c.n);
      if (vm < 1 || mod < 1e-6) continue;   // calma: sin flecha
      const ux = c.e / mod, uy = -c.n / mod, L2 = 10 + Math.min(vm, 40) * 0.45;
      const x0 = x - ux * L2 / 2, y0 = y - uy * L2 / 2, x1 = x + ux * L2 / 2, y1 = y + uy * L2 / 2;
      const punta = () => { ctx.beginPath(); ctx.moveTo(x1 + ux * 2, y1 + uy * 2); ctx.lineTo(x1 - ux * 6 - uy * 4, y1 - uy * 6 + ux * 4); ctx.lineTo(x1 - ux * 6 + uy * 4, y1 - uy * 6 - ux * 4); ctx.closePath(); };
      // Halo oscuro primero, para que la flecha se lea sobre cualquier color de la escala.
      ctx.strokeStyle = 'rgba(6,16,28,.85)'; ctx.fillStyle = 'rgba(6,16,28,.85)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); punta(); ctx.stroke(); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.fillStyle = '#fff'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); punta(); ctx.fill();
    }
    ctx.restore();
  }

  function html(k) {
    const [la, lo] = D.celdas[k], h0 = hora(), tierra = D.tierra && D.tierra[k], f = [];
    const vv = D.vel[k].slice(h0, h0 + 25).filter(x => x != null), rr = D.raf[k].slice(h0, h0 + 25).filter(x => x != null);
    for (let h = h0; h < D.n; h += 3) { const v = D.vel[k][h], d = D.dir[k][h], g = D.raf[k][h];
      f.push(`<tr><td>${hCorta(new Date(D.t0 + h * 36e5))}</td><td>${v ?? '–'}</td><td>${d == null ? '–' : card(d * 10)}</td><td>${g ?? '–'}</td></tr>`); }
    return `<b>WRF propio ${esc(D.resolucion)}</b> · celda de ${tierra ? 'tierra' : 'mar'}<br>${gm(la, 'S')}, ${gm(lo, 'W')}` +
      (vv.length ? `<br>Próximas 24 h: viento ${Math.min(...vv)}–${Math.max(...vv)} kt${rr.length ? `, rachas hasta ${Math.max(...rr)} kt` : ''}` : '') +
      `<div class="tb"><table><tr><th>Hora Chile</th><th>kt</th><th>Dir.</th><th>Racha</th></tr>${f.join('')}</table></div>` +
      `<small>Corrida ${ciclo(D.ciclo)} · WRF 4.8.1 con GFS 0,25° · valor de la celda, sin interpolar</small>`;
  }
  map.on('click', e => {
    if (!capa._m || !activa() || !vigente() || map.getZoom() < 9 || !CAJA.contains(e.latlng)) return;
    const t = e.originalEvent && e.originalEvent.target; if (t && t.closest && t.closest('.leaflet-interactive,.leaflet-marker-icon')) return;
    const cl = Math.cos(e.latlng.lat * Math.PI / 180); let k = -1, bd = Infinity;
    D.celdas.forEach(([la, lo], i) => { const d = (la - e.latlng.lat) ** 2 + ((lo - e.latlng.lng) * cl) ** 2; if (d < bd) { bd = d; k = i; } });
    if (k < 0) return;
    sel = k; capa._dib(); popup.setLatLng(e.latlng).setContent(html(k)).openOn(map);
  });
  return capa;
}
