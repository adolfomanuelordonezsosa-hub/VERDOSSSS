/* =====================================================================
   MONITOR DE RIESGO POR LLUVIAS – BAJA CALIFORNIA  ·  Frontend
   ===================================================================== */
(() => {
  'use strict';

  // ------------------------------------------------------------ estado
  const S = {
    data: null,
    municipio: 'Tijuana',
    periodo: 'todo',
    fuente: 'todas',
    categoria: 'todas',
    tipo: null,          // filtro por tipo de incidente (clic en barra)
    grupo: null,         // filtro por grupo (clic en barra)
    modulo: 'ejecutivo',
    capa: 'incidentes',
    ventana: 'prox24',
    puntos: false,
    base: 'claro',
    introLista: false,
    enfocado: false,
    grupoLondres: null,
    primeraCarga: true,
  };

  const VENTANAS = { pasado24: 'últimas 24 h', prox24: 'próximas 24 h', prox72: 'próximas 72 h' };
  const VISTAS = {
    'Todo BC': { c: [31.2, -115.8], z: 7 },
    'Tijuana': { c: [32.47, -116.95], z: 11 },
    'Playas de Rosarito': { c: [32.3, -117.0], z: 11 },
    'Tecate': { c: [32.5, -116.55], z: 11 },
    'Ensenada': { c: [31.6, -116.4], z: 9 },
    'Mexicali': { c: [32.45, -115.3], z: 10 },
    'San Quintín': { c: [30.5, -115.8], z: 9 },
    'San Felipe': { c: [30.9, -114.9], z: 9 },
  };
  const GRAD_INCIDENTES = { 0.0: '#2fa84f', 0.3: '#7cc242', 0.5: '#d9e021', 0.68: '#ffd42a', 0.82: '#ff8a1e', 1.0: '#e0181b' };
  const GRAD_VIDAS = { 0.0: '#fde0b6', 0.35: '#fdae61', 0.6: '#f46d43', 0.8: '#d73027', 1.0: '#7f0000' };
  const GRAD_LLUVIA = { 0.1: '#cde2fb', 0.35: '#86b6ef', 0.6: '#3987e5', 0.8: '#1c5cab', 1.0: '#0d366b' };

  // ------------------------------------------------------------ utilidades
  const $ = s => document.querySelector(s);
  const fmt = n => (n == null ? '–' : Number(n).toLocaleString('es-MX'));
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = u => (/^https?:\/\//i.test(u || '') ? u : null);
  const G = id => (S.data.catalogo.grupos[id] || S.data.catalogo.grupos.otros);
  const countBy = (arr, fn) => {
    const m = new Map();
    for (const x of arr) for (const k of [].concat(fn(x))) if (k != null && k !== '') m.set(k, (m.get(k) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const sumBy = (arr, fn) => arr.reduce((a, x) => a + (fn(x) || 0), 0);
  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 1800); }
  function copiar(txt) {
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast('Copiado'), () => {
      const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('Copiado'); } catch (e) { toast('No se pudo copiar'); }
      ta.remove();
    });
  }
  function hace(iso) {
    if (!iso) return '—';
    const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
    if (s < 60) return 'hace unos segundos';
    if (s < 3600) return `hace ${Math.round(s / 60)} min`;
    return `hace ${Math.round(s / 3600)} h`;
  }
  const fechaCorta = iso => {
    if (!iso) return 's/f';
    const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
    return d.toLocaleDateString('es-MX', { month: 'short', year: 'numeric' });
  };
  const fechaHora = iso => iso ? new Date(iso).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  function distM(a, b) {
    const R = 6371000, toR = Math.PI / 180;
    const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  // ------------------------------------------------------------ filtrado
  function filtrar(opts = {}) {
    const ahora = new Date();
    const anio = ahora.getFullYear();
    return S.data.incidentes.filter(i => {
      if (S.municipio !== 'Todo BC' && i.municipio !== S.municipio) return false;
      if (S.fuente !== 'todas' && i.fuente !== S.fuente) return false;
      if (S.categoria !== 'todas' && !i.categorias.includes(Number(S.categoria))) return false;
      if (!opts.sinTipo && S.tipo && !i.tipos.includes(S.tipo)) return false;
      if (!opts.sinGrupo && S.grupo && !i.grupos.includes(S.grupo)) return false;
      if (S.periodo !== 'todo') {
        if (!i.fecha) return false;
        const f = new Date(i.fecha + 'T12:00:00');
        if (S.periodo === 'anio' && f.getFullYear() !== anio) return false;
        if (S.periodo === '12m' && (ahora - f) > 365 * 864e5) return false;
        if (S.periodo === '5a' && f.getFullYear() < anio - 4) return false;
      }
      return true;
    });
  }

  // Lugares críticos: colonias ordenadas por severidad acumulada
  function colonias(lista) {
    const m = new Map();
    for (const i of lista) {
      const k = i.colonia + '|' + i.municipio;
      const c = m.get(k) || { colonia: i.colonia, municipio: i.municipio, n: 0, sev: 0, muertes: 0, personas: 0, pts: [], calles: new Map(), grupos: new Map() };
      c.n++; c.sev += i.severidad; c.muertes += i.muertes; c.personas += i.personas;
      if (i.lat != null) c.pts.push([i.lat, i.lng]);
      if (i.calle) c.calles.set(i.calle, (c.calles.get(i.calle) || 0) + 1);
      c.grupos.set(i.grupo, (c.grupos.get(i.grupo) || 0) + 1);
      m.set(k, c);
    }
    return [...m.values()].filter(c => c.colonia !== 'Sin colonia').sort((a, b) => b.sev - a.sev || b.n - a.n);
  }

  // Puntos recurrentes: reportes a menos de 300 m entre sí
  function puntosRecurrentes(lista, radio = 300) {
    const pts = lista.filter(i => i.lat != null).slice().sort((a, b) => b.severidad - a.severidad);
    const usado = new Set(); const out = [];
    for (const p of pts) {
      if (usado.has(p.id)) continue;
      const grupo = pts.filter(q => !usado.has(q.id) && distM(p, q) <= radio);
      if (grupo.length < 2) continue;
      grupo.forEach(q => usado.add(q.id));
      const lat = sumBy(grupo, q => q.lat) / grupo.length, lng = sumBy(grupo, q => q.lng) / grupo.length;
      const col = countBy(grupo, q => q.colonia)[0][0];
      const calle = (countBy(grupo.filter(q => q.calle), q => q.calle)[0] || [''])[0];
      const tipo = countBy(grupo, q => q.tipos)[0][0];
      out.push({ lat, lng, n: grupo.length, colonia: col, calle, tipo, muertes: sumBy(grupo, q => q.muertes), sev: sumBy(grupo, q => q.severidad), anios: [...new Set(grupo.map(q => q.anio).filter(Boolean))].sort() });
    }
    return out.sort((a, b) => b.sev - a.sev);
  }

  // ------------------------------------------------------------ lluvia
  function puntosLluviaMunicipio() {
    const pts = (S.data.lluvia.puntos || []).filter(p => p.tipo !== 'malla');
    if (S.municipio === 'Todo BC') return pts.filter(p => p.tipo === 'municipio');
    const zonas = pts.filter(p => p.municipio === S.municipio && p.tipo === 'zona');
    return zonas.length ? zonas : pts.filter(p => p.municipio === S.municipio);
  }
  function nivelLluvia() {
    const pts = puntosLluviaMunicipio();
    if (!pts.length) return { id: 'nd', nombre: 'Pronóstico no disponible', ico: '?', det: S.data.lluvia.error ? 'No se pudo consultar el servicio meteorológico.' : 'Esperando datos meteorológicos…' };
    const U = S.data.umbrales;
    const maxP = pts.reduce((a, p) => (p.prox24 > a.prox24 ? p : a), pts[0]);
    const maxH = pts.reduce((a, p) => (p.pasado24 > a.pasado24 ? p : a), pts[0]);
    const v = Math.max(maxP.prox24, maxH.pasado24);
    const prob = Math.max(...pts.map(p => p.prob || 0));
    let id = 'normal', nombre = 'Sin lluvia significativa', ico = '✓';
    if (v >= U.emergencia) { id = 'emergencia'; nombre = 'Emergencia por lluvia'; ico = '!!'; }
    else if (v >= U.alerta) { id = 'alerta'; nombre = 'Alerta por lluvia'; ico = '!'; }
    else if (v >= U.vigilancia) { id = 'vigilancia'; nombre = 'Vigilancia'; ico = 'i'; }
    const zona = maxP.prox24 > 0 ? ` (${maxP.nombre})` : '';
    const det = `Próx. 24 h: hasta <b>${fmt(maxP.prox24)} mm</b>${esc(zona)} · Últimas 24 h: ${fmt(maxH.pasado24)} mm · Prob. máx. ${prob}%`;
    return { id, nombre, ico, det, v, maxP, maxH, prob };
  }

  // ------------------------------------------------------------ mapa
  let map, heat, dots, rainLabels, critLayer, baseLayers = [];
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  const ATTR = 'Mapa: Esri, HERE, Garmin, &copy; OpenStreetMap · Lluvia: Open-Meteo';
  const BASES = {
    claro: { base: 'Canvas/World_Light_Gray_Base', ref: 'Canvas/World_Light_Gray_Reference', max: 16 },
    oscuro: { base: 'Canvas/World_Dark_Gray_Base', ref: 'Canvas/World_Dark_Gray_Reference', max: 16 },
    satelite: { base: 'World_Imagery', ref: 'Reference/World_Boundaries_and_Places', max: 18 },
  };

  function ponerBase() {
    baseLayers.forEach(l => map.removeLayer(l)); baseLayers = [];
    const b = BASES[S.base];
    const opt = z => ({ maxNativeZoom: b.max, maxZoom: 19, attribution: z ? ATTR : '', crossOrigin: true });
    baseLayers.push(L.tileLayer(ESRI + b.base + '/MapServer/tile/{z}/{y}/{x}', opt(true)).addTo(map));
    baseLayers.push(L.tileLayer(ESRI + b.ref + '/MapServer/tile/{z}/{y}/{x}', { ...opt(false), pane: 'etiquetas' }).addTo(map));
    document.body.dataset.base = S.base;
  }

  function initMapa() {
    map = L.map('map', { zoomControl: false, attributionControl: true, preferCanvas: true, zoomSnap: 0.25, wheelPxPerZoomLevel: 90 });
    L.control.zoom({ position: 'topright' }).addTo(map);
    L.control.scale({ position: 'bottomright', imperial: false, maxWidth: 140 }).addTo(map);
    const Norte = L.Control.extend({ options: { position: 'topright' }, onAdd() {
      const d = L.DomUtil.create('div', 'norte');
      d.innerHTML = '<svg viewBox="0 0 40 40" aria-label="Norte"><circle cx="20" cy="20" r="18"/><path d="M20 6l6 16h-12z" class="n1"/><path d="M20 34l-6-12h12z" class="n2"/><text x="20" y="15.5" text-anchor="middle">N</text></svg>';
      return d; } });
    new Norte().addTo(map);
    map.createPane('etiquetas'); map.getPane('etiquetas').style.zIndex = 430; map.getPane('etiquetas').style.pointerEvents = 'none';
    map.createPane('puntos'); map.getPane('puntos').style.zIndex = 450;
    map.createPane('critico'); map.getPane('critico').style.zIndex = 620;
    S._rend = L.canvas({ pane: 'puntos', padding: 0.3 });
    ponerBase();
    dots = L.layerGroup().addTo(map);
    rainLabels = L.layerGroup().addTo(map);
    critLayer = L.layerGroup().addTo(map);
    const v = VISTAS[S.municipio]; map.setView(v.c, v.z);
    let t; map.on('zoomend', () => { clearTimeout(t); t = setTimeout(() => S.data && pintarMapa(filtrar()), 60); });
  }

  // Radio del calor según el zoom: se ve continuo de lejos y detallado de cerca
  function radioCalor() {
    const z = map.getZoom();
    return Math.round(Math.max(14, Math.min(55, 24 * Math.pow(1.32, z - 11))));
  }

  function pintarMapa(lista) {
    if (heat) { map.removeLayer(heat); heat = null; }
    rainLabels.clearLayers();
    const r = radioCalor();
    let pts = [], opt = { radius: r, blur: Math.round(r * 0.9), minOpacity: 0.3, maxZoom: 13 };
    if (S.capa === 'incidentes') {
      pts = lista.filter(i => i.lat != null).map(i => [i.lat, i.lng, 0.45 + i.severidad / 18]);
      opt = { ...opt, gradient: GRAD_INCIDENTES, max: 1.25 };
    } else if (S.capa === 'vidas') {
      pts = lista.filter(i => i.lat != null && (i.fatal || i.grupos.includes('personas')))
        .map(i => [i.lat, i.lng, i.fatal ? 1 : 0.5]);
      opt = { ...opt, gradient: GRAD_VIDAS, max: 1.1, radius: Math.round(r * 1.15), blur: r };
    } else {
      const U = S.data.umbrales;
      const lp = S.data.lluvia.puntos || [];
      const tope = Math.max(U.alerta, ...lp.map(p => p[S.ventana] || 0));
      pts = lp.filter(p => (p[S.ventana] || 0) > 0).map(p => [p.lat, p.lng, (p[S.ventana] || 0) / tope]);
      const z = map.getZoom();
      opt = { radius: z >= 10 ? 80 : 50, blur: z >= 10 ? 70 : 42, minOpacity: 0.15, maxZoom: 9, gradient: GRAD_LLUVIA, max: 1 };
      lp.filter(p => p.tipo !== 'malla').forEach(p => {
        if (S.municipio !== 'Todo BC' && p.municipio !== S.municipio && p.tipo === 'zona') return;
        if (S.municipio !== 'Todo BC' && p.municipio === S.municipio && p.tipo === 'municipio' && lp.some(z => z.tipo === 'zona' && z.municipio === S.municipio)) return;
        const html = `<span class="rain-label">${fmt(p[S.ventana])} mm${p.tipo === 'municipio' ? ` <small>${esc(p.nombre)}</small>` : ''}</span>`;
        L.marker([p.lat, p.lng], { icon: L.divIcon({ className: '', html, iconSize: null }), interactive: false, keyboard: false }).addTo(rainLabels);
      });
    }
    if (pts.length) {
      heat = L.heatLayer(pts, opt).addTo(map);
      if (heat._canvas) heat._canvas.style.opacity = S.capa === 'lluvia' ? '0.6' : (S.base === 'satelite' ? '0.78' : '0.9');
    }
    pintarPuntos(lista);
    pintarLeyenda();
  }

  // ------------------------------------------------------------ punto más crítico
  function puntoCritico(lista) {
    const rec = puntosRecurrentes(lista);
    if (rec.length) return { ...rec[0], fuenteCalc: 'recurrente' };
    const c = colonias(lista).find(x => x.pts.length);
    if (!c) return null;
    const lat = c.pts.reduce((a, p) => a + p[0], 0) / c.pts.length, lng = c.pts.reduce((a, p) => a + p[1], 0) / c.pts.length;
    return { lat, lng, n: c.n, colonia: c.colonia, calle: '', muertes: c.muertes, tipo: G([...c.grupos.entries()].sort((a, b) => b[1] - a[1])[0][0]).nombre, anios: [] };
  }

  function enfocarCritico(animar = true) {
    if (!S.data || !map) return;
    const lista = filtrar();
    const p = puntoCritico(lista);
    critLayer.clearLayers();
    const card = $('#critico');
    if (!p) { card.hidden = true; return; }
    const icon = L.divIcon({ className: '', html: '<div class="crit-pin"><span></span><span></span><i></i></div>', iconSize: [0, 0] });
    L.marker([p.lat, p.lng], { icon, pane: 'critico', keyboard: false, interactive: false }).addTo(critLayer);
    card.innerHTML = `<div class="ck"><span class="dotc"></span>Punto más crítico · ${esc(lugarTxt())}</div>
      <div class="ct">${esc(p.colonia)}${p.calle ? `<small>${esc(p.calle)}</small>` : ''}</div>
      <div class="cd">${p.n} reporte${p.n > 1 ? 's' : ''}${p.muertes ? ` · <b>${p.muertes} fallecimiento${p.muertes > 1 ? 's' : ''}</b>` : ''} · ${esc(p.tipo)}</div>
      <div class="cb"><button id="btnIrCritico">Centrar</button><button id="btnVerMun">Ver ${S.municipio === 'Todo BC' ? 'todo BC' : 'municipio'}</button></div>`;
    card.hidden = false;
    S._critico = p;
    const z = S.municipio === 'Todo BC' ? 12 : 14;
    if (animar) map.flyTo([p.lat, p.lng], z, { duration: 2.2, easeLinearity: 0.2 });
    else map.setView([p.lat, p.lng], z);
    S.enfocado = true;
  }

  function quizasEnfocar() {
    if (S.introLista && S.data && !S.enfocado) setTimeout(() => enfocarCritico(true), 250);
  }

  function pintarPuntos(lista) {
    dots.clearLayers();
    if (!S.puntos || S.capa === 'lluvia') return;
    const z = map.getZoom();
    const r = z >= 14 ? 6 : z >= 12 ? 4 : 3;
    lista.filter(i => i.lat != null).forEach(i => {
      const m = L.circleMarker([i.lat, i.lng], {
        renderer: S._rend, radius: i.fatal ? r + 2 : r, weight: 1.5, color: '#ffffff',
        fillColor: i.fatal ? '#9b1c1c' : '#1f2937', fillOpacity: i.fatal ? 0.95 : 0.7,
      });
      m.bindPopup(() => popup(i), { maxWidth: 300 });
      m.addTo(dots);
    });
  }

  function popup(i) {
    const links = [];
    if (safeUrl(i.noticia)) links.push(`<a href="${esc(i.noticia)}" target="_blank" rel="noopener">Nota periodística</a>`);
    i.linksEvidencia.forEach((u, k) => { if (safeUrl(u)) links.push(`<a href="${esc(u)}" target="_blank" rel="noopener">Evidencia ${k + 1}</a>`); });
    return `<div class="pop">
      <h5>${esc(i.colonia)}${i.calle ? ' · ' + esc(i.calle) : ''}</h5>
      <div class="meta">${esc(i.municipio)} · ${fechaCorta(i.fecha)} · ${i.fuente === 'dependencia' ? esc(i.dependencia) : 'Reporte ciudadano'}</div>
      <div>${i.tipos.map(t => `<span class="tag${['Ahogamiento fatal', 'Fallecimiento asociado al fenómeno'].includes(t) ? ' fatal' : ''}">${esc(t)}</span>`).join('')}</div>
      ${i.descripcion ? `<div style="margin:4px 0">${esc(i.descripcion)}</div>` : ''}
      ${i.muertes ? `<div><b style="color:#9b1c1c">${i.muertes} fallecimiento(s)</b></div>` : ''}
      ${i.personas ? `<div>Personas afectadas: <b>${fmt(i.personas)}</b></div>` : ''}
      ${i.unidades && i.unidades !== '0' ? `<div>Unidades: ${esc(i.unidades)}</div>` : ''}
      ${i.resultados && i.resultados !== '0' ? `<div style="color:#4f5663;font-size:12px;margin-top:4px">${esc(i.resultados)}</div>` : ''}
      ${links.length ? `<div style="margin-top:6px">${links.join(' · ')}</div>` : ''}
    </div>`;
  }

  function pintarLeyenda() {
    const g = S.capa === 'incidentes' ? GRAD_INCIDENTES : S.capa === 'vidas' ? GRAD_VIDAS : GRAD_LLUVIA;
    const stops = Object.entries(g).sort((x, y) => x[0] - y[0]).map(([k, c]) => `${c} ${Math.round(k * 100)}%`).join(',');
    let h = '';
    if (S.capa === 'incidentes') h = `<h4>Densidad de incidentes</h4><div class="ramp" style="background:linear-gradient(90deg,${stops})"></div><div class="ends"><span>Baja</span><span>Alta</span></div>`;
    else if (S.capa === 'vidas') h = `<h4>Muertes y personas en riesgo</h4><div class="ramp" style="background:linear-gradient(90deg,${stops})"></div><div class="ends"><span>Rescates</span><span>Fallecimientos</span></div>`;
    else {
      const U = S.data.umbrales;
      h = `<h4>Lluvia acumulada · ${VENTANAS[S.ventana]}</h4><div class="ramp" style="background:linear-gradient(90deg,${stops})"></div><div class="ends"><span>0 mm</span><span>≥ ${U.alerta} mm</span></div>`;
      if (S.data.lluvia.error && !(S.data.lluvia.puntos || []).length) h += `<div class="row">Servicio meteorológico no disponible</div>`;
    }
    if (S.capa !== 'lluvia' && S.puntos) h += `<div class="row"><span class="sw" style="background:#1f2937"></span>Reporte <span class="sw" style="background:#9b1c1c;margin-left:8px"></span>Con fallecimiento</div>`;
    $('#legend').innerHTML = h;
  }

  function zoomA(pts) {
    if (!pts.length) return;
    if (pts.length === 1) map.setView(pts[0], 16); else map.fitBounds(pts, { padding: [60, 60], maxZoom: 16 });
  }

  // ------------------------------------------------------------ componentes
  const barra = (nombre, v, max, extra = '', attrs = '', activo = false) =>
    `<${attrs ? 'button' : 'div'} class="bar${activo ? ' active' : ''}" ${attrs}>
      <span class="n">${nombre}</span><span class="v">${fmt(v)}${extra}</span>
      <span class="t"><i style="width:${Math.max(2, (v / (max || 1)) * 100)}%"></i></span>
    </${attrs ? 'button' : 'div'}>`;

  function columnas(serie, etiqueta) {
    if (!serie.length) return '<div class="empty">Sin fechas registradas.</div>';
    const W = 400, H = 120, pad = 18, n = serie.length;
    const max = Math.max(...serie.map(s => s[1]), 1);
    const bw = Math.max(3, Math.min(26, (W - 10) / n - 3));
    const step = (W - 10) / n;
    let svg = `<svg viewBox="0 0 ${W} ${H + pad}" role="img" aria-label="${esc(etiqueta)}">`;
    svg += `<line x1="0" x2="${W}" y1="${H}" y2="${H}" stroke="#e4e6eb"/>`;
    serie.forEach(([k, v], idx) => {
      const h = Math.max(v ? 3 : 0, (v / max) * (H - 14));
      const x = 5 + idx * step + (step - bw) / 2;
      svg += `<g class="cg" data-k="${esc(k)}" data-v="${v}"><rect x="${x - (step - bw) / 2}" y="0" width="${step}" height="${H}" fill="transparent"/>`;
      svg += `<rect x="${x}" y="${H - h}" width="${bw}" height="${h}" rx="${Math.min(4, bw / 2)}" fill="#2a78d6"/></g>`;
    });
    const every = Math.ceil(n / 8);
    serie.forEach(([k], idx) => { if (idx % every === 0 || idx === n - 1) svg += `<text x="${5 + idx * step + step / 2}" y="${H + 13}" font-size="10" text-anchor="middle" fill="#8a909c">${esc(k)}</text>`; });
    svg += `<text x="0" y="10" font-size="10" fill="#8a909c">máx. ${max}</text></svg>`;
    return `<div class="cols">${svg}<div class="tip">Pasa el cursor sobre una columna para ver el detalle.</div></div>`;
  }
  function activarColumnas(root) {
    root.querySelectorAll('.cols').forEach(c => {
      const tip = c.querySelector('.tip');
      c.querySelectorAll('.cg').forEach(g => {
        g.addEventListener('mouseenter', () => { tip.innerHTML = `<b>${esc(g.dataset.k)}</b>: ${g.dataset.v} incidente(s)`; g.querySelector('rect:last-child').setAttribute('fill', '#14171c'); });
        g.addEventListener('mouseleave', () => g.querySelector('rect:last-child').setAttribute('fill', '#2a78d6'));
      });
    });
  }

  function lugarTxt() { return S.municipio === 'Todo BC' ? 'Baja California' : S.municipio; }
  function periodoTxt() { return { todo: 'en todo el histórico', anio: 'en lo que va del año', '12m': 'en los últimos 12 meses', '5a': 'en los últimos 5 años' }[S.periodo]; }

  // ------------------------------------------------------------ módulo EJECUTIVO
  function modEjecutivo(lista) {
    const nv = nivelLluvia();
    const muertes = sumBy(lista, i => i.muertes);
    const personas = sumBy(lista, i => i.personas);
    const cols = colonias(lista);
    const grupos = countBy(lista, i => i.grupo);
    const conEv = lista.filter(i => i.evidencia).length;
    const rec = puntosRecurrentes(lista);
    const top = cols[0];

    let lectura = '';
    if (!lista.length) lectura = `No hay incidentes registrados en <b>${esc(lugarTxt())}</b> con los filtros actuales.`;
    else {
      const g1 = grupos[0];
      lectura = `En <b>${esc(lugarTxt())}</b> se han registrado <b>${fmt(lista.length)} incidentes</b> por lluvia ${periodoTxt()}`;
      lectura += muertes ? `, con <b>${fmt(muertes)} ${muertes === 1 ? 'fallecimiento' : 'fallecimientos'}</b>. ` : '. ';
      lectura += `El problema principal es <b>${esc(G(g1[0]).nombre.toLowerCase())}</b> (${pct(g1[1], lista.length)}% de los casos)`;
      if (top) lectura += ` y la zona más crítica es <b>${esc(top.colonia)}</b> con ${top.n} reporte${top.n > 1 ? 's' : ''}`;
      lectura += '.';
      if (rec.length) lectura += ` Hay <b>${rec.length} puntos donde el problema se repite</b>: ahí conviene actuar primero.`;
      if (nv.id !== 'nd' && nv.id !== 'normal') lectura += ` <b>Hoy hay pronóstico de lluvia (${esc(nv.nombre.toLowerCase())})</b>: esas zonas son las de mayor exposición.`;
    }

    const maxC = cols[0] ? cols[0].sev : 1;
    const maxG = grupos[0] ? grupos[0][1] : 1;
    return `
      <div class="alert ${nv.id}">
        <div class="ico">${nv.ico}</div>
        <div><div class="lvl">${esc(nv.nombre)}</div><div class="det">${nv.det}</div></div>
      </div>
      <p class="lectura">${lectura}</p>
      <div class="kpis">
        <div class="kpi"><div class="lab">Incidentes</div><div class="val">${fmt(lista.length)}</div><div class="sub">${pct(conEv, lista.length)}% con evidencia o nota</div></div>
        <div class="kpi ${muertes ? 'crit' : ''}"><div class="lab">Vidas perdidas</div><div class="val">${fmt(muertes)}</div><div class="sub">${fmt(lista.filter(i => i.grupos.includes('personas')).length)} eventos con personas en riesgo</div></div>
        <div class="kpi"><div class="lab">Personas afectadas</div><div class="val">${fmt(personas)}</div><div class="sub">${(() => { const mx = lista.reduce((a, i) => Math.max(a, i.personas), 0); return mx > personas * 0.5 && personas > 50 ? `1 evento concentra ${fmt(mx)}` : 'reportadas por dependencias'; })()}</div></div>
        <div class="kpi"><div class="lab">Colonias afectadas</div><div class="val">${fmt(cols.length)}</div><div class="sub">${rec.length} puntos recurrentes</div></div>
      </div>
      <div class="sec">
        <h3>Dónde actuar primero <small>por gravedad acumulada</small></h3>
        <div class="bars">${cols.slice(0, 6).map((c, k) =>
          barra(`${esc(c.colonia)}${S.municipio === 'Todo BC' ? `<small>${esc(c.municipio)}</small>` : ''}`, c.n, cols[0].n,
            c.muertes ? `<span class="dead">✝ ${c.muertes}</span>` : '', `data-col="${k}"`)).join('') || '<div class="empty">Sin datos.</div>'}</div>
        <p class="note">Ordenado por gravedad (tipo de incidente y víctimas); el número es la cantidad de reportes. Clic para ver en el mapa.</p>
      </div>
      <div class="sec">
        <h3>Qué está pasando <small>clic para filtrar</small></h3>
        <div class="bars">${grupos.map(([g, n]) => barra(esc(G(g).nombre), n, maxG, ` <small style="color:#8a909c;font-weight:500">${pct(n, lista.length)}%</small>`, `data-grupo="${g}"`, S.grupo === g)).join('')}</div>
      </div>`;
  }

  // ------------------------------------------------------------ módulo OPERATIVO
  function modOperativo(lista) {
    const rec = puntosRecurrentes(lista);
    const tipos = countBy(filtrar({ sinTipo: true }), i => i.tipos).slice(0, 8);
    const zonas = puntosLluviaMunicipio();
    const porMes = S.periodo === 'anio' || S.periodo === '12m';
    let serie;
    if (porMes) {
      const m = new Map();
      const hoy = new Date();
      for (let k = 11; k >= 0; k--) { const d = new Date(hoy.getFullYear(), hoy.getMonth() - k, 1); if (S.periodo === 'anio' && d.getFullYear() !== hoy.getFullYear()) continue; m.set(d.toISOString().slice(0, 7), 0); }
      lista.forEach(i => { const k = (i.fecha || '').slice(0, 7); if (m.has(k)) m.set(k, m.get(k) + 1); });
      serie = [...m.entries()].map(([k, v]) => [new Date(k + '-15').toLocaleDateString('es-MX', { month: 'short' }), v]);
    } else {
      const anios = lista.map(i => i.anio).filter(Boolean);
      if (anios.length) {
        const a0 = Math.min(...anios), a1 = Math.max(...anios);
        const m = new Map(); for (let a = a0; a <= a1; a++) m.set(a, 0);
        anios.forEach(a => m.set(a, m.get(a) + 1));
        serie = [...m.entries()].map(([k, v]) => [String(k), v]);
      } else serie = [];
    }
    const respuesta = [
      ['Cruz Roja', /cruz roja/i], ['Bomberos', /bombero/i], ['Policía / DSPM', /polic|dspm|patrulla|seguridad/i],
      ['Protección Civil', /protecci[oó]n civil/i], ['CFE', /\bcfe\b/i], ['Ejército / Guardia', /ej[eé]rcito|guardia|sedena|marina/i],
    ].map(([n, re]) => [n, lista.filter(i => re.test(i.unidades + ' ' + i.resultados + ' ' + i.dependencia)).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
    const recientes = lista.filter(i => i.fechaEnvio).sort((a, b) => b.fechaEnvio.localeCompare(a.fechaEnvio)).slice(0, 6);
    const maxT = tipos[0] ? tipos[0][1] : 1;

    return `
      ${zonas.length ? `<div class="sec">
        <h3>Lluvia por zona <small>mm · Open-Meteo</small></h3>
        <table class="t"><thead><tr><th>${S.municipio === 'Todo BC' ? 'Municipio' : 'Zona'}</th><th class="num">Últ. 24 h</th><th class="num">Próx. 24 h</th><th class="num">Próx. 72 h</th><th class="num">Prob.</th></tr></thead>
        <tbody>${zonas.slice().sort((a, b) => b.prox24 - a.prox24 || b.prox72 - a.prox72).map(z => `<tr><td>${esc(z.nombre)}</td><td class="num">${fmt(z.pasado24)}</td><td class="num"><b>${fmt(z.prox24)}</b></td><td class="num">${fmt(z.prox72)}</td><td class="num">${z.prob || 0}%</td></tr>`).join('')}</tbody></table>
      </div>` : ''}
      <div class="sec">
        <h3>Puntos críticos recurrentes <small>≥ 2 reportes a &lt; 300 m</small></h3>
        <div class="list">${rec.slice(0, 7).map((r, k) => `
          <div class="item"><div class="rk">${k + 1}</div><div class="body">
            <div class="tt">${esc(r.colonia)}${r.calle ? ` · <span style="font-weight:500">${esc(r.calle)}</span>` : ''}${r.muertes ? `<span class="dead">✝ ${r.muertes}</span>` : ''}</div>
            <div class="ds">${r.n} reportes · ${esc(r.tipo)}${r.anios.length ? ` · ${r.anios.length > 1 ? r.anios[0] + '–' + r.anios[r.anios.length - 1] : r.anios[0]}` : ''}</div>
          </div><button class="go" data-ll="${r.lat},${r.lng}">Ver</button></div>`).join('') || '<div class="empty">No hay puntos que se repitan con los filtros actuales.</div>'}</div>
        <p class="note">Sugerido para prepositar unidades de Bomberos y Cruz Roja antes de cada evento.</p>
      </div>
      <div class="sec">
        <h3>Tipos de incidente <small>clic para filtrar</small></h3>
        <div class="bars">${tipos.map(([t, n]) => barra(esc(t), n, maxT, '', `data-tipo="${esc(t)}"`, S.tipo === t)).join('') || '<div class="empty">Sin datos.</div>'}</div>
      </div>
      <div class="sec">
        <h3>Incidentes por ${porMes ? 'mes' : 'año del evento'}</h3>
        ${columnas(serie, 'Incidentes por periodo')}
      </div>
      ${respuesta.length ? `<div class="sec"><h3>Corporaciones que intervinieron <small>menciones</small></h3>
        <div class="bars">${respuesta.map(([n, v]) => barra(esc(n), v, respuesta[0][1])).join('')}</div></div>` : ''}
      <div class="sec">
        <h3>Últimos reportes recibidos</h3>
        <div class="list">${recientes.map(i => `
          <div class="item"><div class="body">
            <div class="tt">${esc(i.tipos[0] || 'Incidente')}${i.tipos.length > 1 ? ` <small style="color:#8a909c;font-weight:500">+${i.tipos.length - 1}</small>` : ''}</div>
            <div class="ds">${esc(i.colonia)} · ${esc(i.municipio)} · ${i.fuente === 'dependencia' ? esc(i.dependencia) : 'Ciudadanía'} · ${fechaHora(i.fechaEnvio)}</div>
          </div>${i.lat != null ? `<button class="go" data-ll="${i.lat},${i.lng}">Ver</button>` : ''}</div>`).join('') || '<div class="empty">Sin reportes con fecha de envío.</div>'}</div>
      </div>`;
  }

  // ------------------------------------------------------------ módulo COMUNICACIÓN
  const MENSAJE_NIVEL = {
    normal: 'Sin lluvia significativa prevista. Es buen momento para limpiar azoteas, coladeras y frentes de casa, y preparar tu mochila de emergencia.',
    vigilancia: 'Se esperan lluvias. Evita tirar basura, limpia coladeras y mantente informado por canales oficiales.',
    alerta: 'Lluvia fuerte prevista. Evita cruzar arroyos y pasos a desnivel, no salgas si no es necesario y aléjate de laderas y cables caídos.',
    emergencia: 'Lluvia intensa: permanece en un lugar seguro. Si vives en zona de riesgo, acude al refugio temporal. Emergencias: 911.',
    nd: 'Mantente informado por canales oficiales de Protección Civil. Emergencias: 911.',
  };
  function demandas(lista) {
    const dem = S.data.catalogo.demandas.map(d => ({ ...d, rx: new RegExp(d.re, 'i'), n: 0 }));
    let total = 0, otras = 0;
    lista.forEach(i => {
      if (!i.sugerencia) return; total++;
      let hit = false;
      dem.forEach(d => { if (d.rx.test(i.sugerencia)) { d.n++; hit = true; } });
      if (!hit) otras++;
    });
    return { dem: dem.filter(d => d.n).sort((a, b) => b.n - a.n), total, otras };
  }
  function boletin(lista, nv, cols, grupos) {
    const hoy = new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
    const zonas = cols.slice(0, 5).map(c => c.colonia).join(', ');
    let t = `AVISO A LA POBLACIÓN · ${lugarTxt().toUpperCase()} · ${hoy}\n\n`;
    if (nv.id !== 'nd') t += `Pronóstico: ${nv.nombre}. ${nv.maxP && nv.maxP.prox24 ? `Se esperan hasta ${nv.maxP.prox24} mm de lluvia en las próximas 24 horas.` : 'No se esperan lluvias importantes en las próximas 24 horas.'}\n\n`;
    t += `${MENSAJE_NIVEL[nv.id]}\n\n`;
    if (zonas) t += `Zonas con antecedentes de afectaciones por lluvia: ${zonas}.\n\n`;
    t += 'Recomendaciones:\n';
    grupos.slice(0, 3).forEach(([g]) => { if (G(g).mensaje) t += `• ${G(g).mensaje}\n`; });
    t += '\nEn caso de emergencia llama al 911. Infórmate solo por canales oficiales.';
    return t;
  }
  function modComunicacion(lista) {
    const nv = nivelLluvia();
    const cols = colonias(lista);
    const grupos = countBy(lista, i => i.grupo).filter(([g]) => G(g).mensaje);
    const ciu = lista.filter(i => i.fuente === 'ciudadania');
    const d = demandas(ciu);
    const maxD = d.dem[0] ? d.dem[0].n : 1;
    const bol = boletin(lista, nv, cols, grupos);
    return `
      <div class="alert ${nv.id}">
        <div class="ico">${nv.ico}</div>
        <div><div class="lvl">Mensaje para la población · ${esc(nv.nombre)}</div><div class="det" style="color:#14171c;font-size:13.5px;margin-top:4px">${esc(MENSAJE_NIVEL[nv.id])}</div></div>
      </div>
      <div class="sec">
        <h3>Mensajes clave <small>según lo que más ocurre</small></h3>
        ${grupos.slice(0, 3).map(([g, n]) => `<div class="msg"><p><span class="k">${esc(G(g).nombre)} · ${n} casos</span>${esc(G(g).mensaje)}</p><button class="copy" data-copy="${esc(G(g).mensaje)}">Copiar</button></div>`).join('') || '<div class="empty">Sin datos.</div>'}
      </div>
      <div class="sec">
        <h3>Zonas a evitar durante la lluvia</h3>
        <div class="list">${cols.slice(0, 5).map((c, k) => {
          const calles = [...c.calles.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]);
          return `<div class="item"><div class="rk">${k + 1}</div><div class="body"><div class="tt">${esc(c.colonia)}</div>
            <div class="ds">${calles.length ? esc(calles.join(' · ')) + ' · ' : ''}${c.n} reporte${c.n > 1 ? 's' : ''} · ${esc(G([...c.grupos.entries()].sort((a, b) => b[1] - a[1])[0][0]).nombre)}</div></div>
            ${c.pts.length ? `<button class="go" data-col="${k}">Ver</button>` : ''}</div>`;
        }).join('') || '<div class="empty">Sin datos.</div>'}</div>
      </div>
      <div class="sec">
        <h3>Boletín sugerido <small>editable</small></h3>
        <textarea class="bol" id="bol">${esc(bol)}</textarea>
        <div class="row-end"><button class="btn" id="copyBol">Copiar boletín</button></div>
      </div>
      <div class="sec">
        <h3>Voz ciudadana</h3>
        <div class="mini-kpis">
          <div><b>${fmt(ciu.length)}</b>reportes ciudadanos</div>
          <div><b>${pct(ciu.filter(i => i.evidencia).length, ciu.length)}%</b>con evidencia</div>
          <div><b>${fmt(ciu.filter(i => /10|5 a 10/.test(i.recurrencia) || Number(i.recurrencia) >= 2).length)}</b>dicen que se repite</div>
        </div>
        <p class="note" style="margin:10px 0 8px">¿Qué hubiera evitado el problema? (${d.total} respuestas)</p>
        <div class="bars">${d.dem.map(x => barra(esc(x.nombre), x.n, maxD)).join('') || '<div class="empty">Aún sin respuestas.</div>'}</div>
      </div>`;
  }

  // ------------------------------------------------------------ módulo PROTOCOLO DE LONDRES
  function analisisGrupo(lista, g) {
    const sub = lista.filter(i => i.grupo === g);
    const F = S.data.catalogo.factores;
    const peso = G(g).factores;
    const score = {}; F.forEach(f => (score[f.id] = 0));
    sub.forEach(i => F.forEach(f => (score[f.id] += i.severidad * (peso[f.id] || 0))));
    // Propuestas ciudadanas suman evidencia al factor que mencionan
    const dem = S.data.catalogo.demandas.map(d => ({ id: d.id, rx: new RegExp(d.re, 'i') }));
    let menciones = 0;
    sub.forEach(i => { if (!i.sugerencia) return; dem.forEach(d => { if (d.rx.test(i.sugerencia)) { score[d.id] += 10; menciones++; } }); });
    const max = Math.max(1, ...Object.values(score));
    return { sub, factores: F.map(f => ({ ...f, v: Math.round((score[f.id] / max) * 100) })).sort((a, b) => b.v - a.v), menciones };
  }
  function planAccion(lista) {
    const ids = Object.keys(S.data.catalogo.grupos).filter(g => g !== 'otros');
    const filas = ids.map(g => {
      const sub = lista.filter(i => i.grupo === g);
      return { g, n: sub.length, sev: sumBy(sub, i => i.severidad), muertes: sumBy(sub, i => i.muertes), zonas: colonias(sub).slice(0, 3).map(c => c.colonia) };
    }).filter(f => f.n).sort((a, b) => b.sev - a.sev);
    const maxS = filas[0] ? filas[0].sev : 1;
    filas.forEach(f => { const r = f.sev / maxS; f.prio = (f.muertes || r >= 0.5) ? 'alta' : r >= 0.2 ? 'media' : 'baja'; });
    return filas;
  }
  function modLondres(lista) {
    const plan = planAccion(lista);
    if (!plan.length) return '<div class="empty">Sin incidentes para analizar con los filtros actuales.</div>';
    if (!S.grupoLondres || !plan.find(p => p.g === S.grupoLondres)) S.grupoLondres = plan[0].g;
    const g = S.grupoLondres; const info = G(g);
    const a = analisisGrupo(lista, g);
    const cols = colonias(a.sub).slice(0, 3);
    return `
      <div class="flow">
        <div><b>1. Incidente</b>Qué pasó y dónde</div>
        <div><b>2. Barreras</b>Qué falló o faltó</div>
        <div><b>3. Factores</b>Por qué ocurrió</div>
        <div class="on"><b>4. Plan</b>Correctivo y preventivo</div>
      </div>
      <div class="sec">
        <h3>Incidente a analizar</h3>
        <select id="selLondres" style="width:100%">${plan.map(p => `<option value="${p.g}" ${p.g === g ? 'selected' : ''}>${esc(G(p.g).nombre)} · ${p.n} casos</option>`).join('')}</select>
        <div class="mini-kpis">
          <div><b>${fmt(a.sub.length)}</b>incidentes</div>
          <div><b style="${sumBy(a.sub, i => i.muertes) ? 'color:var(--critical)' : ''}">${fmt(sumBy(a.sub, i => i.muertes))}</b>fallecimientos</div>
          <div><b>${fmt(sumBy(a.sub, i => i.personas))}</b>personas afectadas</div>
        </div>
        ${cols.length ? `<p class="note">Zonas más afectadas: ${cols.map(c => esc(c.colonia)).join(', ')}.</p>` : ''}
      </div>
      <div class="sec">
        <h3>Barreras que fallaron o faltaron</h3>
        ${info.barreras.map(b => `<div class="barrier"><i>✕</i><span>${esc(b)}</span></div>`).join('')}
      </div>
      <div class="sec">
        <h3>Factores contributivos <small>peso relativo</small></h3>
        <div class="bars">${a.factores.map(f => barra(`${esc(f.nombre)}<small>${esc(f.londres)}</small>`, f.v, 100, '%')).join('')}</div>
        <p class="note">Estimado a partir de la gravedad de cada tipo de incidente y de ${a.menciones} propuesta(s) ciudadana(s). Es una guía para la sesión de análisis, no sustituye la entrevista con el personal que atendió.</p>
      </div>
      <div class="sec">
        <h3>Plan de acción <small><button class="btn" id="csvPlan" style="padding:3px 9px">Descargar CSV</button></small></h3>
        ${plan.map(p => `<div class="capa">
          <div class="hd"><b>${esc(G(p.g).nombre)}</b><span class="prio ${p.prio}">Prioridad ${p.prio}</span></div>
          <div class="ac"><span class="c">Correctiva</span>${esc(G(p.g).correctiva)}</div>
          <div class="ac"><span class="p">Preventiva</span>${esc(G(p.g).preventiva)}</div>
          <div class="ft"><span><b>Responsable:</b> ${esc(G(p.g).responsable)}</span>
          <span><b>Plazo:</b> correctiva antes del próximo evento · preventiva pre-temporada (1–6 meses)</span>
          ${p.zonas.length ? `<span><b>Zonas prioritarias:</b> ${p.zonas.map(esc).join(', ')}</span>` : ''}
          <span><b>Evidencia:</b> ${p.n} incidentes${p.muertes ? ` · ${p.muertes} fallecimiento(s)` : ''}</span></div>
        </div>`).join('')}
      </div>`;
  }
  function descargarPlan() {
    const plan = planAccion(filtrar());
    const q = s => `"${String(s).replace(/"/g, '""')}"`;
    const rows = [['Prioridad', 'Grupo', 'Acción correctiva', 'Acción preventiva', 'Responsable', 'Zonas prioritarias', 'Incidentes', 'Fallecimientos']];
    plan.forEach(p => rows.push([p.prio, G(p.g).nombre, G(p.g).correctiva, G(p.g).preventiva, G(p.g).responsable, p.zonas.join('; '), p.n, p.muertes]));
    const blob = new Blob(['﻿' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `plan-accion-${lugarTxt().replace(/\s+/g, '-').toLowerCase()}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ------------------------------------------------------------ render
  function pintarChips() {
    const ch = [];
    if (S.tipo) ch.push(`<button class="chip" data-quitar="tipo">${esc(S.tipo)} <b>×</b></button>`);
    if (S.grupo) ch.push(`<button class="chip" data-quitar="grupo">${esc(G(S.grupo).nombre)} <b>×</b></button>`);
    $('#chips').innerHTML = ch.join('');
  }

  function render(opts = {}) {
    if (!S.data) return;
    const lista = filtrar();
    pintarChips();
    pintarMapa(lista);
    const scroll = $('#panel').scrollTop;
    const html = { ejecutivo: modEjecutivo, operativo: modOperativo, comunicacion: modComunicacion, londres: modLondres }[S.modulo](lista);
    $('#panel').innerHTML = html;
    if (opts.mantenerScroll) $('#panel').scrollTop = scroll;
    activarColumnas($('#panel'));
    S._cols = colonias(lista);
  }

  function pintarLive() {
    const d = S.data; const el = $('#live');
    const errores = (d.fuentes || []).filter(f => !f.ok);
    el.classList.toggle('ok', !errores.length); el.classList.toggle('err', !!errores.length);
    $('#liveTxt').textContent = errores.length
      ? `Error en ${errores.length} hoja(s): ${errores[0].error}`
      : `En vivo · ${fmt(d.incidentes.length)} reportes · actualizado ${hace(d.actualizado)}`;
  }

  // ------------------------------------------------------------ eventos
  function eventos() {
    $('#fMunicipio').addEventListener('change', e => {
      S.municipio = e.target.value; S.tipo = null; S.grupo = null;
      render(); enfocarCritico(true);
    });
    $('#fPeriodo').addEventListener('change', e => { S.periodo = e.target.value; render(); enfocarCritico(true); });
    $('#fCategoria').addEventListener('change', e => { S.categoria = e.target.value; render(); enfocarCritico(true); });
    const seg = (id, key, after) => $(id).addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      S[key] = b.dataset.v; $(id).querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      if (after) after(); render({ mantenerScroll: true });
    });
    seg('#fFuente', 'fuente');
    seg('#capa', 'capa', () => { $('#ventana').hidden = S.capa !== 'lluvia'; $('#btnPuntos').hidden = S.capa === 'lluvia'; });
    seg('#ventana', 'ventana');
    $('#bases').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      S.base = b.dataset.v; $('#bases').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      ponerBase(); pintarMapa(filtrar());
    });
    $('#critico').addEventListener('click', e => {
      if (e.target.id === 'btnIrCritico' && S._critico) map.flyTo([S._critico.lat, S._critico.lng], S.municipio === 'Todo BC' ? 12 : 14, { duration: 1.2 });
      if (e.target.id === 'btnVerMun') { const v = VISTAS[S.municipio] || VISTAS['Todo BC']; map.flyTo(v.c, v.z, { duration: 1.2 }); }
    });
    $('#btnPuntos').addEventListener('click', e => {
      S.puntos = !S.puntos; e.currentTarget.setAttribute('aria-pressed', S.puntos); pintarPuntos(filtrar()); pintarLeyenda();
    });
    document.querySelector('.tabs').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      S.modulo = b.dataset.m; document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
      render(); $('#panel').scrollTop = 0;
    });
    $('#chips').addEventListener('click', e => { const b = e.target.closest('[data-quitar]'); if (b) { S[b.dataset.quitar] = null; render({ mantenerScroll: true }); } });
    $('#panel').addEventListener('click', e => {
      const t = e.target.closest('[data-col],[data-ll],[data-grupo],[data-tipo],[data-copy],#copyBol,#csvPlan');
      if (!t) return;
      if (t.id === 'copyBol') return copiar($('#bol').value);
      if (t.id === 'csvPlan') return descargarPlan();
      if (t.dataset.copy) return copiar(t.dataset.copy);
      if (t.dataset.ll) { const [la, lo] = t.dataset.ll.split(',').map(Number); map.setView([la, lo], 16); return; }
      if (t.dataset.col != null) { const c = S._cols[Number(t.dataset.col)]; if (c) zoomA(c.pts); return; }
      if (t.dataset.grupo) { S.grupo = S.grupo === t.dataset.grupo ? null : t.dataset.grupo; render({ mantenerScroll: true }); return; }
      if (t.dataset.tipo) { S.tipo = S.tipo === t.dataset.tipo ? null : t.dataset.tipo; render({ mantenerScroll: true }); }
    });
    $('#panel').addEventListener('change', e => { if (e.target.id === 'selLondres') { S.grupoLondres = e.target.value; render({ mantenerScroll: true }); } });
  }

  function llenarMunicipios() {
    const conDatos = new Set(S.data.incidentes.map(i => i.municipio));
    const ops = ['Todo BC', ...S.data.catalogo.municipios.filter(m => conDatos.has(m) || m === 'Tijuana')];
    $('#fMunicipio').innerHTML = ops.map(m => `<option ${m === S.municipio ? 'selected' : ''}>${esc(m)}</option>`).join('');
  }

  // ------------------------------------------------------------ carga en vivo
  let firma = '';
  async function cargar() {
    try {
      const r = await fetch('/api/datos', { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      const nueva = d.incidentes.length + '|' + (d.incidentes.map(i => i.id).join(',').length) + '|' + (d.lluvia.actualizado || '');
      S.data = d;
      if (S.primeraCarga) { llenarMunicipios(); S.primeraCarga = false; render(); quizasEnfocar(); }
      else if (nueva !== firma) {
        const antes = Number(firma.split('|')[0] || 0);
        llenarMunicipios(); render({ mantenerScroll: true }); if (S.enfocado) enfocarCritico(false);
        if (d.incidentes.length > antes) toast(`${d.incidentes.length - antes} reporte(s) nuevo(s)`);
      }
      firma = nueva;
      pintarLive();
      clearTimeout(cargar.t); cargar.t = setTimeout(cargar, Math.max(30, Math.min(120, d.refrescoSegundos || 60)) * 1000);
    } catch (e) {
      $('#live').classList.add('err'); $('#live').classList.remove('ok');
      $('#liveTxt').textContent = 'Sin conexión con el servidor · reintentando';
      if (!S.data) $('#panel').innerHTML = '<div class="loading">No se pudieron cargar los datos. Reintentando…</div>';
      clearTimeout(cargar.t); cargar.t = setTimeout(cargar, 15000);
    }
  }
  setInterval(() => { if (S.data) pintarLive(); }, 30000);

  // ------------------------------------------------------------ animación de entrada
  function intro() {
    const el = $('#intro');
    const reducido = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dur = reducido ? 1200 : 5200;
    let listo = false;
    const salir = () => {
      if (listo) return; listo = true;
      el.classList.add('fuera');
      setTimeout(() => { el.remove(); S.introLista = true; map.invalidateSize(); quizasEnfocar(); }, 700);
    };
    el.addEventListener('click', salir);
    document.addEventListener('keydown', function k(e) { if (e.key === 'Escape' || e.key === 'Enter') { salir(); document.removeEventListener('keydown', k); } });
    setTimeout(salir, dur);
  }

  initMapa();
  eventos();
  intro();
  cargar();
})();
