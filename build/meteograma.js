/* Meteograma del WRF propio: temperatura, nubosidad por nivel, precipitación y viento.
   Lee data/horario/<clave>.json, que escribe scripts/exportar_horario.py desde la corrida.
   La serie viene en UTC y se dibuja en hora de Chile continental. */
(function (global) {
  'use strict';

  var CHILE_UTC = -3;              // hora de Chile continental
  var W = 360;                     // ancho del lienzo; el SVG escala al ancho de la tarjeta
  var IZQ = 26, DER = 6;           // margen para la escala vertical
  var ALTO = { dia: 17, temp: 86, nube: 46, lluvia: 26, seco: 13, viento: 74, eje: 15 };

  var cache = {};

  function quitarTildes(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  function clave(nombre) {
    return quitarTildes(nombre).toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/^_+|_+$/g, '');
  }

  /* --- tiempo ------------------------------------------------------------ */
  // "2026-12-25 00:00:00" (UTC) -> instante en ms
  function desdeUTC(txt) {
    var m = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)/.exec(String(txt || ''));
    if (!m) return NaN;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  }
  // partes de la fecha en hora de Chile, sin depender del huso del navegador
  function enChile(ms) {
    var d = new Date(ms + CHILE_UTC * 3600000);
    return { a: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(),
             h: d.getUTCHours(), dow: d.getUTCDay() };
  }
  var DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

  /* --- sol: elevación, para sombrear la noche ---------------------------- */
  // Algoritmo corto de posición solar (NOAA simplificado). Basta para saber si es de noche.
  function elevacionSolar(ms, lat, lon) {
    var dias = ms / 86400000 - 10957.5;                       // días desde J2000.0
    var g = (357.529 + 0.98560028 * dias) * Math.PI / 180;    // anomalía media
    var q = 280.459 + 0.98564736 * dias;                      // longitud media
    var L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * Math.PI / 180;
    var e = (23.439 - 0.00000036 * dias) * Math.PI / 180;     // oblicuidad
    var dec = Math.asin(Math.sin(e) * Math.sin(L));           // declinación
    var ar = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
    var tsg = (18.697374558 + 24.06570982441908 * dias) % 24; // tiempo sidéreo de Greenwich
    var hs = (tsg * 15 + lon) * Math.PI / 180 - ar;           // ángulo horario
    var la = lat * Math.PI / 180;
    return Math.asin(Math.sin(la) * Math.sin(dec) +
                     Math.cos(la) * Math.cos(dec) * Math.cos(hs)) * 180 / Math.PI;
  }

  /* --- utilidades de dibujo ---------------------------------------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function coma(n, dec) {
    if (n == null || !isFinite(n)) return '–';
    return (dec ? Number(n).toFixed(dec) : String(Math.round(n))).replace('.', ',');
  }
  // curva suave de Catmull-Rom, convertida a Bézier cúbica
  function curva(pts) {
    if (!pts.length) return '';
    if (pts.length < 3) return 'M' + pts.map(function (p) { return p[0] + ' ' + p[1]; }).join('L');
    var d = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = pts[i ? i - 1 : 0], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      d += 'C' + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(1) + ' ' + (p1[1] + (p2[1] - p0[1]) / 6).toFixed(1) +
           ' ' + (p2[0] - (p3[0] - p1[0]) / 6).toFixed(1) + ' ' + (p2[1] - (p3[1] - p1[1]) / 6).toFixed(1) +
           ' ' + p2[0] + ' ' + p2[1];
    }
    return d;
  }
  // escala "bonita": extremos redondeados a un paso legible
  function escala(min, max, pasos) {
    if (!isFinite(min) || !isFinite(max)) return { min: 0, max: 1, paso: 1 };
    if (max - min < 1e-6) { min -= 1; max += 1; }
    var crudo = (max - min) / (pasos || 4), mag = Math.pow(10, Math.floor(Math.log(crudo) / Math.LN10));
    var n = crudo / mag, paso = (n >= 5 ? 10 : n >= 2 ? 5 : n >= 1 ? 2 : 1) * mag;
    return { min: Math.floor(min / paso) * paso, max: Math.ceil(max / paso) * paso, paso: paso };
  }
  // color de la temperatura, al estilo de las bandas de un meteograma
  var RAMPA = [[-5, '#4668c8'], [3, '#3f8fd0'], [9, '#35a79b'], [14, '#5fbf74'],
               [19, '#c3d048'], [24, '#efa73c'], [29, '#e3673e'], [35, '#c8364a']];
  function colorTemp(t) {
    if (t <= RAMPA[0][0]) return RAMPA[0][1];
    for (var i = 1; i < RAMPA.length; i++) {
      if (t <= RAMPA[i][0]) {
        var a = RAMPA[i - 1], b = RAMPA[i], f = (t - a[0]) / (b[0] - a[0]);
        return mezclar(a[1], b[1], f);
      }
    }
    return RAMPA[RAMPA.length - 1][1];
  }
  function mezclar(c1, c2, f) {
    var a = parseInt(c1.slice(1), 16), b = parseInt(c2.slice(1), 16), s = '#';
    for (var k = 16; k >= 0; k -= 8) {
      var v = Math.round(((a >> k) & 255) + (((b >> k) & 255) - ((a >> k) & 255)) * f);
      s += (v < 16 ? '0' : '') + v.toString(16);
    }
    return s;
  }
  var ROSA = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
  function rosa(g) { return ROSA[Math.round(((g % 360) + 360) % 360 / 22.5) % 16]; }
  function franjaNoche(x, px, i0, i1, y0, y1) {
    var a = Math.max(IZQ, x(i0) - px / 2), b = Math.min(W - DER, x(i1) + px / 2);
    if (b <= a) return '';
    return '<rect x="' + a.toFixed(1) + '" y="' + y0 + '" width="' + (b - a).toFixed(1) +
           '" height="' + (y1 - y0) + '" fill="#00040a" opacity=".62"/>';
  }

  /* --- el meteograma ------------------------------------------------------ */
  function dibujar(d, ahora) {
    var s = d.serie || {}, n = d.n || 0;
    var t0 = desdeUTC(d.inicio_utc);
    if (!n || !isFinite(t0)) return '<p class="mg-vacio">Esta bahía no trae serie horaria en la corrida.</p>';

    var AN = W - IZQ - DER, px = AN / (n - 1);            // ancho por hora
    var x = function (i) { return IZQ + i * px; };
    var lat = (d.punto && d.punto.lat) != null ? d.punto.lat : -33;
    var lon = (d.punto && d.punto.lon) != null ? d.punto.lon : -71;

    var P = s.precip || [], pMax = Math.max.apply(null, P.concat([0])), llueve = pMax > 0.05;
    var hLluvia = llueve ? ALTO.lluvia : ALTO.seco;
    var yDia = 0, yTemp = ALTO.dia, yNube = yTemp + ALTO.temp,
        yLluvia = yNube + ALTO.nube, yViento = yLluvia + hLluvia,
        yEje = yViento + ALTO.viento, H = yEje + ALTO.eje;

    var g = [], defs = [];

    /* fondo de la noche, en bloques continuos; separadores y nombres de día */
    var dia0 = null, iniDia = 0, etiquetas = [], cortes = [], noche = null;
    for (var i = 0; i < n; i++) {
      var ms = t0 + i * 3600000, c = enChile(ms), id = c.a * 10000 + c.m * 100 + c.d;
      if (dia0 === null) { dia0 = id; iniDia = i; }
      else if (id !== dia0) {
        etiquetas.push([iniDia, i - 1, enChile(t0 + iniDia * 3600000)]);
        cortes.push(i); dia0 = id; iniDia = i;
      }
      var oscuro = elevacionSolar(ms, lat, lon) < 0;
      if (oscuro && noche === null) noche = i;
      if (!oscuro && noche !== null) { g.push(franjaNoche(x, px, noche, i - 1, yTemp, yEje)); noche = null; }
    }
    if (noche !== null) g.push(franjaNoche(x, px, noche, n - 1, yTemp, yEje));
    etiquetas.push([iniDia, n - 1, enChile(t0 + iniDia * 3600000)]);

    for (var ci = 0; ci < cortes.length; ci++) {
      g.push('<line x1="' + x(cortes[ci]).toFixed(1) + '" y1="' + yDia + '" x2="' + x(cortes[ci]).toFixed(1) +
             '" y2="' + yEje + '" stroke="#355a80" stroke-width=".9"/>');
    }
    for (var e = 0; e < etiquetas.length; e++) {
      var a = etiquetas[e], cx = (x(a[0]) + x(a[1])) / 2, f = a[2];
      var findes = f.dow === 0 || f.dow === 6;
      if (x(a[1]) - x(a[0]) < 16) continue;
      g.push('<text x="' + cx.toFixed(1) + '" y="12" text-anchor="middle" class="mg-dia' +
             (findes ? ' fin' : '') + '">' + DIAS[f.dow] + ' ' + f.d + '/' + f.m + '</text>');
    }

    /* ---- temperatura ---- */
    var T = s.temp || [], esT = escala(Math.min.apply(null, T), Math.max.apply(null, T), 3);
    var yT = function (v) {
      return yTemp + ALTO.temp - 6 - (v - esT.min) / (esT.max - esT.min) * (ALTO.temp - 14);
    };
    for (var v = esT.min; v <= esT.max + 1e-6; v += esT.paso) {
      g.push('<line x1="' + IZQ + '" y1="' + yT(v).toFixed(1) + '" x2="' + (W - DER) + '" y2="' + yT(v).toFixed(1) +
             '" class="mg-rej"/><text x="' + (IZQ - 4) + '" y="' + (yT(v) + 3).toFixed(1) +
             '" text-anchor="end" class="mg-ejeY">' + coma(v) + '</text>');
    }
    var ptsT = T.map(function (v, i) { return [+x(i).toFixed(1), +yT(v).toFixed(1)]; });
    // relleno bajo la curva, teñido según la temperatura de cada banda
    defs.push('<linearGradient id="mgT" x1="0" y1="' + yT(esT.max).toFixed(1) + '" x2="0" y2="' +
      yT(esT.min).toFixed(1) + '" gradientUnits="userSpaceOnUse">' +
      [0, .25, .5, .75, 1].map(function (f) {
        return '<stop offset="' + (f * 100) + '%" stop-color="' +
          colorTemp(esT.max - f * (esT.max - esT.min)) + '" stop-opacity=".45"/>';
      }).join('') + '</linearGradient>');
    g.push('<path d="' + curva(ptsT) + 'L' + x(n - 1).toFixed(1) + ' ' + (yTemp + ALTO.temp - 6) +
           'L' + IZQ + ' ' + (yTemp + ALTO.temp - 6) + 'Z" fill="url(#mgT)"/>');
    g.push('<path d="' + curva(ptsT) + '" fill="none" stroke="#ffb46b" stroke-width="1.6" ' +
           'stroke-linejoin="round" stroke-linecap="round"/>');
    // máxima y mínima de cada día
    for (var e2 = 0; e2 < etiquetas.length; e2++) {
      var r = etiquetas[e2], iMax = r[0], iMin = r[0];
      for (var j = r[0]; j <= r[1]; j++) {
        if (T[j] > T[iMax]) iMax = j;
        if (T[j] < T[iMin]) iMin = j;
      }
      if (r[1] - r[0] < 4) continue;
      g.push('<text x="' + x(iMax).toFixed(1) + '" y="' + (yT(T[iMax]) - 4).toFixed(1) +
             '" text-anchor="middle" class="mg-mx">' + coma(T[iMax]) + '°</text>');
      g.push('<text x="' + x(iMin).toFixed(1) + '" y="' + (yT(T[iMin]) + 9).toFixed(1) +
             '" text-anchor="middle" class="mg-mn">' + coma(T[iMin]) + '°</text>');
    }

    /* ---- nubosidad por nivel ---- */
    var niveles = [['nube_alta', 'Alta'], ['nube_media', 'Media'], ['nube_baja', 'Baja']];
    var hFila = ALTO.nube / 3;
    for (var k = 0; k < 3; k++) {
      var col = s[niveles[k][0]] || [], yF = yNube + k * hFila;
      g.push('<rect x="' + IZQ + '" y="' + yF.toFixed(1) + '" width="' + AN + '" height="' +
             (hFila - 1).toFixed(1) + '" fill="#0d2136" stroke="#1e3a58" stroke-width=".5"/>');
      for (var i2 = 0; i2 < n; i2++) {
        var fr = (col[i2] || 0) / 100;
        if (fr > 0.02) {
          g.push('<rect x="' + (x(i2) - px / 2).toFixed(1) + '" y="' + yF.toFixed(1) + '" width="' +
                 px.toFixed(1) + '" height="' + (hFila - 1).toFixed(1) + '" fill="#dbe8f5" opacity="' +
                 (0.12 + fr * 0.78).toFixed(2) + '"/>');
        }
      }
      g.push('<text x="' + (IZQ - 4) + '" y="' + (yF + hFila / 2 + 2).toFixed(1) +
             '" text-anchor="end" class="mg-ejeY">' + niveles[k][1].slice(0, 1) + '</text>');
    }

    /* ---- precipitación ---- */
    var baseLL = yLluvia + hLluvia - 1;
    g.push('<line x1="' + IZQ + '" y1="' + baseLL + '" x2="' + (W - DER) + '" y2="' + baseLL + '" class="mg-rej"/>');
    if (llueve) {
      var tope = Math.max(1, Math.ceil(pMax));
      for (var i3 = 0; i3 < n; i3++) {
        if (!(P[i3] > 0.02)) continue;
        var hb = Math.max(1.2, P[i3] / tope * (hLluvia - 7));
        g.push('<rect x="' + (x(i3) - px * 0.42).toFixed(1) + '" y="' + (baseLL - hb).toFixed(1) +
               '" width="' + (px * 0.84).toFixed(1) + '" height="' + hb.toFixed(1) + '" fill="#4aa3ff" rx=".6"/>');
      }
      g.push('<text x="' + (IZQ - 4) + '" y="' + (yLluvia + 8) + '" text-anchor="end" class="mg-ejeY">' +
             coma(tope) + '</text>');
      g.push('<text x="' + (IZQ + 3) + '" y="' + (yLluvia + 8) + '" class="mg-rot">mm/h</text>');
    } else {
      g.push('<text x="' + (IZQ + 3) + '" y="' + (yLluvia + 9) + '" class="mg-rot">sin precipitación</text>');
    }

    /* ---- viento y rachas ---- */
    var V = s.viento || [], R = s.racha || [], D = s.dir || [];
    var vMax = Math.max.apply(null, V.concat(R).concat([5]));
    var esV = escala(0, vMax, 2);
    var yV = function (v) {
      return yViento + ALTO.viento - 1 - (v - esV.min) / (esV.max - esV.min) * (ALTO.viento - 15);
    };
    for (var v2 = esV.min; v2 <= esV.max + 1e-6; v2 += esV.paso) {
      g.push('<line x1="' + IZQ + '" y1="' + yV(v2).toFixed(1) + '" x2="' + (W - DER) + '" y2="' +
             yV(v2).toFixed(1) + '" class="mg-rej"/><text x="' + (IZQ - 4) + '" y="' + (yV(v2) + 3).toFixed(1) +
             '" text-anchor="end" class="mg-ejeY">' + coma(v2) + '</text>');
    }
    if (R.length) {
      var ptsR = R.map(function (v, i) { return [+x(i).toFixed(1), +yV(v).toFixed(1)]; });
      g.push('<path d="' + curva(ptsR) + 'L' + x(n - 1).toFixed(1) + ' ' + yV(esV.min).toFixed(1) +
             'L' + IZQ + ' ' + yV(esV.min).toFixed(1) + 'Z" fill="#2f8cff" opacity=".16"/>');
      g.push('<path d="' + curva(ptsR) + '" fill="none" stroke="#7fd0ff" stroke-width="1" ' +
             'stroke-dasharray="3 2" opacity=".85"/>');
    }
    var ptsV = V.map(function (v, i) { return [+x(i).toFixed(1), +yV(v).toFixed(1)]; });
    g.push('<path d="' + curva(ptsV) + '" fill="none" stroke="#2f8cff" stroke-width="1.7" ' +
           'stroke-linejoin="round" stroke-linecap="round"/>');
    // Flechas de dirección. Como en el resto del sitio, la punta indica hacia dónde
    // sopla el viento: la dirección del modelo es de dónde viene, de ahí el giro de 180°.
    var cada = px >= 9 ? 2 : px >= 6 ? 3 : 6;
    for (var i4 = 0; i4 < n; i4 += cada) {
      if (D[i4] == null) continue;
      g.push('<g transform="translate(' + x(i4).toFixed(1) + ',' + (yViento + 6) + ') rotate(' +
             ((Math.round(D[i4]) + 180) % 360) + ')"><path d="M0 -4.1L2.6 4.1L0 2.4L-2.6 4.1Z" ' +
             'fill="#9fb8d0"/></g>');
    }

    /* ---- eje de horas ---- */
    var paso = px >= 11 ? 3 : 6;
    for (var i5 = 0; i5 < n; i5++) {
      var ch = enChile(t0 + i5 * 3600000);
      if (ch.h % paso) continue;
      g.push('<line x1="' + x(i5).toFixed(1) + '" y1="' + yEje + '" x2="' + x(i5).toFixed(1) + '" y2="' +
             (yEje + 3) + '" stroke="#355a80" stroke-width=".8"/>');
      g.push('<text x="' + x(i5).toFixed(1) + '" y="' + (yEje + 12) + '" text-anchor="middle" class="mg-ejeX">' +
             (ch.h < 10 ? '0' : '') + ch.h + '</text>');
    }

    /* ---- línea del momento actual ---- */
    var iAhora = (ahora - t0) / 3600000;
    if (iAhora > 0 && iAhora < n - 1) {
      g.push('<line x1="' + x(iAhora).toFixed(1) + '" y1="' + yTemp + '" x2="' + x(iAhora).toFixed(1) +
             '" y2="' + yEje + '" stroke="#ffd166" stroke-width="1" stroke-dasharray="2 2" opacity=".9"/>');
    }

    return '<svg class="mg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Meteograma del modelo WRF para ' +
      esc(d.nombre) + '"><defs>' + defs.join('') + '</defs>' + g.join('') + '</svg>';
  }

  /* --- carga -------------------------------------------------------------- */
  var indice;   // promesa; se pide una sola vez por sesión
  // Otro sitio puede cargar este módulo y leer los datos desde meteoia.cl: basta con
  // fijar Meteograma.base antes de pedir una bahía (trombasmarinas.cl lo hace así).
  function raiz() { return (global.Meteograma && global.Meteograma.base) || ''; }
  function catalogo() {
    if (!indice) {
      indice = fetch(raiz() + 'data/horario/indice.json?t=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; });
    }
    return indice;
  }

  async function cargar(nombre) {
    var k = clave(nombre);
    if (!k) return null;
    if (Object.prototype.hasOwnProperty.call(cache, k)) return cache[k];
    // El índice evita pedir bahías que esta corrida no trae (la Antártica, por ejemplo).
    var cat = await catalogo();
    if (cat && cat.bahias && !cat.bahias[k]) { cache[k] = null; return null; }
    try {
      var r = await fetch(raiz() + 'data/horario/' + k + '.json?t=' + Date.now(), { cache: 'no-store' });
      cache[k] = r.ok ? await r.json() : null;
    } catch (e) { cache[k] = null; }
    return cache[k];
  }

  function pie(d) {
    var p = d.punto || {}, ini = String(d.inicio_utc || '').slice(0, 13).replace(' ', ' ');
    return 'WRF ' + esc(d.resolucion || '') + ' · corrida ' + esc(ini) + ' UTC · ' +
      esc(d.modelo || 'WRF') + (d.condiciones_iniciales ? ' · ' + esc(d.condiciones_iniciales) : '') +
      (p.lat != null ? ' · punto ' + Math.abs(p.lat).toFixed(2) + '° S ' + Math.abs(p.lon).toFixed(2) + '° O' : '') +
      ' · horas en hora de Chile continental';
  }

  global.Meteograma = { cargar: cargar, dibujar: dibujar, pie: pie, clave: clave, base: '' };
})(window);
