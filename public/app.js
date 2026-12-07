/* =====================================================================
   MONITOR DE RIESGO POR LLUVIAS – BAJA CALIFORNIA  ·  Frontend
   ===================================================================== */
(() => {
  'use strict';

  // ------------------------------------------------------------ estado
  const S = {
    data: null,
    raw: null,           // respuesta completa del servidor (histórico + actual + pluviómetros)
    // Modo de datos: 'historico' (hojas de Rosarito) o 'actual' (lo que capturan los alumnos)
    modo: (() => { try { return localStorage.getItem('modoDatos') === 'actual' ? 'actual' : 'historico'; } catch (e) { return 'historico'; } })(),
    periodoPorModo: { historico: 'todo', actual: 'todo' },
    ventanaPorModo: { historico: 'pasado24', actual: 'a24' },
    municipio: 'Tijuana',
    periodo: 'todo',
    fuente: 'todas',
    categoria: 'todas',
    tipo: null,          // filtro por tipo de incidente (clic en barra)
    grupo: null,         // filtro por grupo (clic en barra)
    modulo: 'ejecutivo',
    capa: 'incidentes',
    ventana: 'pasado24',
    hist: null,
    base: 'oscuro',
    introLista: false,
    enfocado: false,
    panelAbierto: false,
    critAbierto: (() => { try { return localStorage.getItem('critAbierto') !== '0'; } catch (e) { return true; } })(),
    primeraCarga: true,
  };

  const VENTANAS = { pasado24: 'últimas 24 h', historico: 'promedio anual histórico', a24: 'últimas 24 h', a7: 'últimos 7 días', atodo: 'toda la temporada' };
  const esActual = () => S.modo === 'actual';
  // Opciones que cambian según el modo
  const PERIODOS = {
    historico: [['todo', 'Todo el histórico'], ['anio', 'Este año'], ['12m', 'Últimos 12 meses'], ['5a', 'Últimos 5 años']],
    actual: [['todo', 'Todo lo actual'], ['24h', 'Últimas 24 h'], ['7d', 'Últimos 7 días'], ['30d', 'Últimos 30 días']],
  };
  const VENTANAS_MODO = {
    historico: [['pasado24', 'Últimas 24 h'], ['historico', 'Histórico']],
    actual: [['a24', 'Últimas 24 h'], ['a7', '7 días'], ['atodo', 'Temporada']],
  };
  const RADIO_PLUVIO = 12000;   // m: alcance de cada pluviómetro al interpolar la lluvia medida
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
  // Fecha de un reporte: en el actual se muestra día y hora; en el histórico, mes y año
  const fechaItem = i => (esActual() && i.fechaHora ? fechaHora(i.fechaHora) : fechaCorta(i.fecha));
  const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const tiempoItem = i => Date.parse(i.fechaHora || i.fechaEnvio || (i.fecha ? i.fecha + 'T12:00:00' : '')) || 0;
  const esVida = i => i.fatal || i.grupos.includes('personas') || (i.rescatados || 0) > 0;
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
      if (S.periodo === '24h' || S.periodo === '7d' || S.periodo === '30d') {
        const t = tiempoItem(i); if (!t) return false;
        const dias = { '24h': 1, '7d': 7, '30d': 30 }[S.periodo];
        if (ahora - t > dias * 864e5) return false;
      } else if (S.periodo !== 'todo') {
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
    const pts = (S.data.lluvia.puntos || []).filter(p => p.tipo === 'municipio' || p.tipo === 'zona');
    if (S.municipio === 'Todo BC') return pts.filter(p => p.tipo === 'municipio');
    const zonas = pts.filter(p => p.municipio === S.municipio && p.tipo === 'zona');
    return zonas.length ? zonas : pts.filter(p => p.municipio === S.municipio);
  }
  // Pluviómetros (modo actual)
  function pluviometros(soloMunicipio = false) {
    const e = ((S.data && S.data.pluvio && S.data.pluvio.estaciones) || []).filter(x => x.lat != null);
    return soloMunicipio && S.municipio !== 'Todo BC' ? e.filter(x => x.municipio === S.municipio) : e;
  }
  const valorEstacion = e => (S.ventana === 'a7' ? e.d7 : S.ventana === 'atodo' ? e.total : e.h24);
  function medidoMax() {
    if (!esActual()) return null;
    const e = pluviometros(true).filter(x => x.h24 != null);
    return e.length ? e.reduce((a, x) => (x.h24 > a.h24 ? x : a), e[0]) : null;
  }
  function nivelLluvia() {
    const pts = puntosLluviaMunicipio(), med = medidoMax();
    if (!pts.length && !med) return { id: 'nd', nombre: 'Pronóstico no disponible', ico: '?', det: S.data.lluvia.error ? 'No se pudo consultar el servicio meteorológico.' : 'Esperando datos meteorológicos…' };
    const U = S.data.umbrales;
    const maxP = pts.length ? pts.reduce((a, p) => (p.prox24 > a.prox24 ? p : a), pts[0]) : { prox24: 0, nombre: '' };
    const maxH = pts.length ? pts.reduce((a, p) => (p.pasado24 > a.pasado24 ? p : a), pts[0]) : { pasado24: 0 };
    const v = Math.max(maxP.prox24, maxH.pasado24, med ? med.h24 : 0);
    const prob = pts.length ? Math.max(...pts.map(p => p.prob || 0)) : 0;
    let id = 'normal', nombre = 'Sin lluvia significativa', ico = '✓';
    if (v >= U.emergencia) { id = 'emergencia'; nombre = 'Emergencia por lluvia'; ico = '!!'; }
    else if (v >= U.alerta) { id = 'alerta'; nombre = 'Alerta por lluvia'; ico = '!'; }
    else if (v >= U.vigilancia) { id = 'vigilancia'; nombre = 'Vigilancia'; ico = 'i'; }
    const zona = maxP.prox24 > 0 ? ` (${maxP.nombre})` : '';
    let det = pts.length ? `Próx. 24 h: hasta <b>${fmt(maxP.prox24)} mm</b>${esc(zona)} · Últimas 24 h: ${fmt(maxH.pasado24)} mm · Prob. máx. ${prob}%` : 'Pronóstico no disponible';
    if (med) det += ` · Medido en pluviómetro ${esc(med.id)}: <b>${fmt(med.h24)} mm</b> en 24 h`;
    return { id, nombre, ico, det, v, maxP, maxH, prob, med };
  }

  // ============================================================ MAPA
  let map, rainLabels, fantasmas, critLayer, baseLayers = [], HD = null, LL = null;
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  const ATTR = 'Mapa: Esri, HERE, Garmin, &copy; OpenStreetMap · Colonias: SEPOMEX · Lluvia: Open-Meteo';
  const BASES = {
    oscuro: { base: 'Canvas/World_Dark_Gray_Base', ref: 'Canvas/World_Dark_Gray_Reference', max: 16 },
    claro: { base: 'Canvas/World_Light_Gray_Base', ref: 'Canvas/World_Light_Gray_Reference', max: 16 },
    satelite: { base: 'World_Imagery', ref: 'Reference/World_Boundaries_and_Places', max: 18 },
  };
  const oscuro = () => S.base !== 'claro';

  // ------------------------------------------------------------ ajustes del mapa (se guardan en el navegador)
  const PALETAS = {
    clasico: ['#0b6e4f', '#1a9850', '#66bd63', '#a6d96a', '#d9ef8b', '#fee08b', '#fdae61', '#f46d43', '#d73027', '#a50026', '#67001f'],
    magma: ['#2c115f', '#51127c', '#721f81', '#932b80', '#b73779', '#d8456c', '#f1605d', '#fc8961', '#feb078', '#fed799', '#fcfdbf'],
    termico: ['#1b0c41', '#4a0c6b', '#781c6d', '#a52c60', '#cf4446', '#ed6925', '#fb9b06', '#f7d13d', '#fcffa4'],
  };
  const CFG_DEF = { bw: 1500, classes: 12, floor: 3, palette: 'clasico', edges: true, dots: true, hover: true, colonias: true, modo: 'calorcol' };
  const CFG = (() => { try { return { ...CFG_DEF, ...JSON.parse(localStorage.getItem('ajustesMapa3') || '{}') }; } catch (e) { return { ...CFG_DEF }; } })();
  const guardarCFG = () => { try { localStorage.setItem('ajustesMapa3', JSON.stringify(CFG)); } catch (e) {} };

  const hexRGB = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  function rampa(stops, n) {
    const s = stops.map(hexRGB), out = [];
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 1 : i / (n - 1), x = t * (s.length - 1), j = Math.min(s.length - 2, Math.floor(x)), f = x - j;
      out.push([0, 1, 2].map(c => Math.round(s[j][c] + (s[j + 1][c] - s[j][c]) * f)));
    }
    return out;
  }
  const pack = (r, g, b, a) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
  function colores() {
    const N = CFG.classes, pal = rampa(PALETAS[CFG.palette] || PALETAS.clasico, N);
    const P = new Uint32Array(N), E = new Uint32Array(N), HL = new Uint32Array(N);
    const dark = oscuro() ? 0.5 : 0.62;
    for (let k = 0; k < N; k++) {
      const a = Math.round(255 * (0.42 + 0.53 * (N === 1 ? 1 : k / (N - 1))));
      const [r, g, b] = pal[k];
      P[k] = pack(r, g, b, a);
      E[k] = pack(Math.round(r * dark), Math.round(g * dark), Math.round(b * dark), Math.min(255, a + 70));
      const m = 0.30; HL[k] = pack(Math.round(r + (255 - r) * m), Math.round(g + (255 - g) * m), Math.round(b + (255 - b) * m), 255);
    }
    return { pal, P, E, HL };
  }
  // Lluvia: entorno azul (de casi blanco a azul profundo)
  const LLUVIA_PAL = ['#b5ddff', '#94cbff', '#72b6ff', '#539ff8', '#3b88ee', '#2a71dc', '#1f5ec4', '#184ca5', '#103a84', '#0a2a63'];
  function coloresLluvia() {
    const N = LLUVIA_PAL.length, pal = LLUVIA_PAL.map(hexRGB);
    const P = new Uint32Array(N), E = new Uint32Array(N), HL = new Uint32Array(N);
    for (let k = 0; k < N; k++) {
      const a = Math.round(255 * (0.84 + 0.12 * k / (N - 1))), [r, g, b] = pal[k];
      P[k] = pack(r, g, b, a);
      E[k] = pack(Math.round(r * 0.72), Math.round(g * 0.78), Math.round(b * 0.85), Math.min(255, a + 50));
      HL[k] = pack(Math.round(r + (255 - r) * 0.3), Math.round(g + (255 - g) * 0.3), Math.round(b + (255 - b) * 0.3), 255);
    }
    return { pal, P, E, HL };
  }
  // Radio del kernel en metros según el zoom: de lejos se ve la distribución general, de cerca el detalle
  // En la vista por colonia el radio cambia poco con el zoom, así la figura se mantiene al acercarse.
  const bandwidth = z => Math.max(60, CFG.bw * Math.pow(2, (12 - z) * (CFG.modo === 'calorcol' ? 0.2 : 0.5)));
  const modoCalor = () => CFG.modo !== 'colonias';
  const fmtD = v => (v >= 100 ? Math.round(v).toLocaleString('es-MX') : v >= 10 ? v.toFixed(1) : v.toFixed(2));

  // ------------------------------------------------------------ capa de calor HD por franjas
  const HeatLayer = L.Layer.extend({
    initialize(opt = {}) { this.opt = { interp: false, radio: 22000, ...opt }; this._items = []; this._seq = 0; this._visible = true; this._firma = null; this._rango = [0, 1]; },
    setRango(r) { this._rango = r; },
    activa() { return (S.capa === 'lluvia') === !!this.opt.interp; },
    onAdd(m) {
      this._map = m; this._animating = false;
      this._wrap = L.DomUtil.create('div', 'heat-wrap leaflet-zoom-animated', m.getPane('calor'));
      this._c = L.DomUtil.create('canvas', 'heat-canvas', this._wrap);
      this._hc = L.DomUtil.create('canvas', 'hl-canvas', this._wrap);
      this._worker = new Worker('/heat-worker.js');
      this._worker.onmessage = e => this._onResult(e.data);
      m.on('moveend', this.request, this);
      m.on('resize', () => { clearTimeout(this._rt); this._rt = setTimeout(() => this.request(), 120); });
      m.on('zoomanim', e => { this._cssAnim = true; this._anim(e); }, this);
      // Zoom sin animación CSS (vuelo al punto crítico, "Ver municipio", pellizco o trackpad):
      // la capa se reescala en cada cuadro y se recalcula seguido, así nunca se despega de las colonias.
      m.on('zoom viewreset', () => {
        this._sincronizar();
        if (this._cssAnim) return;
        const ahora = performance.now();
        if (!this._ultVuelo || ahora - this._ultVuelo > 160) { this._ultVuelo = ahora; this.request(); }
      }, this);
      m.on('zoomstart', () => { this.clearHL(); }, this);
      m.on('zoomend', () => { this._cssAnim = false; }, this);
      if (this._items.length) this._init();
      this.request();
    },
    setData(items, firma, animar = false) {
      if (firma === this._firma) return false;
      if (animar && this._data && this._wrap && this._visible) this._fantasma();
      this._animarProx = !!animar;
      this._firma = firma; this._items = items;
      if (this._map) { this._init(); this.request(); }
      return true;
    },
    // Copia de la imagen anterior que se desvanece (zona quitada o movida)
    _fantasma() {
      const c = this._c; if (!c.width || !c.height) return;
      const g = document.createElement('canvas');
      g.width = c.width; g.height = c.height; g.style.width = c.style.width; g.style.height = c.style.height;
      g.className = 'heat-ghost';
      g.getContext('2d').drawImage(c, 0, 0);
      this._wrap.insertBefore(g, this._hc);
      requestAnimationFrame(() => requestAnimationFrame(() => g.classList.add('fuera')));
      setTimeout(() => g.remove(), 1400);
    },
    _init() {
      const n = this._items.length, px = new Float64Array(n * 2), ll = new Float64Array(n * 2), w = new Float32Array(n);
      this._items.forEach((it, i) => {
        const q = this._map.project([it.lat, it.lng], 0);
        px[2 * i] = q.x; px[2 * i + 1] = q.y; ll[2 * i] = it.lat; ll[2 * i + 1] = it.lng; w[i] = it.w || 1;
      });
      this._worker.postMessage({ type: 'init', px, ll, w }, [px.buffer, ll.buffer, w.buffer]);
    },
    setVisible(v) {
      if (this._visible === v) return;
      this._visible = v; if (this._wrap) this._wrap.style.display = v ? '' : 'none';
      if (!v) this.clearHL(); else this.request();
    },
    request() {
      if (!this._map || !this._visible) return;
      const map = this._map, size = map.getSize(), W = size.x, H = size.y;
      if (!W || !H) return;
      const z = map.getZoom(), pad = Math.round(Math.max(W, H) * 0.12);
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const o = map.project(map.containerPointToLatLng([0, 0]), z);
      const mpp = 40075016.686 * Math.cos(map.getCenter().lat * Math.PI / 180) / Math.pow(2, z + 8);
      const interp = !!this.opt.interp, N = interp ? LLUVIA_PAL.length : CFG.classes;
      const col = interp ? coloresLluvia() : colores();
      this._req = {
        id: ++this._seq, z, pad, W, H, mpp, col, o, N, interp,
        layerTL: map.containerPointToLayerPoint([-pad, -pad]),
        bounds: L.latLngBounds(map.containerPointToLatLng([-pad, H + pad]), map.containerPointToLatLng([W + pad, -pad])),
      };
      this._worker.postMessage({
        type: 'job', id: this._seq, W, H, pad, scale: Math.pow(2, z), ox: o.x, oy: o.y,
        h: interp ? this.opt.radio : bandwidth(z), mpp, N, floor: CFG.floor, P: col.P, E: col.E, edges: CFG.edges,
        dpr, interp, rango: this._rango,
      });
    },
    _onResult(d) {
      const q = this._req;
      if (!q || d.id !== q.id || this._cssAnim) return;
      const c = this._c, hc = this._hc, CW = q.W + 2 * q.pad, CH = q.H + 2 * q.pad;
      c.width = hc.width = d.DW; c.height = hc.height = d.DH;
      for (const el of [c, hc]) { el.style.width = CW + 'px'; el.style.height = CH + 'px'; }
      const ctx = c.getContext('2d');
      d.cls = new Int8Array(d.cls); d.g = new Float32Array(d.g); d.vis = new Float32Array(d.vis);
      if ((q.interp || CFG.modo === 'calorcol') && COLS.zonas.length) this._recortarPorColonias(d, q);
      ctx.putImageData(new ImageData(new Uint8ClampedArray(d.img), d.DW, d.DH), 0, 0);
      if (this._animarProx) {               // la zona nueva aparece con un destello
        this._animarProx = false;
        c.classList.remove('aparece'); void c.offsetWidth; c.classList.add('aparece');
      }
      if (!q.interp && CFG.dots && q.z >= 10) this._puntos(ctx, d, q.z);
      this._shown = q; this._data = d;
      this._sincronizar();
      this._hlImg = null; this._stamp = null; this._hlKey = null;
      this._wrap.classList.remove('hl');
      this.leyenda();
      const st = $('#ajStats');
      if (st && !q.interp) st.innerHTML = `${fmt(this._items.length)} eventos con ubicación · ${fmt(d.vis.length / 3)} en pantalla<br>Render ${d.stage} ${d.DW}×${d.DH} px · ${d.ms.toFixed(0)} ms · radio ${Math.round(bandwidth(q.z))} m`;
      if (lastMouse) this.hover(lastMouse);
    },
    // Calor por colonia: el calor se recorta a los polígonos de colonias y cada colonia queda
    // separada por una línea fina, así se lee por polígono sin perder las franjas de densidad.
    _recortarPorColonias(d, q) {
      const DW = d.DW, DH = d.DH;
      const c = this._mc || (this._mc = document.createElement('canvas'));
      if (c.width !== DW || c.height !== DH) { c.width = DW; c.height = DH; }
      const x = c.getContext('2d', { willReadFrequently: true });
      x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, DW, DH);
      const k = Math.pow(2, q.z), dpr = d.dpr, offX = q.pad - q.o.x, offY = q.pad - q.o.y;
      const b = q.bounds, S0 = b.getSouth(), N0 = b.getNorth(), W0 = b.getWest(), E0 = b.getEast();
      const todo = new Path2D();
      // 1) Cada colonia se pinta con un color que codifica su número (id + 1)
      for (const z of COLS.zonas) {
        if (z.bb[2] < S0 || z.bb[0] > N0 || z.bb[3] < W0 || z.bb[1] > E0) continue;
        if (!z.p0) z.p0 = z.polys.map(pl => pl.map(r => { const a = new Float64Array(r.length * 2); r.forEach((ll, i) => { const p = this._map.project(ll, 0); a[2 * i] = p.x; a[2 * i + 1] = p.y; }); return a; }));
        const path = new Path2D();
        for (const pl of z.p0) for (const r of pl) {
          for (let i = 0; i < r.length; i += 2) {
            const px = (r[i] * k + offX) * dpr, py = (r[i + 1] * k + offY) * dpr;
            i ? path.lineTo(px, py) : path.moveTo(px, py);
          }
          path.closePath();
        }
        const id = z.i + 1;
        x.fillStyle = `rgb(${id & 255},${id >> 8},0)`;
        x.fill(path, 'evenodd');
        todo.addPath(path);
      }
      // 2) Separación fina entre colonias
      x.globalCompositeOperation = 'destination-out';
      x.lineWidth = Math.max(1.5, 1.6 * dpr); x.lineJoin = 'round';
      x.stroke(todo);
      x.globalCompositeOperation = 'source-over';
      const m = x.getImageData(0, 0, DW, DH).data, cls = d.cls, n = DW * DH;
      const zid = new Int16Array(n), NZ = COLS.zonas.length + 1;
      const suma = new Float32Array(NZ), cuenta = new Uint32Array(NZ);
      for (let i = 0, o = 0; i < n; i++, o += 4) {
        if (m[o + 3] < 250) { zid[i] = 0; continue; }
        const id = m[o] + (m[o + 1] << 8); zid[i] = id;
        suma[id] += cls[i] + 1; cuenta[id]++;
      }
      // 3) Nivel de cada colonia = promedio de su calor; cada píxel mezcla su franja con el nivel de su colonia
      const N = q.N, nivel = new Float32Array(NZ);
      for (let id = 1; id < NZ; id++) nivel[id] = cuenta[id] ? suma[id] / cuenta[id] : 0;
      if (q.interp) {
        // Lluvia: cada colonia toma el valor de su propia zona; la interpolación solo suaviza por dentro
        const zc = this.zonaClase;
        for (let i = 0; i < n; i++) {
          const id = zid[i]; if (!id) { cls[i] = -1; continue; }
          const c0 = zc ? zc[id - 1] : -1, ci = cls[i];
          cls[i] = c0 < 0 ? ci : ci < 0 ? c0 : Math.round(0.4 * ci + 0.6 * c0);
        }
      } else
      for (let i = 0; i < n; i++) {
        const id = zid[i];
        if (!id) { cls[i] = -1; continue; }
        const zn = nivel[id];
        const q2 = 0.55 * (cls[i] + 1) + 0.45 * zn;
        if (q2 < 0.75) { cls[i] = -1; continue; }          // colonias con calor mínimo no se rellenan
        cls[i] = Math.min(N - 1, Math.max(0, Math.round(q2) - 1));
      }
      // 4) Repintar con los colores de la paleta y contornos nítidos
      const img = new Uint32Array(d.img), P = q.col.P, E = q.col.E, edges = CFG.edges;
      const VERDE = oscuro() ? pack(34, 150, 86, 125) : pack(46, 170, 96, 105);
      for (let y = 0; y < DH; y++) {
        const o = y * DW;
        for (let xx = 0; xx < DW; xx++) {
          const i = o + xx, kk = cls[i];
          if (kk < 0) { img[i] = (!q.interp && zid[i]) ? VERDE : 0; continue; }   // colonia sin reportes = verde
          img[i] = (edges && ((xx > 0 && cls[i - 1] !== kk && cls[i - 1] >= 0) || (y > 0 && cls[i - DW] !== kk && cls[i - DW] >= 0))) ? E[kk] : P[kk];
        }
      }
    },
    // Todos los puntos se ven ligeramente; los fallecimientos en rojo
    _puntos(ctx, d, z) {
      const base = (z < 12 ? 1.5 : z < 14 ? 2.1 : z < 16 ? 2.8 : 3.6) * d.dpr;
      const claro = !oscuro();
      ctx.lineWidth = d.dpr * 0.9;
      const dibuja = (fatal) => {
        ctx.beginPath();
        for (let i = 0; i < d.vis.length; i += 3) {
          const it = this._items[d.vis[i + 2]]; if (!it || !!it.ref.fatal !== fatal) continue;
          const x = d.vis[i] * d.dpr, y = d.vis[i + 1] * d.dpr, r = fatal ? base + 1.6 * d.dpr : base;
          ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2);
        }
        ctx.fillStyle = fatal ? '#ff3b3b' : (claro ? 'rgba(20,32,51,.78)' : 'rgba(255,255,255,.88)');
        ctx.strokeStyle = fatal ? 'rgba(255,255,255,.95)' : (claro ? 'rgba(255,255,255,.85)' : 'rgba(0,0,0,.55)');
        ctx.fill(); ctx.stroke();
      };
      dibuja(false); dibuja(true);
    },
    _sincronizar() {
      if (!this._shown || !this._wrap) return;
      const map = this._map, s = map.getZoomScale(map.getZoom(), this._shown.z);
      L.DomUtil.setTransform(this._wrap, map.latLngToLayerPoint(this._shown.bounds.getNorthWest()), s);
    },
    _anim(e) {
      if (!this._shown) return;
      const s = this._map.getZoomScale(e.zoom, this._shown.z);
      const o = this._map._latLngBoundsToNewLayerBounds(this._shown.bounds, e.zoom, e.center).min;
      L.DomUtil.setTransform(this._wrap, o, s);
    },
    valueAt(pt) {
      const d = this._data, q = this._shown; if (!d) return 0;
      const f = (pt.x + q.pad) / d.cell + 1, j = (pt.y + q.pad) / d.cell + 1, i0 = f | 0, j0 = j | 0, tx = f - i0, ty = j - j0;
      const g = d.g, w = d.gw, a = j0 * w + i0;
      if (a < 0 || a + w + 1 >= g.length) return 0;
      return Math.max(0, ((g[a] * (1 - tx) + g[a + 1] * tx) * (1 - ty) + (g[a + w] * (1 - tx) + g[a + w + 1] * tx) * ty) * d.norm);
    },
    pointAt(pt, maxPx = 9) {
      const d = this._data, q = this._shown; if (!d || !this._visible || !CFG.dots) return null;
      let best = null, bd = maxPx * maxPx;
      for (let i = 0; i < d.vis.length; i += 3) {
        const dx = d.vis[i] - (pt.x + q.pad), dy = d.vis[i + 1] - (pt.y + q.pad), dd = dx * dx + dy * dy;
        if (dd < bd) { bd = dd; best = this._items[d.vis[i + 2]]; }
      }
      return best;
    },
    clearHL() {
      if (this._wrap) this._wrap.classList.remove('hl');
      this._hlKey = null;
      const bar = $('#lgBar'); if (bar) bar.classList.remove('sel');
      $('#probe').hidden = true;
    },
    // Resalta solo la franja continua del color que está bajo el cursor
    hover(pt) {
      const d = this._data, q = this._shown;
      if (!d || this._cssAnim || !this._visible) return;
      const v = this.valueAt(pt);
      const x = Math.floor((pt.x + q.pad) * d.dpr), y = Math.floor((pt.y + q.pad) * d.dpr);
      if (x < 0 || y < 0 || x >= d.DW || y >= d.DH) { this.clearHL(); return; }
      const DW = d.DW, DH = d.DH, i = y * DW + x, k = d.cls[i];
      if (k < 0 || !CFG.hover) { this.clearHL(); return; }
      if (!this._stamp) { this._stamp = new Uint32Array(DW * DH); this._queue = new Int32Array(DW * DH); this._sid = 0; }
      const st = this._stamp;
      if (this._hlKey === k && st[i] === this._sid) { this.probe(v, this._info); return; }
      const cls = d.cls, Q = this._queue, id = ++this._sid;
      let head = 0, tail = 0;
      st[i] = id; Q[tail++] = i;
      while (head < tail) {
        const j = Q[head++], jx = j % DW;
        if (jx > 0 && st[j - 1] !== id && cls[j - 1] === k) { st[j - 1] = id; Q[tail++] = j - 1; }
        if (jx < DW - 1 && st[j + 1] !== id && cls[j + 1] === k) { st[j + 1] = id; Q[tail++] = j + 1; }
        if (j >= DW && st[j - DW] !== id && cls[j - DW] === k) { st[j - DW] = id; Q[tail++] = j - DW; }
        if (j < DW * (DH - 1) && st[j + DW] !== id && cls[j + DW] === k) { st[j + DW] = id; Q[tail++] = j + DW; }
      }
      if (!this._hlImg) { this._hlImg = new ImageData(DW, DH); this._hlPx = new Uint32Array(this._hlImg.data.buffer); }
      const px = this._hlPx, HL = q.col.HL, WHITE = 0xFFFFFFFF;
      px.fill(0);
      const inZ = j => j >= 0 && j < DW * DH && st[j] === id;
      for (let t = 0; t < tail; t++) {
        const j = Q[t], jx = j % DW;
        const edge = jx < 2 || jx > DW - 3 || !inZ(j - 1) || !inZ(j + 1) || !inZ(j - DW) || !inZ(j + DW) ||
          !inZ(j - 2) || !inZ(j + 2) || !inZ(j - 2 * DW) || !inZ(j + 2 * DW);
        px[j] = edge ? WHITE : HL[cls[j]];
      }
      this._hc.getContext('2d').putImageData(this._hlImg, 0, 0);
      this._wrap.classList.add('hl');
      const areaKm2 = tail / (d.dpr * d.dpr) * q.mpp * q.mpp / 1e6;
      let ev = 0; const vis = d.vis;
      for (let t = 0; t < vis.length; t += 3) {
        const vx = Math.floor(vis[t] * d.dpr), vy = Math.floor(vis[t + 1] * d.dpr);
        if (vx >= 0 && vy >= 0 && vx < DW && vy < DH && st[vy * DW + vx] === id) ev++;
      }
      this._hlKey = k;
      this._info = { k, areaKm2, ev, color: q.col.pal[k] };
      const bar = $('#lgBar');
      if (bar) { bar.classList.add('sel'); [...bar.children].forEach((s, n) => s.classList.toggle('on', n === k)); }
      this.probe(v, this._info);
    },
    probe(v, info) {
      const el = $('#probe'); if (!info) { el.hidden = true; return; }
      const c = `rgb(${info.color})`;
      el.hidden = false;
      const q = this._shown;
      const sufijo = { historico: ' al año (promedio)', a7: ' en 7 días', atodo: ' en la temporada' }[S.ventana] || ' en 24 h';
      el.innerHTML = (q && q.interp ? `<b>${v.toFixed(1)}</b> mm${sufijo}${esActual() ? ' (pluviómetros)' : ''}<br>` : `<b>${fmtD(v)}</b> eventos/km²<br>`) +
        `<span class="chipc" style="background:${c};color:${c}"></span>Franja nivel ${info.k + 1} de ${q ? q.N : CFG.classes}<br>` +
        `<span class="mut">Área ${info.areaKm2 < 1 ? info.areaKm2.toFixed(2) : info.areaKm2.toFixed(1)} km² · ${fmt(info.ev)} evento${info.ev === 1 ? '' : 's'} en la franja</span>`;
    },
    leyenda() {
      const bar = $('#lgBar'), d = this._data, q = this._shown;
      if (!bar || !d || !q || !this.activa()) return;
      bar.innerHTML = q.col.pal.map(c => `<span style="background:rgb(${c})"></span>`).join('');
      $('#lgMin').textContent = q.interp ? `${Math.round(d.vmin)} mm` : fmtD(d.vmin);
      $('#lgMax').textContent = q.interp ? `${Math.round(d.vmax)}+ mm` : fmtD(d.vmax) + '+';
    },
  });

  // ------------------------------------------------------------ colonias (zonas postales de todo BC)
  const COLS = { zonas: [], municipios: [], capa: null, capaMun: null, hl: null, sel: null, stats: new Map(), rank: new Map(), conReportes: 0, maxN: 0, cacheZona: new Map(), selIdx: -1, hvIdx: -1 };

  async function cargarColonias() {
    try {
      const r = await fetch('/data/colonias-bc.json');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      const aLatLng = pl => pl.map(ring => { const a = []; for (let k = 0; k < ring.length; k += 2) a.push([ring[k], ring[k + 1]]); return a; });
      COLS.zonas = j.z.map((z, i) => {
        const polys = z[3].map(aLatLng);
        let s = 90, n = -90, w = 180, e = -180;
        polys.forEach(pl => pl.forEach(ring => ring.forEach(([la, lo]) => { if (la < s) s = la; if (la > n) n = la; if (lo < w) w = lo; if (lo > e) e = lo; })));
        return { i, cp: z[0], mu: z[1], nm: z[2], polys, bb: [s, w, n, e] };
      });
      COLS.municipios = j.mu.map(m => ({ n: m[0], polys: m[1].map(aLatLng) }));
      dibujarColonias();
      if (S.data) { calcularZonas(filtrar()); estiloColonias(); }
      if (HD) HD.request();
      if (S.capa === 'lluvia' && S.hist) pintarLluvia();
    } catch (e) { console.warn('No se pudieron cargar las colonias:', e.message); }
  }

  function dibujarColonias() {
    const rend = L.canvas({ pane: 'colonias', padding: 0.4 });
    COLS.capa = L.layerGroup(COLS.zonas.map(z => { z.layer = L.polygon(z.polys, { renderer: rend, interactive: false, smoothFactor: 0.6 }); return z.layer; }));
    COLS.capaMun = L.layerGroup(COLS.municipios.map(m => L.polygon(m.polys, { renderer: rend, interactive: false, fill: false, weight: 1.6, smoothFactor: 0.8 })));
    COLS.hl = L.polygon([], { pane: 'resaltado', interactive: false, weight: 2.4, color: '#ffffff', fill: true, fillColor: '#ffffff', fillOpacity: 0.07 }).addTo(map);
    COLS.sel = L.polygon([], { pane: 'resaltado', interactive: false, weight: 3, color: '#4cc3ff', fill: true, fillColor: '#4cc3ff', fillOpacity: 0.1, dashArray: null }).addTo(map);
    COLS.capa.addTo(map); COLS.capaMun.addTo(map);
  }

  // ¿En qué zona cae un punto? (par-impar sobre todos los anillos)
  function enZona(z, la, lo) {
    const b = z.bb; if (la < b[0] || la > b[2] || lo < b[1] || lo > b[3]) return false;
    let dentro = false;
    for (const pl of z.polys) for (const r of pl) {
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [yi, xi] = r[i], [yj, xj] = r[j];
        if (((yi > la) !== (yj > la)) && (lo < (xj - xi) * (la - yi) / (yj - yi) + xi)) dentro = !dentro;
      }
    }
    return dentro;
  }
  function zonaEn(la, lo) {
    let best = -1, ba = Infinity;
    for (const z of COLS.zonas) {
      if (!enZona(z, la, lo)) continue;
      const a = (z.bb[2] - z.bb[0]) * (z.bb[3] - z.bb[1]);
      if (a < ba) { ba = a; best = z.i; }
    }
    return best;
  }

  function calcularZonas(lista) {
    if (!COLS.zonas.length) return;
    const st = new Map();
    for (const i of lista) {
      if (i.lat == null) continue;
      const key = i.lat + ',' + i.lng;
      let zi = COLS.cacheZona.get(key);
      if (zi === undefined) { zi = zonaEn(i.lat, i.lng); COLS.cacheZona.set(key, zi); }
      if (zi < 0) continue;
      const s = st.get(zi) || { n: 0, muertes: 0, rescatados: 0, personas: 0, tipos: new Map(), anios: new Map(), dias: new Map(), ultima: null, items: [] };
      s.n++; s.muertes += i.muertes; s.personas += i.personas; s.rescatados += i.rescatados || 0;
      i.tipos.forEach(t => s.tipos.set(t, (s.tipos.get(t) || 0) + 1));
      if (i.anio) s.anios.set(i.anio, (s.anios.get(i.anio) || 0) + 1);
      const t = tiempoItem(i); if (t) { const k = isoLocal(new Date(t)); s.dias.set(k, (s.dias.get(k) || 0) + 1); }
      if (i.fecha && (!s.ultima || i.fecha > s.ultima)) s.ultima = i.fecha;
      s.items.push(i);
      st.set(zi, s);
    }
    COLS.stats = st;
    const orden = [...st.entries()].sort((a, b) => b[1].n - a[1].n || b[1].muertes - a[1].muertes);
    COLS.rank = new Map(orden.map(([zi], k) => [zi, k + 1]));
    COLS.conReportes = orden.length;
    COLS.maxN = orden.length ? orden[0][1].n : 0;
  }

  function claseColonia(n) {
    if (!n || !COLS.maxN) return -1;
    const N = 7; if (COLS.maxN <= 1) return N - 1;
    return Math.min(N - 1, Math.floor(Math.log(n) / Math.log(COLS.maxN) * (N - 1) + 0.0001));
  }
  function estiloColonias() {
    if (!COLS.capa) return;
    const vis = CFG.colonias || CFG.modo === 'colonias';
    if (vis && !map.hasLayer(COLS.capa)) { COLS.capa.addTo(map); COLS.capaMun.addTo(map); }
    if (!vis && map.hasLayer(COLS.capa)) { map.removeLayer(COLS.capa); map.removeLayer(COLS.capaMun); }
    if (!vis) return;
    const os = oscuro(), modoCol = CFG.modo === 'colonias' && S.capa !== 'lluvia';
    const linea = os ? 'rgba(255,255,255,.22)' : 'rgba(20,32,51,.28)';
    const pal = rampa(PALETAS[CFG.palette] || PALETAS.clasico, 7);
    COLS.zonas.forEach(z => {
      const s = COLS.stats.get(z.i), k = claseColonia(s ? s.n : 0);
      z.layer.setStyle({
        color: linea, weight: modoCol ? 0.8 : 0.6,
        fill: true, fillColor: k >= 0 ? `rgb(${pal[k]})` : '#22a056',
        fillOpacity: modoCol ? (k >= 0 ? 0.42 + 0.4 * k / 6 : 0.3) : 0,
      });
    });
    COLS.capaMun.eachLayer(l => l.setStyle({ color: os ? 'rgba(255,255,255,.75)' : 'rgba(20,32,51,.7)' }));
    COLS.hl.setStyle({ color: os ? '#ffffff' : '#0d1b2e', fillColor: os ? '#ffffff' : '#0d1b2e' });
  }

  // Modo actual: reportes por día de las últimas 2 semanas
  function miniDias(s, ancho = 190) {
    const hoy = new Date(), dias = [];
    for (let k = 13; k >= 0; k--) { const d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - k); dias.push([d, s.dias.get(isoLocal(d)) || 0]); }
    const max = Math.max(1, ...dias.map(x => x[1])), H = 26, bw = ancho / dias.length;
    let svg = `<svg class="spark" viewBox="0 0 ${ancho} ${H + 11}" width="${ancho}" height="${H + 11}" aria-hidden="true">`;
    dias.forEach(([, v], k) => { const h = v ? Math.max(2, v / max * H) : 1; svg += `<rect x="${k * bw + 1.5}" y="${H - h}" width="${bw - 3}" height="${h}" rx="1.5" class="${v ? 'on' : ''}"/>`; });
    const dm = d => d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
    return svg + `<text x="0" y="${H + 10}">${dm(dias[0][0])}</text><text x="${ancho}" y="${H + 10}" text-anchor="end">hoy</text></svg>`;
  }
  function miniHistorico(s, ancho = 190) {
    if (esActual()) return miniDias(s, ancho);
    const hoy = new Date().getFullYear(), anios = [];
    for (let a = hoy - 9; a <= hoy; a++) anios.push([a, s.anios.get(a) || 0]);
    const previos = [...s.anios.entries()].filter(([a]) => a < hoy - 9).reduce((t, [, v]) => t + v, 0);
    const max = Math.max(1, ...anios.map(x => x[1])), H = 26, bw = ancho / anios.length;
    let svg = `<svg class="spark" viewBox="0 0 ${ancho} ${H + 11}" width="${ancho}" height="${H + 11}" aria-hidden="true">`;
    anios.forEach(([a, v], k) => {
      const h = v ? Math.max(2, v / max * H) : 1;
      svg += `<rect x="${k * bw + 1.5}" y="${H - h}" width="${bw - 3}" height="${h}" rx="1.5" class="${v ? 'on' : ''}"/>`;
    });
    svg += `<text x="0" y="${H + 10}">${hoy - 9}</text><text x="${ancho}" y="${H + 10}" text-anchor="end">${hoy}</text></svg>`;
    return svg + (previos ? `<div class="mut sm">+ ${previos} reporte${previos > 1 ? 's' : ''} antes de ${hoy - 9}</div>` : '');
  }
  function nombresZona(z, max = 5) {
    const n = z.nm.length;
    return n ? esc(z.nm.slice(0, max).join(', ')) + (n > max ? ` <span class="mut">y ${n - max} más</span>` : '') : '<span class="mut">Zona sin nombre en el catálogo</span>';
  }
  function tooltipZona(z) {
    if (S.capa === 'lluvia') return tooltipLluvia(z);
    const s = COLS.stats.get(z.i);
    let h = `<div class="tt-t">${nombresZona(z, 4)}</div><div class="mut">C.P. ${esc(z.cp)} · ${esc(z.mu)}</div>`;
    if (!s) return h + `<div class="tt-l">Sin reportes con los filtros actuales</div>`;
    const tipo = [...s.tipos.entries()].sort((a, b) => b[1] - a[1])[0];
    const anios = [...s.anios.keys()].sort();
    h += `<div class="tt-l"><b>${s.n}</b> reporte${s.n > 1 ? 's' : ''}${s.muertes ? ` · <b class="rojo">${s.muertes} fallecimiento${s.muertes > 1 ? 's' : ''}</b>` : ''} · lugar ${COLS.rank.get(z.i)} de ${COLS.conReportes}</div>`;
    if (tipo) h += `<div class="mut">Más frecuente: ${esc(tipo[0])}</div>`;
    if (esActual()) {
      const ult = s.items.reduce((a, i) => (tiempoItem(i) > tiempoItem(a) ? i : a), s.items[0]);
      h += `<div class="mut">Último reporte: ${fechaItem(ult)}${s.rescatados ? ` · ${s.rescatados} rescatada${s.rescatados > 1 ? 's' : ''}` : ''}</div>`;
    } else if (anios.length) h += `<div class="mut">Histórico ${anios[0]}${anios.length > 1 ? '–' + anios[anios.length - 1] : ''} · último: ${fechaCorta(s.ultima)}</div>`;
    return h + miniHistorico(s, 200) + `<div class="tt-hint">Clic para ver la ficha</div>`;
  }
  function fichaZona(z) {
    if (S.capa === 'lluvia') return fichaLluvia(z);
    const s = COLS.stats.get(z.i);
    let h = `<button class="fx" id="fichaCerrar" aria-label="Cerrar">×</button>
      <div class="f-k">Colonia · C.P. ${esc(z.cp)} · ${esc(z.mu)}</div>
      <div class="f-t">${nombresZona(z, 8)}</div>`;
    if (!s) return h + `<div class="f-l">Sin reportes con los filtros actuales.</div><div class="cb"><button id="fichaZoom">Acercar</button></div>`;
    const tipos = [...s.tipos.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    h += `<div class="f-kpis"><div><b>${s.n}</b>reportes</div><div><b class="${s.muertes ? 'rojo' : ''}">${s.muertes}</b>fallecimientos</div><div><b>${COLS.rank.get(z.i)}°</b>de ${COLS.conReportes}</div></div>`;
    h += `<div class="f-s">${esActual() ? 'Reportes por día (últimas 2 semanas)' : 'Reportes por año'}</div>${miniHistorico(s, 250)}`;
    h += `<div class="f-s">Lo que más ocurre</div>` + tipos.map(([t, n]) => `<div class="f-r"><span>${esc(t)}</span><b>${n}</b></div>`).join('');
    const ult = s.items.slice().sort((a, b) => tiempoItem(b) - tiempoItem(a)).slice(0, 3);
    h += `<div class="f-s">Últimos reportes</div>` + ult.map(i => `<div class="f-r"><span>${esc(i.tipos[0] || 'Incidente')}</span><span class="mut">${fechaItem(i)}</span></div>`).join('');
    return h + `<div class="cb"><button id="fichaZoom">Acercar</button></div>`;
  }
  function seleccionarZona(zi) {
    COLS.selIdx = zi;
    const f = $('#ficha');
    if (zi < 0) { COLS.sel.setLatLngs([]); f.hidden = true; return; }
    const z = COLS.zonas[zi];
    COLS.sel.setLatLngs(z.polys);
    f.innerHTML = fichaZona(z); f.hidden = false;
  }
  function hoverZona(latlng, e) {
    const tt = $('#tt');
    if (!CFG.colonias && CFG.modo !== 'colonias') { tt.hidden = true; return; }
    const zi = zonaEn(latlng.lat, latlng.lng);
    if (zi !== COLS.hvIdx) { COLS.hvIdx = zi; COLS.hl.setLatLngs(zi >= 0 ? COLS.zonas[zi].polys : []); if (zi >= 0) tt.innerHTML = tooltipZona(COLS.zonas[zi]); }
    if (zi < 0) { tt.hidden = true; return; }
    tt.hidden = false;
    const r = $('#map').getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top, w = tt.offsetWidth, h = tt.offsetHeight;
    tt.style.left = Math.min(x + 16, r.width - w - 8) + 'px';
    tt.style.top = Math.min(y + 16, r.height - h - 8) + 'px';
  }
  function limpiarHoverZona() { COLS.hvIdx = -1; if (COLS.hl) COLS.hl.setLatLngs([]); $('#tt').hidden = true; }

  // ------------------------------------------------------------ mapa base y arranque
  function ponerBase() {
    baseLayers.forEach(l => map.removeLayer(l)); baseLayers = [];
    const b = BASES[S.base];
    const opt = { maxNativeZoom: b.max, maxZoom: 19, keepBuffer: 4, updateWhenZooming: false };
    baseLayers.push(L.tileLayer(ESRI + b.base + '/MapServer/tile/{z}/{y}/{x}', { ...opt, attribution: ATTR }).addTo(map));
    baseLayers.push(L.tileLayer(ESRI + b.ref + '/MapServer/tile/{z}/{y}/{x}', { ...opt, pane: 'etiquetas' }).addTo(map));
    document.body.dataset.base = S.base;
  }

  let lastMouse = null, hoverRaf = 0, lastEvt = null;
  function initMapa() {
    map = L.map('map', { zoomControl: false, attributionControl: true, minZoom: 6, maxZoom: 19, zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 90, wheelDebounceTime: 30 });
    L.control.zoom({ position: 'topright' }).addTo(map);
    L.control.scale({ position: 'bottomleft', imperial: false, maxWidth: 120 }).addTo(map);
    const Norte = L.Control.extend({ options: { position: 'topright' }, onAdd() {
      const d = L.DomUtil.create('div', 'norte');
      d.innerHTML = '<svg viewBox="0 0 40 40" aria-label="Norte"><circle cx="20" cy="20" r="18"/><path d="M20 6l6 16h-12z" class="n1"/><path d="M20 34l-6-12h12z" class="n2"/><text x="20" y="15.5" text-anchor="middle">N</text></svg>';
      return d; } });
    new Norte().addTo(map);
    const pane = (n, z, pe) => { map.createPane(n); map.getPane(n).style.zIndex = z; if (pe === false) map.getPane(n).style.pointerEvents = 'none'; };
    pane('calor', 410, false); pane('colonias', 420, false); pane('etiquetas', 430, false); pane('resaltado', 440, false); pane('critico', 620, false); pane('pines', 630);
    ponerBase();
    rainLabels = L.layerGroup().addTo(map);
    fantasmas = L.layerGroup().addTo(map);
    critLayer = L.layerGroup().addTo(map);
    HD = new HeatLayer().addTo(map);
    LL = new HeatLayer({ interp: true, radio: 26000 }).addTo(map); LL.setVisible(false);
    const v = VISTAS[S.municipio]; map.setView(v.c, v.z);

    map.on('mousemove', e => {
      lastMouse = e.containerPoint; lastEvt = e.originalEvent;
      const ll = e.latlng;
      if (!hoverRaf) hoverRaf = requestAnimationFrame(() => {
        hoverRaf = 0; if (!lastMouse) return;
        if (S.capa === 'lluvia') LL.hover(lastMouse); else if (modoCalor()) HD.hover(lastMouse);
        if (COLS.zonas.length) hoverZona(ll, lastEvt);
      });
    });
    map.on('mouseout movestart zoomstart', () => { lastMouse = null; HD.clearHL(); LL.clearHL(); limpiarHoverZona(); });
    map.on('click', e => {
      const it = (S.capa !== 'lluvia' && modoCalor()) ? HD.pointAt(e.containerPoint) : null;
      if (it) { L.popup({ maxWidth: 300 }).setLatLng([it.lat, it.lng]).setContent(popup(it.ref)).openOn(map); return; }
      if (COLS.zonas.length) seleccionarZona(zonaEn(e.latlng.lat, e.latlng.lng));
    });
    cargarColonias();
    cargarHistorico();
  }

  // ------------------------------------------------------------ lluvia por colonias (entorno azul)
  async function cargarHistorico() {
    try {
      const r = await fetch('/api/lluvia-historica', { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      S.hist = r.ok ? await r.json() : null;
      if (S.capa === 'lluvia') { pintarLluvia(); pintarLeyenda(); }
    } catch (e) { console.warn('Histórico de lluvia no disponible:', e.message); }
    clearTimeout(cargarHistorico.t);
    cargarHistorico.t = setTimeout(cargarHistorico, (S.hist && S.hist.estado === 'listo' ? 30 : 3) * 60000);
  }
  // Estadísticas de lluvia de una celda (grupo de colonias)
  function statsLluvia(ci) {
    const h = S.hist; if (!h || ci == null || !h.celdas[ci]) return null;
    const c = h.celdas[ci], anios = new Map(), porMes = Array.from({ length: 12 }, () => []);
    h.meses.forEach((m, i) => {
      const v = c.m[i]; if (v == null) return;
      const a = +m.slice(0, 4), mm = +m.slice(5, 7) - 1;
      const o = anios.get(a) || { total: 0, meses: 0 }; o.total += v; o.meses++; anios.set(a, o);
      porMes[mm].push(v);
    });
    const completos = [...anios.entries()].filter(([, o]) => o.meses === 12);
    const promedio = completos.length ? completos.reduce((t, [, o]) => t + o.total, 0) / completos.length
      : (() => { const n = [...anios.values()].reduce((t, o) => t + o.meses, 0); const tot = [...anios.values()].reduce((t, o) => t + o.total, 0); return n ? tot / n * 12 : null; })();
    let maxMes = null; h.meses.forEach((m, i) => { const v = c.m[i]; if (v != null && (!maxMes || v > maxMes.v)) maxMes = { m, v }; });
    const ult12 = h.meses.slice(-12).map((m, k) => [m, c.m[h.meses.length - 12 + k]]);
    return { h24: c.h24, promedio, anios, porMes: porMes.map(a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)), maxMes, ult12, tiene: c.tiene };
  }
  function valorLluvia(ci) {
    const st = statsLluvia(ci); if (!st) return null;
    if (S.ventana === 'historico' && !st.tiene) return null;   // esa zona aún se está descargando
    return S.ventana === 'historico' ? st.promedio : st.h24;
  }
  // ---- Lluvia ACTUAL: medida por pluviómetros e interpolada con la misma lógica (y colores) que el histórico
  const centroZona = z => z.c || (z.c = { lat: (z.bb[0] + z.bb[2]) / 2, lng: (z.bb[1] + z.bb[3]) / 2 });
  function pluvCercanos(z, ests = pluviometros()) {
    const c = centroZona(z);
    return ests.map(e => ({ e, d: distM(c, e) })).filter(x => x.d <= RADIO_PLUVIO).sort((a, b) => a.d - b.d);
  }
  function valorZonaActual(z, ests) {
    let num = 0, den = 0;
    for (const { e, d } of pluvCercanos(z, ests)) {
      const v = valorEstacion(e); if (v == null) continue;
      const q = (1 - (d / RADIO_PLUVIO) ** 2) ** 2 + 1e-4; num += q * v; den += q;
    }
    return den ? num / den : null;
  }
  function pintarLluviaActual() {
    LL.opt.radio = RADIO_PLUVIO;
    const con = pluviometros().filter(e => valorEstacion(e) != null);   // sin dato en la ventana = no se dibuja
    const items = con.map(e => ({ lat: e.lat, lng: e.lng, w: valorEstacion(e), ref: { estacion: e.id } }));
    const max = items.length ? Math.max(...items.map(x => x.w)) : 0;
    const rango = S.ventana === 'a24' ? [0, Math.max(S.data.umbrales.alerta, Math.ceil(max))] : [0, Math.max(50, Math.ceil(max / 10) * 10)];
    LL.setRango(rango);
    if (COLS.zonas.length) {
      const N = LLUVIA_PAL.length, zc = new Int8Array(COLS.zonas.length).fill(-1);
      COLS.zonas.forEach(z => { const v = valorZonaActual(z, con); if (v != null) zc[z.i] = Math.max(0, Math.min(N - 1, Math.floor((v - rango[0]) / (rango[1] - rango[0]) * N))); });
      LL.zonaClase = zc;
    }
    const firma = 'actual|' + S.ventana + '|' + items.map(x => `${x.ref.estacion}:${x.w}@${x.lat},${x.lng}`).join(',') + '|' + rango.join('-');
    // ¿Qué cambió desde la última vez? (solo se anima si es la misma vista y ya había datos)
    const clave = S.ventana, previo = S.prevPluv && S.prevPluv.clave === clave ? S.prevPluv.m : null;
    const ahora = new Map(con.map(e => [e.id, { lat: e.lat, lng: e.lng, v: valorEstacion(e) }]));
    const cambio = previo && firma !== LL._firma;
    if (!LL.setData(items, firma, !!cambio)) LL.request();
    LL.setVisible(true);
    // Pluviómetros quitados o movidos: su etiqueta se desvanece en el lugar anterior
    if (previo) previo.forEach((p, id) => {
      const n = ahora.get(id);
      if (n && n.lat === p.lat && n.lng === p.lng) return;
      const icon = L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="pluv sale"><span class="pdot"></span><span class="plbl">${fmt(p.v)} mm<small>${esc(id)}</small></span></div>` });
      const m = L.marker([p.lat, p.lng], { icon, pane: 'critico', interactive: false, keyboard: false }).addTo(fantasmas);
      setTimeout(() => fantasmas.removeLayer(m), 1300);
    });
    // Cada pluviómetro con su lectura; los nuevos o cambiados aparecen con ondas
    con.forEach(e => {
      const v = valorEstacion(e), p = previo && previo.get(e.id);
      const nuevo = previo && (!p || p.v !== v || p.lat !== e.lat || p.lng !== e.lng);
      const icon = L.divIcon({ className: '', iconSize: [0, 0],
        html: `<div class="pluv${nuevo ? ' nuevo' : ''}"><span class="onda"></span><span class="onda o2"></span><span class="pdot"></span><span class="plbl">${fmt(v)} mm<small>${esc(e.id)}</small></span></div>` });
      L.marker([e.lat, e.lng], { icon, pane: 'critico', interactive: false, keyboard: false }).addTo(rainLabels);
    });
    S.prevPluv = { clave, m: ahora };
  }
  function pintarLluvia() {
    rainLabels.clearLayers();
    if (S.capa !== 'lluvia') { LL.setVisible(false); return; }
    HD.setVisible(false);
    if (esActual()) return pintarLluviaActual();
    LL.opt.radio = 26000;
    const h = S.hist;
    if (!h) { LL.setData([], 'vacio'); LL.setVisible(true); return; }
    const items = h.celdas.map((c, i) => ({ lat: c.lat, lng: c.lng, w: valorLluvia(i), ref: { celda: i } })).filter(x => x.w != null);
    const vals = items.map(x => x.w), max = vals.length ? Math.max(...vals) : 0;
    // 24 h: escala de 0 al umbral de alerta (o más si llovió más); histórico: del mínimo al máximo de BC
    const rango = S.ventana === 'historico'
      ? [Math.floor(Math.min(...vals, 1e9) / 10) * 10 || 0, Math.ceil(Math.max(max, 50) / 10) * 10]
      : [0, Math.max(S.data.umbrales.alerta, Math.ceil(max))];
    LL.setRango(rango);
    if (COLS.zonas.length && h.zonaCelda) {
      const N = LLUVIA_PAL.length, zc = new Int8Array(COLS.zonas.length).fill(-1);
      COLS.zonas.forEach(z => { const v = valorLluvia(h.zonaCelda[z.i]); if (v != null) zc[z.i] = Math.max(0, Math.min(N - 1, Math.floor((v - rango[0]) / (rango[1] - rango[0]) * N))); });
      LL.zonaClase = zc;
    }
    const firma = S.ventana + '|' + vals.map(v => v.toFixed(1)).join(',') + '|' + rango.join('-');
    if (!LL.setData(items, firma)) LL.request();
    LL.setVisible(true);
  }
  function celdaDeZona(zi) { return S.hist && S.hist.zonaCelda ? S.hist.zonaCelda[zi] : null; }
  function barrasMm(pares, ancho, alto = 30) {
    const vals = pares.map(p => p[1] || 0), max = Math.max(1, ...vals), bw = ancho / pares.length;
    let svg = `<svg class="spark lluv" viewBox="0 0 ${ancho} ${alto + 11}" width="${ancho}" height="${alto + 11}" aria-hidden="true">`;
    pares.forEach(([, v], k) => { const hh = v ? Math.max(2, v / max * alto) : 1; svg += `<rect x="${k * bw + 1.2}" y="${alto - hh}" width="${Math.max(1, bw - 2.4)}" height="${hh}" rx="1.5" class="${v ? 'on' : ''}"><title>${v == null ? 's/d' : v.toFixed(1) + ' mm'}</title></rect>`; });
    svg += `<text x="0" y="${alto + 10}">${esc(pares[0][0])}</text><text x="${ancho}" y="${alto + 10}" text-anchor="end">${esc(pares[pares.length - 1][0])}</text></svg>`;
    return svg;
  }
  function barrasDias(e, ancho, alto = 30) {
    const hoy = new Date(), pares = [];
    for (let k = 13; k >= 0; k--) { const d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - k); pares.push([k ? d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : 'hoy', (e.dias || {})[isoLocal(d)] ?? null]); }
    return barrasMm(pares, ancho, alto);
  }
  function tooltipLluviaActual(z) {
    let h = `<div class="tt-t">${nombresZona(z, 4)}</div><div class="mut">C.P. ${esc(z.cp)} · ${esc(z.mu)}</div>`;
    const cerca = pluvCercanos(z);
    if (!cerca.length) return h + `<div class="tt-l">Sin pluviómetro a menos de ${RADIO_PLUVIO / 1000} km</div>`;
    const v = valorZonaActual(z, cerca.map(x => x.e)), { e, d } = cerca[0];
    h += `<div class="tt-l"><b class="azul">${v == null ? '–' : v.toFixed(1)} mm</b> ${VENTANAS[S.ventana]} (estimado)</div>`;
    h += `<div class="mut">Pluviómetro más cercano: <b>${esc(e.id)}</b> a ${(d / 1000).toFixed(1)} km${e.ultima ? ` · última lectura ${fechaHora(e.ultima.ts)}` : ''}</div>`;
    if (e.n) h += barrasDias(e, 200);
    return h + `<div class="tt-hint">Clic para ver los pluviómetros</div>`;
  }
  function fichaLluviaActual(z) {
    let h = `<button class="fx" id="fichaCerrar" aria-label="Cerrar">×</button>
      <div class="f-k azul">Lluvia medida · C.P. ${esc(z.cp)} · ${esc(z.mu)}</div><div class="f-t">${nombresZona(z, 8)}</div>`;
    const cerca = pluvCercanos(z);
    if (!cerca.length) return h + `<div class="f-l">No hay pluviómetros a menos de ${RADIO_PLUVIO / 1000} km de esta colonia.</div><div class="cb"><button id="fichaZoom">Acercar</button></div>`;
    const { e } = cerca[0];
    h += `<div class="f-kpis"><div><b class="azul">${e.h24 == null ? '–' : fmt(e.h24)}</b>mm últimas 24 h</div><div><b>${e.d7 == null ? '–' : fmt(e.d7)}</b>mm 7 días</div><div><b>${e.total == null ? '–' : fmt(e.total)}</b>mm temporada</div></div>`;
    h += `<div class="f-s">Pluviómetro ${esc(e.id)}${e.nombre ? ' · ' + esc(e.nombre) : ''} (mm por día)</div>${barrasDias(e, 250, 34)}`;
    h += `<div class="f-s">Pluviómetros cercanos</div>` + cerca.slice(0, 5).map(({ e: x, d }) => `<div class="f-r"><span>${esc(x.id)} <span class="mut">${(d / 1000).toFixed(1)} km</span></span><b>${x.h24 == null ? 'sin lectura' : fmt(x.h24) + ' mm / 24 h'}</b></div>`).join('');
    if (e.ultima) h += `<div class="f-r"><span>Última lectura</span><b>${fechaHora(e.ultima.ts)} · ${fmt(e.ultima.mm)} mm</b></div>`;
    h += `<div class="note sm">Fuente: lecturas manuales de pluviómetros capturadas por alumnos. El valor de la colonia se estima con los pluviómetros a menos de ${RADIO_PLUVIO / 1000} km.</div>`;
    return h + `<div class="cb"><button id="fichaZoom">Acercar</button></div>`;
  }
  // Aviso mientras el servidor vuelve a descargar el histórico (por ejemplo, después de un deploy)
  function avisoDescarga(st) {
    const h = S.hist;
    if (!h || h.listas >= h.total || (st && st.tiene)) return '';
    return `<div class="mut" style="color:#ffb067">Histórico de esta zona descargándose (${h.listas} de ${h.total} zonas listas). Se completa solo.</div>`;
  }
  function tooltipLluvia(z) {
    if (esActual()) return tooltipLluviaActual(z);
    const st = statsLluvia(celdaDeZona(z.i));
    let h = `<div class="tt-t">${nombresZona(z, 4)}</div><div class="mut">C.P. ${esc(z.cp)} · ${esc(z.mu)}</div>`;
    if (!st) return h + `<div class="tt-l">${S.hist ? 'Sin datos de lluvia para esta zona' : 'Cargando datos de lluvia…'}</div>`;
    h += `<div class="tt-l"><b class="azul">${st.h24 == null ? '–' : st.h24.toFixed(1)} mm</b> en las últimas 24 h</div>` + avisoDescarga(st);
    if (st.tiene && st.promedio != null) h += `<div class="mut">Promedio anual: <b>${Math.round(st.promedio)} mm</b>${st.maxMes ? ` · mes más lluvioso: ${fechaMes(st.maxMes.m)} (${Math.round(st.maxMes.v)} mm)` : ''}</div>`;
    if (st.ult12.some(p => p[1] != null)) h += barrasMm(st.ult12.map(([m, v]) => [mesCorto(m), v]), 200);
    return h + `<div class="tt-hint">Clic para ver el histórico de lluvia</div>`;
  }
  function fichaLluvia(z) {
    if (esActual()) return fichaLluviaActual(z);
    const st = statsLluvia(celdaDeZona(z.i));
    let h = `<button class="fx" id="fichaCerrar" aria-label="Cerrar">×</button>
      <div class="f-k azul">Lluvia · C.P. ${esc(z.cp)} · ${esc(z.mu)}</div><div class="f-t">${nombresZona(z, 8)}</div>`;
    if (!st) return h + `<div class="f-l">${S.hist ? 'Sin datos de lluvia para esta zona.' : 'Cargando datos de lluvia…'}</div><div class="cb"><button id="fichaZoom">Acercar</button></div>`;
    const anioAct = new Date().getFullYear(), act = st.anios.get(anioAct);
    h += `<div class="f-kpis"><div><b class="azul">${st.h24 == null ? '–' : st.h24.toFixed(1)}</b>mm últimas 24 h</div><div><b>${st.tiene && act ? Math.round(act.total) : '–'}</b>mm en ${anioAct}</div><div><b>${st.tiene && st.promedio != null ? Math.round(st.promedio) : '–'}</b>mm promedio/año</div></div>` + avisoDescarga(st);
    h += `<div class="f-s">Lluvia de los últimos 12 meses (mm)</div>${barrasMm(st.ult12.map(([m, v]) => [mesCorto(m), v]), 250, 34)}`;
    const meses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    h += `<div class="f-s">Promedio por mes (mm)</div>${barrasMm(st.porMes.map((v, k) => [meses[k], v]), 250, 34)}`;
    h += `<div class="f-s">Total por año</div>` + [...st.anios.entries()].sort((a, b) => b[0] - a[0]).map(([a, o]) => `<div class="f-r"><span>${a}${o.meses < 12 ? ` <span class="mut">(${o.meses} meses)</span>` : ''}</span><b>${Math.round(o.total)} mm</b></div>`).join('');
    if (st.maxMes) h += `<div class="f-r"><span>Mes más lluvioso</span><b>${fechaMes(st.maxMes.m)} · ${Math.round(st.maxMes.v)} mm</b></div>`;
    h += `<div class="note sm">Fuente: ${esc(S.hist.fuente)}. Valor por zona de ~${Math.round(S.hist.resolucionGrados * 111)} km; colonias vecinas pueden compartir dato.</div>`;
    return h + `<div class="cb"><button id="fichaZoom">Acercar</button></div>`;
  }
  const mesCorto = m => ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][+m.slice(5, 7) - 1] + ' ' + m.slice(2, 4);
  const fechaMes = m => ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);

  function pintarMapa(lista) {
    pintarLluvia();
    if (S.capa !== 'lluvia') {
      const items = lista.filter(i => i.lat != null && (S.capa !== 'vidas' || esVida(i)))
        .map(i => ({ lat: i.lat, lng: i.lng, w: 1, ref: i }));
      // Incluye las coordenadas: si se corrige la ubicación de un reporte, el mapa de calor se recalcula
      const firma = S.modo + '|' + S.capa + '|' + items.map(x => `${x.ref.id}@${x.lat},${x.lng}`).join(',');
      const misma = HD._firma && HD._firma.startsWith(S.modo + '|' + S.capa + '|');
      HD.setData(items, firma, esActual() && misma);
      HD.setVisible(modoCalor());
    }
    calcularZonas(S.capa === 'vidas' ? lista.filter(esVida) : lista);
    estiloColonias();
    if (COLS.selIdx >= 0 && !$('#ficha').hidden) $('#ficha').innerHTML = fichaZona(COLS.zonas[COLS.selIdx]);
    pintarLeyenda();
  }

  function pintarPuntos() { if (HD) HD.request(); }

  function pintarLeyenda() {
    const el = $('#legend');
    if (S.capa === 'lluvia' && esActual()) {
      const p = S.data.pluvio || {}, ests = pluviometros(), con = ests.filter(e => valorEstacion(e) != null);
      el.innerHTML = `<h4>Lluvia medida por pluviómetros · ${esc(VENTANAS[S.ventana])}</h4>
        <div class="lbar" id="lgBar"></div>
        <div class="ends"><span id="lgMin">–</span><span>Menos → Más lluvia</span><span id="lgMax">–</span></div>` +
        `<div class="row">${p.error ? `<span class="rojo">Hoja de lluvia: ${esc(p.error)}</span>` :
          !ests.length ? 'Aún no hay pluviómetros con lecturas' :
          `${con.length} de ${ests.length} pluviómetro${ests.length > 1 ? 's' : ''} con dato · alcance ${RADIO_PLUVIO / 1000} km`}</div>`;
      LL.leyenda();
      return;
    }
    if (S.capa === 'lluvia') {
      const h = S.hist;
      el.innerHTML = `<h4>${S.ventana === 'historico' ? 'Lluvia promedio anual por colonia' : 'Lluvia de las últimas 24 h por colonia'}</h4>
        <div class="lbar" id="lgBar"></div>
        <div class="ends"><span id="lgMin">–</span><span>Menos → Más lluvia</span><span id="lgMax">–</span></div>` +
        (!h ? `<div class="row">Cargando datos de lluvia…</div>` :
          h.listas < h.total ? `<div class="row" style="color:#ffb067">Descargando histórico de lluvia: ${h.listas} de ${h.total} zonas (se completa solo)</div>` :
          `<div class="row">${S.ventana === 'historico' ? `Desde ${h.desde.slice(0, 4)} · ` : ''}Fuente: Open-Meteo</div>`);
      LL.leyenda();
      return;
    }
    if (CFG.modo === 'colonias') {
      const pal = rampa(PALETAS[CFG.palette] || PALETAS.clasico, 7);
      el.innerHTML = `<h4>Reportes por colonia${S.capa === 'vidas' ? ' (personas en riesgo)' : ''}</h4><div class="lbar">${pal.map(c => `<span style="background:rgb(${c})"></span>`).join('')}</div>
        <div class="ends"><span>1</span><span>${COLS.conReportes} colonias con reportes</span><span>${COLS.maxN || '–'}</span></div>
        <div class="row"><span class="sw-verde"></span>Sin reportes</div>`;
      return;
    }
    el.innerHTML = `<h4>${S.capa === 'vidas' ? 'Eventos con personas en riesgo por km²' : 'Eventos por km²'}${esActual() ? ' · actuales' : ''}</h4>
      <div class="lbar" id="lgBar"></div>
      <div class="ends"><span id="lgMin">–</span><span>Baja → Alta densidad</span><span id="lgMax">–</span></div>` +
      `<div class="row">${CFG.modo === 'calorcol' ? '<span class="sw-verde"></span>Sin reportes ' : ''}${CFG.dots ? `<span class="sw" style="background:${oscuro() ? '#fff' : '#142033'};margin-left:${CFG.modo === 'calorcol' ? 8 : 0}px"></span>Reporte <span class="sw" style="background:#ff3b3b;margin-left:8px"></span>Fallecimiento` : ''}</div>`;
    HD.leyenda();
  }

  function zoomA(pts) {
    if (!pts.length) return;
    if (pts.length === 1) map.setView(pts[0], 16); else map.fitBounds(pts, { padding: [60, 60], maxZoom: 16 });
  }

  // ------------------------------------------------------------ panel de ajustes (desplegable)
  function ajustesUI() {
    const el = $('#ajustes');
    const v = (id, val) => { const n = el.querySelector('#' + id); if (n) n.textContent = val; };
    el.querySelector('#ajPal').value = CFG.palette;
    el.querySelector('#ajBw').value = CFG.bw; v('ajBwV', CFG.bw + ' m');
    el.querySelector('#ajCl').value = CFG.classes; v('ajClV', CFG.classes);
    el.querySelector('#ajFl').value = CFG.floor; v('ajFlV', CFG.floor + '%');
    el.querySelector('#ajEd').checked = CFG.edges;
    el.querySelector('#ajDt').checked = CFG.dots;
    el.querySelector('#ajHv').checked = CFG.hover;
    el.querySelector('#ajCo').checked = CFG.colonias;
    el.querySelectorAll('#ajModo button').forEach(b => b.classList.toggle('on', b.dataset.v === CFG.modo));
    $('#btnPuntos').setAttribute('aria-pressed', CFG.dots);
  }
  function eventosAjustes() {
    const el = $('#ajustes');
    let deb = 0; const redraw = () => { clearTimeout(deb); deb = setTimeout(() => { HD.request(); }, 60); };
    const cambio = (fn, rehacer = 'calor') => e => {
      fn(e); guardarCFG(); ajustesUI();
      if (rehacer === 'calor') redraw();
      if (rehacer === 'todo') { pintarMapa(filtrar()); HD.request(); }
      if (rehacer === 'colonias') { estiloColonias(); pintarLeyenda(); if (!CFG.colonias) limpiarHoverZona(); }
    };
    $('#ajToggle').addEventListener('click', () => {
      const ab = !el.classList.contains('abierto'); el.classList.toggle('abierto', ab);
      $('#ajToggle').setAttribute('aria-expanded', ab);
    });
    el.querySelector('#ajPal').addEventListener('change', cambio(e => { CFG.palette = e.target.value; }, 'todo'));
    el.querySelector('#ajBw').addEventListener('input', cambio(e => { CFG.bw = +e.target.value; }));
    el.querySelector('#ajCl').addEventListener('input', cambio(e => { CFG.classes = +e.target.value; }));
    el.querySelector('#ajFl').addEventListener('input', cambio(e => { CFG.floor = +e.target.value; }));
    el.querySelector('#ajEd').addEventListener('change', cambio(e => { CFG.edges = e.target.checked; }));
    el.querySelector('#ajDt').addEventListener('change', cambio(e => { CFG.dots = e.target.checked; pintarLeyenda(); }));
    el.querySelector('#ajHv').addEventListener('change', cambio(e => { CFG.hover = e.target.checked; HD.clearHL(); }, 'nada'));
    el.querySelector('#ajCo').addEventListener('change', cambio(e => { CFG.colonias = e.target.checked; }, 'colonias'));
    el.querySelector('#ajModo').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      CFG.modo = b.dataset.v; guardarCFG(); ajustesUI(); pintarMapa(filtrar()); HD.request();
    });
    el.querySelector('#ajReset').addEventListener('click', () => { Object.assign(CFG, CFG_DEF); guardarCFG(); ajustesUI(); pintarMapa(filtrar()); HD.request(); });
    ajustesUI();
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
    card.innerHTML = `<button class="ck" id="critToggle" aria-expanded="${S.critAbierto}" title="Mostrar u ocultar">
        <span class="dotc"></span><span class="ckt">Punto más crítico${S.critAbierto ? ' · ' + esc(lugarTxt()) : ''}</span><span class="chev" aria-hidden="true"></span></button>
      <div class="cbody">
        <div class="ct">${esc(p.colonia)}${p.calle && p.calle !== lugarTxt() ? `<small>${esc(p.calle)}</small>` : ''}</div>
        <div class="cd">${p.n} reporte${p.n > 1 ? 's' : ''}${p.muertes ? ` · <b>${p.muertes} fallecimiento${p.muertes > 1 ? 's' : ''}</b>` : ''} · ${esc(p.tipo)}</div>
        <div class="cb"><button id="btnIrCritico">Centrar</button><button id="btnVerMun">Ver ${S.municipio === 'Todo BC' ? 'todo BC' : 'municipio'}</button></div>
      </div>`;
    card.classList.toggle('cerrado', !S.critAbierto);
    card.hidden = false;
    S._critico = p;
    const z = S.municipio === 'Todo BC' ? 12 : 13;
    if (animar) map.flyTo([p.lat, p.lng], z, { duration: 2.2, easeLinearity: 0.2 });
    else map.setView([p.lat, p.lng], z);
    S.enfocado = true;
  }

  function quizasEnfocar() {
    if (S.introLista && S.data && !S.enfocado) setTimeout(() => enfocarCritico(true), 250);
  }

  function popup(i) {
    const links = [];
    if (safeUrl(i.noticia)) links.push(`<a href="${esc(i.noticia)}" target="_blank" rel="noopener">Nota periodística</a>`);
    i.linksEvidencia.forEach((u, k) => { if (safeUrl(u)) links.push(`<a href="${esc(u)}" target="_blank" rel="noopener">Evidencia ${k + 1}</a>`); });
    return `<div class="pop">
      <h5>${esc(i.colonia)}${i.calle ? ' · ' + esc(i.calle) : ''}</h5>
      <div class="meta">${esc(i.municipio)} · ${fechaItem(i)} · ${i.fuente === 'dependencia' ? esc(i.dependencia) : 'Reporte ciudadano'}</div>
      <div>${i.tipos.map(t => `<span class="tag${['Ahogamiento fatal', 'Fallecimiento asociado al fenómeno'].includes(t) ? ' fatal' : ''}">${esc(t)}</span>`).join('')}</div>
      ${i.descripcion ? `<div style="margin:4px 0">${esc(i.descripcion)}</div>` : ''}
      ${i.muertes ? `<div><b style="color:#9b1c1c">${i.muertes} fallecimiento(s)</b></div>` : ''}
      ${i.rescatados ? `<div>Personas rescatadas: <b>${fmt(i.rescatados)}</b></div>` : ''}
      ${i.personas ? `<div>Personas afectadas: <b>${fmt(i.personas)}</b></div>` : ''}
      ${i.unidades && i.unidades !== '0' ? `<div>Unidades: ${esc(i.unidades)}</div>` : ''}
      ${i.resultados && i.resultados !== '0' ? `<div style="color:#4f5663;font-size:12px;margin-top:4px">${esc(i.resultados)}</div>` : ''}
      ${links.length ? `<div style="margin-top:6px">${links.join(' · ')}</div>` : ''}
    </div>`;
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
  function periodoTxt() {
    if (esActual()) return { todo: 'en los reportes actuales', '24h': 'en las últimas 24 horas', '7d': 'en los últimos 7 días', '30d': 'en los últimos 30 días' }[S.periodo] || '';
    return { todo: 'en todo el histórico', anio: 'en lo que va del año', '12m': 'en los últimos 12 meses', '5a': 'en los últimos 5 años' }[S.periodo] || '';
  }
  // Aviso al inicio de cada panel: qué datos se están viendo
  function avisoModo() {
    if (!esActual()) return `<div class="modo-aviso"><b>Datos históricos.</b> Reportes de años anteriores. Cambia el interruptor a <b>Actual</b> para ver lo que se está reportando ahora.</div>`;
    const p = S.data.pluvio || {}, err = (S.data.fuentes || []).find(f => !f.ok);
    if (err) return `<div class="modo-aviso"><b>No se pudo leer la hoja de reportes actuales:</b> ${esc(err.error)}</div>`;
    return `<div class="modo-aviso vivo"><b>Datos actuales, en vivo.</b> ${fmt(S.data.incidentes.length)} reporte${S.data.incidentes.length === 1 ? '' : 's'} y ${fmt((p.estaciones || []).length)} pluviómetro${(p.estaciones || []).length === 1 ? '' : 's'}. Se actualiza solo conforme se llenan las hojas.</div>`;
  }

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
    return `${avisoModo()}
      <div class="alert ${nv.id}">
        <div class="ico">${nv.ico}</div>
        <div><div class="lvl">${esc(nv.nombre)}</div><div class="det">${nv.det}</div></div>
      </div>
      <p class="lectura">${lectura}</p>
      <div class="kpis">
        <div class="kpi"><div class="lab">Incidentes</div><div class="val">${fmt(lista.length)}</div><div class="sub">${pct(conEv, lista.length)}% con evidencia o nota</div></div>
        <div class="kpi ${muertes ? 'crit' : ''}"><div class="lab">Vidas perdidas</div><div class="val">${fmt(muertes)}</div><div class="sub">${esActual() ? `${fmt(sumBy(lista, i => i.rescatados))} personas rescatadas · ` : ''}${fmt(lista.filter(i => i.grupos.includes('personas')).length)} eventos con personas en riesgo</div></div>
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
    if (esActual()) {
      const hoy = new Date(), m = new Map();
      for (let k = 13; k >= 0; k--) m.set(isoLocal(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - k)), 0);
      lista.forEach(i => { const t = tiempoItem(i); if (!t) return; const k = isoLocal(new Date(t)); if (m.has(k)) m.set(k, m.get(k) + 1); });
      serie = [...m.entries()].map(([k, v]) => [new Date(k + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }), v]);
    } else if (porMes) {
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

    return `${avisoModo()}
      ${esActual() ? seccionPluviometros() : ''}
      ${zonas.length ? `<div class="sec">
        <h3>${esActual() ? 'Pronóstico por zona' : 'Lluvia por zona'} <small>mm · Open-Meteo</small></h3>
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
        <h3>Incidentes por ${esActual() ? 'día <small>últimas 2 semanas</small>' : porMes ? 'mes' : 'año del evento'}</h3>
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

  // Tabla de pluviómetros (modo actual)
  function seccionPluviometros() {
    const p = S.data.pluvio || {};
    const ests = pluviometros(true).slice().sort((a, b) => (b.h24 ?? -1) - (a.h24 ?? -1) || (b.d7 ?? -1) - (a.d7 ?? -1));
    const sinCoord = ((p.estaciones || []).length - pluviometros().length);
    const U = S.data.umbrales;
    const cls = v => (v == null ? '' : v >= U.emergencia ? ' style="color:#b42323"' : v >= U.alerta ? ' style="color:#c25e00"' : '');
    return `<div class="sec">
        <h3>Pluviómetros <small>lluvia medida · mm</small></h3>
        ${p.error ? `<div class="empty">No se pudo leer la hoja de lluvia: ${esc(p.error)}</div>` :
          !ests.length ? `<div class="empty">Aún no hay pluviómetros con lecturas${S.municipio !== 'Todo BC' ? ' en ' + esc(S.municipio) : ''}.</div>` :
          `<table class="t"><thead><tr><th>Pluviómetro</th><th class="num">Últ. 24 h</th><th class="num">7 días</th><th class="num">Temporada</th><th>Última lectura</th><th></th></tr></thead>
          <tbody>${ests.map(e => `<tr><td><b>${esc(e.id)}</b>${e.colonia ? `<br><small style="color:#8a909c">${esc(e.colonia)}</small>` : ''}</td>
            <td class="num"><b${cls(e.h24)}>${e.h24 == null ? '–' : fmt(e.h24)}</b></td><td class="num">${e.d7 == null ? '–' : fmt(e.d7)}</td><td class="num">${e.total == null ? '–' : fmt(e.total)}</td>
            <td>${e.ultima ? fechaHora(e.ultima.ts) : ''}</td>
            <td><button class="go-sm" data-ll="${e.lat},${e.lng}">Ver</button></td></tr>`).join('')}</tbody></table>`}
        ${sinCoord > 0 ? `<p class="note">${sinCoord} pluviómetro(s) sin coordenadas no aparecen en el mapa: agrégalas en la pestaña "Pluviómetros".</p>` : ''}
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
    if (zonas) t += `${esActual() ? 'Zonas con afectaciones reportadas en este evento' : 'Zonas con antecedentes de afectaciones por lluvia'}: ${zonas}.\n\n`;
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
    return `${avisoModo()}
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

  // ------------------------------------------------------------ PERFIL DE CADA REPORTE
  // Cada libro/reporte entra con su propia capa de mapa, sus capas permitidas y sus pines numerados.
  const PERFIL = {
    ejecutivo: {
      nombre: 'Ejecutivo', capa: 'incidentes', capas: ['incidentes', 'vidas', 'lluvia'], color: '#3d6fe0', pines: 'colonias',
      nota: '<b>En el mapa:</b> calor de incidentes por colonia · pines azules = las 6 colonias donde actuar primero.',
    },
    operativo: {
      nombre: 'Operativo', capa: 'lluvia', ventana: 'pasado24', capas: ['incidentes', 'vidas', 'lluvia'], color: '#ea7a17', pines: 'recurrentes',
      nota: '<b>En el mapa:</b> lluvia de las últimas 24 h por colonia · pines naranja = puntos críticos recurrentes (prepositar unidades).',
    },
    comunicacion: {
      nombre: 'Comunicación', capa: 'incidentes', capas: ['incidentes', 'lluvia'], color: '#11a08f', pines: 'evitar',
      nota: '<b>En el mapa:</b> calor de incidentes · pines verdes = zonas a evitar durante la lluvia (mismo número que la lista).',
    },
  };
  function ponerCapa(v, ventana) {
    S.capa = v;
    $('#capa').querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.v === v));
    if (ventana && esActual() && ventana === 'pasado24') ventana = 'a24';
    if (ventana) { S.ventana = ventana; $('#ventana').querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.v === ventana)); }
    $('#ventana').hidden = v !== 'lluvia'; $('#btnPuntos').hidden = v === 'lluvia';
    HD.clearHL(); LL.clearHL(); limpiarHoverZona();
    if (COLS.selIdx >= 0) seleccionarZona(COLS.selIdx);
  }
  function aplicarPerfil(m) {
    const p = PERFIL[m];
    $('#capa').querySelectorAll('button').forEach(x => { x.hidden = !p.capas.includes(x.dataset.v); });
    ponerCapa(p.capa, p.ventana);
    $('#repNota').innerHTML = p.nota;
    $('#actualTxt').textContent = p.nombre;
    const ico = document.querySelector('.libro[data-m="' + m + '"] .ico'); if (ico) $('#actualIco').src = ico.src;
  }
  let pinLayer = null;
  function pintarPines(lista) {
    if (!map) return;
    if (!pinLayer) pinLayer = L.layerGroup().addTo(map);
    pinLayer.clearLayers();
    if (!S.panelAbierto || !lista) return;
    const p = PERFIL[S.modulo];
    let items = [];
    if (p.pines === 'recurrentes') items = puntosRecurrentes(lista).slice(0, 7).map(r => ({ ll: [r.lat, r.lng], t: esc(r.colonia) + (r.calle ? ' · ' + esc(r.calle) : ''), s: r.n + ' reportes · ' + esc(r.tipo) }));
    else {
      const n = p.pines === 'evitar' ? 5 : 6;
      items = colonias(lista).slice(0, n).map(c => c.pts.length ? { ll: [c.pts.reduce((x, q) => x + q[0], 0) / c.pts.length, c.pts.reduce((x, q) => x + q[1], 0) / c.pts.length], t: esc(c.colonia), s: c.n + ' reportes' } : null).filter(Boolean);
    }
    items.forEach((it, k) => {
      const icon = L.divIcon({ className: '', html: '<div class="pin-n" style="background:' + p.color + '">' + (k + 1) + '</div>', iconSize: [28, 28], iconAnchor: [14, 14] });
      L.marker(it.ll, { icon, pane: 'pines', keyboard: false }).bindTooltip('<b>' + (k + 1) + '. ' + it.t + '</b><br>' + it.s, { direction: 'top', offset: [0, -12] }).addTo(pinLayer);
    });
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
    pintarPines(lista);
    const scroll = $('#panel').scrollTop;
    const html = { ejecutivo: modEjecutivo, operativo: modOperativo, comunicacion: modComunicacion }[S.modulo](lista);
    $('#panel').innerHTML = html;
    if (opts.mantenerScroll) $('#panel').scrollTop = scroll;
    activarColumnas($('#panel'));
    S._cols = colonias(lista);
  }

  // Indicador superior: naranja "Histórico" o verde "En vivo"
  function pintarLive() {
    const d = S.data; const el = $('#live');
    const errores = (d.fuentes || []).filter(f => !f.ok);
    const actual = esActual();
    el.classList.toggle('err', !!errores.length);
    el.classList.toggle('ok', !errores.length && actual);
    el.classList.toggle('hist', !errores.length && !actual);
    el.title = actual ? 'Datos actuales: se actualizan solos conforme los alumnos llenan las hojas' : 'Datos históricos de años anteriores';
    $('#liveTxt').textContent = errores.length
      ? `${actual ? 'Actual' : 'Histórico'} · error en ${errores.length} hoja(s): ${errores[0].error}`
      : actual ? `En vivo · ${fmt(d.incidentes.length)} reportes · ${hace(d.actualizado)}`
        : `Histórico · ${fmt(d.incidentes.length)} reportes`;
  }

  // ------------------------------------------------------------ modo de datos (histórico / actual)
  function aplicarModo() {
    const d = S.raw; if (!d) return;
    const m = S.modo === 'actual'
      ? (d.actual || { incidentes: [], fuentes: [{ id: 'actual', ok: false, error: 'el servidor no tiene configurada la hoja actual' }], actualizado: null })
      : { incidentes: d.incidentes || [], fuentes: d.fuentes || [], actualizado: d.actualizado };
    S.data = { ...d, incidentes: m.incidentes || [], fuentes: m.fuentes || [], actualizado: m.actualizado };
  }
  function modoUI() {
    const actual = esActual(), sw = $('#modoSw');
    sw.classList.toggle('actual', actual); sw.setAttribute('aria-checked', actual);
    $('#modoTxt').textContent = actual ? 'Actual' : 'Histórico';
    document.body.dataset.modoDatos = S.modo;
    $('#fPeriodo').innerHTML = PERIODOS[S.modo].map(([v, t]) => `<option value="${v}"${v === S.periodo ? ' selected' : ''}>${t}</option>`).join('');
    $('#ventana').innerHTML = VENTANAS_MODO[S.modo].map(([v, t]) => `<button data-v="${v}" class="${v === S.ventana ? 'on' : ''}">${t}</button>`).join('');
  }
  function ponerModo(m) {
    if (m === S.modo) return;
    S.periodoPorModo[S.modo] = S.periodo; S.ventanaPorModo[S.modo] = S.ventana;
    S.modo = m; try { localStorage.setItem('modoDatos', m); } catch (e) {}
    S.periodo = S.periodoPorModo[m]; S.ventana = S.ventanaPorModo[m];
    S.tipo = null; S.grupo = null; S.prevPluv = null;
    modoUI();
    if (!S.raw) return;
    aplicarModo(); firma = firmaDatos();
    llenarMunicipios(); render(); pintarLive();
    if (S.introLista) {
      enfocarCritico(true);
      if ($('#critico').hidden) { const v = VISTAS[S.municipio] || VISTAS['Todo BC']; map.flyTo(v.c, v.z, { duration: 1.2 }); }
    }
    toast(esActual() ? 'Datos actuales · en vivo' : 'Datos históricos');
  }

  // ------------------------------------------------------------ eventos
  let abrirPanelFn = null, menuLibros = () => {};
  function eventos() {
    S.periodo = S.periodoPorModo[S.modo]; S.ventana = S.ventanaPorModo[S.modo];
    modoUI();
    // El botón "Incidentes" es un interruptor on/off: si ya está seleccionado (o se toca el switch),
    // cambia entre Histórico y Actual. Se registra en captura para adelantarse al cambio de capa normal.
    $('#capa').addEventListener('click', e => {
      const b = e.target.closest('button[data-v="incidentes"]'); if (!b) return;
      if (!e.target.closest('#modoSw') && S.capa !== 'incidentes') return;   // primer clic: solo selecciona la capa
      e.stopImmediatePropagation();   // el switch cambia los datos sin cambiar la capa que se está viendo
      ponerModo(esActual() ? 'historico' : 'actual');
    }, true);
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
    seg('#capa', 'capa', () => { $('#ventana').hidden = S.capa !== 'lluvia'; $('#btnPuntos').hidden = S.capa === 'lluvia'; HD.clearHL(); LL.clearHL(); limpiarHoverZona(); if (COLS.selIdx >= 0) seleccionarZona(COLS.selIdx); });
    seg('#ventana', 'ventana', () => { limpiarHoverZona(); if (COLS.selIdx >= 0) seleccionarZona(COLS.selIdx); });
    $('#bases').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      S.base = b.dataset.v; $('#bases').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      ponerBase(); pintarMapa(filtrar()); HD.request();
    });
    $('#critico').addEventListener('click', e => {
      if (e.target.closest('#critToggle')) {
        S.critAbierto = !S.critAbierto; try { localStorage.setItem('critAbierto', S.critAbierto ? '1' : '0'); } catch (err) {}
        $('#critico').classList.toggle('cerrado', !S.critAbierto);
        e.target.closest('#critToggle').setAttribute('aria-expanded', S.critAbierto);
        $('#critico .ckt').textContent = 'Punto más crítico' + (S.critAbierto ? ' · ' + lugarTxt() : '');
        return;
      }
      if (e.target.id === 'btnIrCritico' && S._critico) map.flyTo([S._critico.lat, S._critico.lng], S.municipio === 'Todo BC' ? 12 : 13, { duration: 1.2 });
      if (e.target.id === 'btnVerMun') { const v = VISTAS[S.municipio] || VISTAS['Todo BC']; map.flyTo(v.c, v.z, { duration: 1.2 }); }
    });
    $('#btnPuntos').addEventListener('click', () => {
      CFG.dots = !CFG.dots; guardarCFG(); ajustesUI(); pintarPuntos(); pintarLeyenda();
    });
    $('#ficha').addEventListener('click', e => {
      if (e.target.id === 'fichaCerrar') seleccionarZona(-1);
      if (e.target.id === 'fichaZoom' && COLS.selIdx >= 0) { const b = COLS.zonas[COLS.selIdx].bb; map.flyToBounds([[b[0], b[1]], [b[2], b[3]]], { padding: [80, 80], maxZoom: 16, duration: 1 }); }
    });
    eventosAjustes();
    const abrirPanel = (m) => {
      S.modulo = m; S.panelAbierto = true;
      document.body.dataset.modulo = m;
      aplicarPerfil(m);
      $('#btnActual').classList.add('on');
      $('#drawer').classList.add('abierto'); $('#drawer').setAttribute('aria-hidden', 'false');
      $('#drawerTitulo').textContent = { ejecutivo: 'Reporte ejecutivo', operativo: 'Reporte operativo', comunicacion: 'Comunicación social' }[m];
      $('#drawerSub').textContent = { ejecutivo: 'Situación general para quien decide', operativo: 'Bomberos · Cruz Roja · Protección Civil', comunicacion: 'Mensajes para la población' }[m];
      render(); $('#panel').scrollTop = 0;
    };
    const cerrarPanel = () => {
      S.panelAbierto = false; pintarPines(null); $('#drawer').classList.remove('abierto'); $('#drawer').setAttribute('aria-hidden', 'true');
      $('#btnActual').classList.remove('on');
    };
    abrirPanelFn = abrirPanel;
    $('#btnActual').addEventListener('click', () => (S.panelAbierto ? cerrarPanel() : abrirPanel(S.modulo)));
    $('#btnMenu').addEventListener('click', () => menuLibros());
    $('#drawerCerrar').addEventListener('click', cerrarPanel);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.panelAbierto && $('#intro').hidden) cerrarPanel(); });
    $('#chips').addEventListener('click', e => { const b = e.target.closest('[data-quitar]'); if (b) { S[b.dataset.quitar] = null; render({ mantenerScroll: true }); } });
    $('#panel').addEventListener('click', e => {
      const t = e.target.closest('[data-col],[data-ll],[data-grupo],[data-tipo],[data-copy],#copyBol');
      if (!t) return;
      if (t.id === 'copyBol') return copiar($('#bol').value);
      if (t.dataset.copy) return copiar(t.dataset.copy);
      if (t.dataset.ll) { const [la, lo] = t.dataset.ll.split(',').map(Number); map.setView([la, lo], 16); return; }
      if (t.dataset.col != null) { const c = S._cols[Number(t.dataset.col)]; if (c) zoomA(c.pts); return; }
      if (t.dataset.grupo) { S.grupo = S.grupo === t.dataset.grupo ? null : t.dataset.grupo; render({ mantenerScroll: true }); return; }
      if (t.dataset.tipo) { S.tipo = S.tipo === t.dataset.tipo ? null : t.dataset.tipo; render({ mantenerScroll: true }); }
    });
  }

  function llenarMunicipios() {
    const conDatos = new Set(S.data.incidentes.map(i => i.municipio));
    const ops = ['Todo BC', ...S.data.catalogo.municipios.filter(m => conDatos.has(m) || m === 'Tijuana' || m === S.municipio)];
    $('#fMunicipio').innerHTML = ops.map(m => `<option ${m === S.municipio ? 'selected' : ''}>${esc(m)}</option>`).join('');
  }

  // ------------------------------------------------------------ carga en vivo
  let firma = '';
  // Huella de lo que se ve: si cambia, se vuelve a dibujar
  // Huella de TODO el contenido (no solo cuántas filas hay): así una corrección en cualquier fila
  // de la hoja (mm, fecha, ID, ubicación, tipo…) también se refleja en el mapa y los reportes.
  function hashTexto(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36) + ':' + s.length;
  }
  function firmaDatos() {
    const d = S.data, p = d.pluvio || {};
    return [S.modo, d.incidentes.length, hashTexto(JSON.stringify(d.incidentes)), d.lluvia.actualizado || '',
      esActual() ? hashTexto(JSON.stringify([p.estaciones || [], p.lecturas || [], p.error || ''])) : ''].join('|');
  }
  async function cargar() {
    try {
      const r = await fetch('/api/datos', { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      S.raw = d; aplicarModo();
      const nueva = firmaDatos();
      if (S.primeraCarga) { llenarMunicipios(); S.primeraCarga = false; render(); quizasEnfocar(); }
      else if (nueva !== firma) {
        const [modoAntes, nAntes] = firma.split('|');
        llenarMunicipios(); render({ mantenerScroll: true }); if (S.enfocado) enfocarCritico(false);
        const n = S.data.incidentes.length;
        if (modoAntes === S.modo && n > Number(nAntes || 0)) toast(`${n - Number(nAntes || 0)} reporte(s) nuevo(s)`);
        else if (modoAntes === S.modo) toast('Datos actualizados desde las hojas');
      }
      firma = nueva;
      pintarLive();
      clearTimeout(cargar.t); cargar.t = setTimeout(cargar, Math.max(15, Math.min(30, d.refrescoSegundos || 30)) * 1000);
    } catch (e) {
      $('#live').classList.add('err'); $('#live').classList.remove('ok');
      $('#liveTxt').textContent = 'Sin conexión con el servidor · reintentando';
      if (!S.data) $('#panel').innerHTML = '<div class="loading">No se pudieron cargar los datos. Reintentando…</div>';
      clearTimeout(cargar.t); cargar.t = setTimeout(cargar, 15000);
    }
  }
  setInterval(() => { if (S.data) pintarLive(); }, 30000);

  // ------------------------------------------------------------ animación de entrada + menú de libros
  // Cae la gota → el agua se desplaza → emergen 3 libros (Ejecutivo, Operativo, Comunicación).
  // Al elegir uno: se ilumina, se abre, pasan las hojas y se entra al sistema con ese reporte.
  function intro() {
    const el = $('#intro'), libros = $('#libros');
    const reducido = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let ocupado = false, timers = [];
    const en = (ms, fn) => timers.push(setTimeout(fn, reducido ? Math.min(ms, 500) : ms));
    const activar = ms => en(ms, () => libros.classList.add('activo'));

    function elegir(m, b) {
      if (ocupado) return; ocupado = true;
      timers.forEach(clearTimeout); timers = [];
      const r = b.getBoundingClientRect();
      b.style.setProperty('--mx', Math.round(innerWidth / 2 - (r.left + r.width / 2)) + 'px');
      b.style.setProperty('--my', Math.round(innerHeight / 2 - (r.top + r.height / 2)) + 'px');
      b.style.setProperty('--zs', Math.max(8, Math.round(Math.max(innerWidth / r.width, innerHeight / r.height) * 4.2)));
      el.classList.add('eligiendo'); libros.classList.add('eligiendo'); libros.classList.remove('activo');
      b.classList.add('elegido');
      en(800, () => b.classList.add('abre'));
      en(1550, () => b.classList.add('pasa'));
      en(2500, () => b.classList.add('zoom'));
      en(3150, () => {                                  // se entra al sistema por debajo mientras la animación se desvanece
        S.introLista = true;
        abrirPanelFn(m);
        el.classList.add('fuera');
        if (map) map.invalidateSize();
        quizasEnfocar();
      });
      en(3950, () => {
        el.hidden = true; ocupado = false;
        el.classList.remove('eligiendo', 'rapido', 'reabrir', 'cierra'); libros.classList.remove('eligiendo', 'regresa');
        libros.querySelectorAll('.libro').forEach(x => { x.className = 'libro'; x.style.removeProperty('--mx'); x.style.removeProperty('--my'); });
      });
    }
    libros.addEventListener('click', e => { const b = e.target.closest('.libro'); if (b && libros.classList.contains('activo')) elegir(b.dataset.m, b); });
    document.addEventListener('keydown', e => {
      if (el.hidden || ocupado) return;
      const m = { '1': 'ejecutivo', '2': 'operativo', '3': 'comunicacion' }[e.key];
      if (m) { libros.classList.add('activo'); elegir(m, libros.querySelector('.libro[data-m="' + m + '"]')); }
    });
    $('#introSkip').addEventListener('click', () => { el.classList.add('rapido'); libros.classList.add('activo'); });

    // volver al menú desde el sistema: se muestra el libro abierto del reporte actual, se regresan las hojas,
    // se cierra la tapa y el libro vuelve a su lugar entre los demás.
    menuLibros = () => {
      if (!el.hidden || ocupado) return;
      ocupado = true;
      timers.forEach(clearTimeout); timers = [];
      const b = libros.querySelector('.libro[data-m="' + (S.modulo || 'ejecutivo') + '"]') || libros.querySelector('.libro');
      el.classList.add('sinT', 'cierra', 'reabrir', 'fuera'); el.classList.remove('rapido');
      el.hidden = false; libros.classList.remove('activo'); void el.offsetWidth;
      // posición real del libro para calcular el zoom de regreso
      const r = b.getBoundingClientRect();
      b.style.setProperty('--mx', Math.round(innerWidth / 2 - (r.left + r.width / 2)) + 'px');
      b.style.setProperty('--my', Math.round(innerHeight / 2 - (r.top + r.height / 2)) + 'px');
      b.style.setProperty('--zs', Math.max(8, Math.round(Math.max(innerWidth / r.width, innerHeight / r.height) * 4.2)));
      el.classList.add('eligiendo'); libros.classList.add('eligiendo', 'regresa');
      b.classList.add('elegido', 'abre', 'pasa', 'zoom');
      void el.offsetWidth;
      el.classList.remove('sinT', 'fuera');                  // aparece el fondo del menú
      en(250,  () => b.classList.remove('zoom'));             // sale de la página y se aleja
      en(1000, () => b.classList.remove('pasa'));             // las hojas regresan
      en(2400, () => { b.classList.add('cerrando'); b.classList.remove('abre'); });   // se cierra la tapa
      en(3500, () => {                                        // vuelve a su sitio y reaparecen los otros libros
        b.classList.remove('cerrando', 'elegido');
        libros.classList.remove('eligiendo'); el.classList.remove('eligiendo');
      });
      en(4500, () => {
        libros.classList.remove('regresa');
        b.className = 'libro'; b.style.removeProperty('--mx'); b.style.removeProperty('--my'); b.style.removeProperty('--zs');
        ocupado = false; libros.classList.add('activo');
      });
    };
    activar(4200);
  }

  window.__monitor = { S, render, cargar, cargarHistorico };
  initMapa();
  eventos();
  intro();
  cargar();
})();
