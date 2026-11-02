// =====================================================================
//  MONITOR DE RIESGO POR LLUVIAS – BAJA CALIFORNIA
//  Servidor para Railway: lee en vivo las hojas de Google Sheets
//  (Dependencias y Ciudadanía), las normaliza y agrega el pronóstico
//  de lluvia (Open-Meteo). Sirve el dashboard en /public.
// =====================================================================
// Sin dependencias externas: solo Node.js 18+ (http, fs, fetch).
process.env.TZ = process.env.TZ || 'America/Tijuana'; // las horas de las hojas son hora local
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const zlib = require('zlib');
const C = require('./lib/catalogo');

// Lector CSV (RFC 4180: comillas, comas y saltos de línea dentro de celdas)
function parse(txt) {
  txt = txt.replace(/^\uFEFF/, '');
  const filas = []; let fila = []; let campo = ''; let q = false;
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (q) {
      if (c === '"') { if (txt[i + 1] === '"') { campo += '"'; i++; } else q = false; }
      else campo += c;
    } else if (c === '"') q = true;
    else if (c === ',') { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && txt[i + 1] === '\n') i++;
      fila.push(campo); filas.push(fila); fila = []; campo = '';
    } else campo += c;
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
  return filas;
}

const PORT = process.env.PORT || 3000;
const SHEET_IDS = (process.env.SHEET_IDS ||
  '1pU_-90-PYc0_ipeCWkTyfut928-YdlDbQHbcbgmBXnM,1KcbVQUW22vqMej6ZIvVg-cvlW9UWoXAKHeIxYPl8TkQ')
  .split(',').map(s => s.trim()).filter(Boolean);
const SHEET_NAME = process.env.SHEET_NAME || 'Reporte de Incidencias';
const SHEET_GID = process.env.SHEET_GID || '0';
const REFRESH_SECONDS = Number(process.env.REFRESH_SECONDS || 120);
const LLUVIA_REFRESH_MIN = Number(process.env.LLUVIA_REFRESH_MIN || 30);
const DATE_ORDER = (process.env.DATE_ORDER || 'DMY').toUpperCase();
const LOCAL_CSV_DIR = process.env.LOCAL_CSV_DIR || ''; // solo para pruebas locales
const UMBRALES = {
  vigilancia: Number(process.env.UMBRAL_VIGILANCIA_MM || 10),
  alerta: Number(process.env.UMBRAL_ALERTA_MM || 25),
  emergencia: Number(process.env.UMBRAL_EMERGENCIA_MM || 50),
};

// ---------------------------------------------------------------- utilidades
const MESES = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12,
  jan: 1, apr: 4, aug: 8, dec: 12 };

function parseFecha(v, esMesAnio = false) {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  let m;
  // Date(2024,2,1) (gviz)
  if ((m = s.match(/^Date\((\d+),(\d+),(\d+)(?:,(\d+),(\d+),(\d+))?/))) {
    return m[4] ? new Date(+m[1], +m[2], +m[3], +m[4], +m[5]) : new Date(Date.UTC(+m[1], +m[2], +m[3], 12));
  }
  // ISO 2024-03-01[ T]12:00
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/))) {
    return m[4] ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
  }
  // dd/mm/yyyy o mm/dd/yyyy [hh:mm]
  if ((m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})(?:\s+(\d{1,2}):(\d{2}))?/))) {
    let a = +m[1], b = +m[2], y = +m[3];
    if (y < 100) y += 2000;
    let d, mo;
    if (a > 12) { d = a; mo = b; }
    else if (b > 12) { mo = a; d = b; }
    else if (esMesAnio && a === 1 && b !== 1) { d = 1; mo = b; }
    else if (esMesAnio && b === 1 && a !== 1) { d = 1; mo = a; }
    else if (DATE_ORDER === 'MDY') { mo = a; d = b; } else { d = a; mo = b; }
    return m[4] ? new Date(y, mo - 1, d, +m[4], +m[5]) : new Date(Date.UTC(y, mo - 1, d, 12));
  }
  // mm/yyyy
  if ((m = s.match(/^(\d{1,2})[\/\-](\d{4})$/))) return new Date(Date.UTC(+m[2], +m[1] - 1, 1, 12));
  // "marzo 2024", "mar-2024", "marzo de 2024"
  if ((m = C.normalizar(s).match(/^([a-z]{3})[a-z]*\.?(?:\s+de)?[\s\-\/]+(\d{4})/))) {
    if (MESES[m[1]]) return new Date(Date.UTC(+m[2], MESES[m[1]] - 1, 1, 12));
  }
  // solo año
  if ((m = s.match(/^(\d{4})$/))) return new Date(Date.UTC(+m[1], 0, 1, 12));
  // número de serie de Excel
  if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Math.round((+s - 25569) * 86400000));
  const t = Date.parse(s);
  return isNaN(t) ? null : new Date(t);
}

function num(v) {
  if (v == null || v === '') return null;
  let s = String(v).trim();
  if (!s.includes('.') && /^-?\d+,\d+$/.test(s)) s = s.replace(',', '.');
  const n = Number(s.replace(/[^\d.\-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function limpiarColonia(s) {
  return String(s || '').replace(/\s*\((ninguno|colonia|\d+)\)\s*/gi, ' ').replace(/\s+/g, ' ').trim();
}

function municipioNormal(s, lat, lng) {
  const k = C.normalizar(s);
  if (k) {
    if (k.includes('rosarito')) return 'Playas de Rosarito';
    if (k.includes('quintin')) return 'San Quintín';
    if (k.includes('felipe')) return 'San Felipe';
    const hit = C.MUNICIPIOS.find(m => C.normalizar(m.nombre) === k);
    if (hit) return hit.nombre;
  }
  if (lat == null || lng == null) return 'Sin municipio';
  let best = null, bd = Infinity;
  for (const m of C.MUNICIPIOS) {
    const d = (m.lat - lat) ** 2 + ((m.lng - lng) * Math.cos(lat * Math.PI / 180)) ** 2;
    if (d < bd) { bd = d; best = m.nombre; }
  }
  return best;
}

function enPoligono(lat, lng, poly) {
  let dentro = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i], [yj, xj] = poly[j];
    if (((yi > lat) !== (yj > lat)) && (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi)) dentro = !dentro;
  }
  return dentro;
}

// ------------------------------------------------------- lectura de hojas
async function descargarHoja(id) {
  const urls = [
    `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${SHEET_GID}`,
    `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(SHEET_NAME)}`,
  ];
  let ultimoError = 'sin respuesta';
  for (const url of urls) {
    try {
      const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
      const txt = await r.text();
      if (!r.ok) { ultimoError = `HTTP ${r.status}`; continue; }
      if (/^\s*<(!doctype|html)/i.test(txt)) { ultimoError = 'La hoja no es pública (compártela como "Cualquier persona con el enlace: Lector")'; continue; }
      const filas = parse(txt);
      const enc = (filas[0] || []).map(C.normalizar);
      if (enc.some(h => h.startsWith('latitud')) && enc.some(h => h.includes('tipo') && h.includes('incidente'))) return filas;
      ultimoError = 'La primera pestaña no es "Reporte de Incidencias"';
    } catch (e) { ultimoError = e.message; }
  }
  throw new Error(ultimoError);
}

function leerLocal() {
  return fs.readdirSync(LOCAL_CSV_DIR).filter(f => f.endsWith('.csv')).map(f => ({
    id: f, filas: parse(fs.readFileSync(path.join(LOCAL_CSV_DIR, f), 'utf8')),
  }));
}

function normalizarHoja(filas, origenId) {
  const enc = filas[0].map(C.normalizar);
  const idx = (...nombres) => {
    const out = [];
    for (const n of nombres) {
      const nn = C.normalizar(n);
      enc.forEach((h, i) => { if (h === nn && !out.includes(i)) out.push(i); });
    }
    if (!out.length) for (const n of nombres) {
      const nn = C.normalizar(n);
      enc.forEach((h, i) => { if (h.startsWith(nn) && !out.includes(i)) out.push(i); });
    }
    return out;
  };
  const col = {
    fechaEnvio: idx('fecha de envio'),
    tipoPersona: idx('tipo de persona'),
    dependencia: idx('dependencia actual'),
    colonia: idx('colonia detectada'),
    coloniaAprox: idx('colonia aproximada'),
    arroyo: idx('¿es sobre un arroyo?', 'es sobre un arroyo'),
    lat: idx('latitud'),
    lng: idx('longitud'),
    fecha: idx('mes/ano del incidente'),
    tipos: idx('tipos de incidente', 'tipo de incidente'),
    descripcion: idx('descripcion'),
    personas: idx('personas afectadas (total)', 'personas afectadas'),
    detalle: idx('detalle de afectaciones'),
    evidencia: idx('¿cuenta con evidencia?', 'cuenta con evidencia'),
    linksEvidencia: idx('links de evidencia (drive)'),
    noticia: idx('link de noticia'),
    municipio: idx('municipio'),
    calle: idx('calle'),
    id: idx('id'),
    recurrenciaDep: idx('recurrencia en el lugar'),
    recurrenciaCiu: idx('cuantas veces ha ocurrido'),
    tiempoHogar: idx('tiempo viviendo en su hogar'),
    sugerencia: idx('que hubiera hecho'),
    unidades: idx('unidades movilizadas'),
    resultados: idx('resultados del incidente'),
    duracion: idx('duracion de la afectacion'),
    estado: idx('estado', 'estado de la informacion'),
  };
  const fuente = (col.tipoPersona.length || col.dependencia.length) ? 'dependencia' : 'ciudadania';
  const get = (row, k) => {
    for (const i of col[k]) { const v = row[i]; if (v != null && String(v).trim() !== '') return String(v).trim(); }
    return '';
  };

  const out = [];
  for (let r = 1; r < filas.length; r++) {
    const row = filas[r];
    if (!row || row.every(v => !String(v || '').trim())) continue;
    const estado = get(row, 'estado');
    if (/rechaz|descart|duplic/i.test(estado)) continue;
    const lat = num(get(row, 'lat')), lng = num(get(row, 'lng'));
    const coordOk = lat != null && lng != null && lat > 27.5 && lat < 33.2 && lng > -118.5 && lng < -112;
    const tiposTxt = get(row, 'tipos');
    const tipos = tiposTxt.split(/;|\n/).map(t => t.trim()).filter(Boolean).map(C.clasificarTipo);
    const uniq = []; const seen = new Set();
    for (const t of tipos) if (!seen.has(t.tecnico)) { seen.add(t.tecnico); uniq.push(t); }
    if (!uniq.length && !coordOk) continue;
    const detalle = get(row, 'detalle');
    const fatal = uniq.some(t => C.TIPOS_FATALES.includes(t.tecnico));
    let muertes = 0;
    if (fatal) {
      const m = [...detalle.matchAll(/(ahogamiento fatal|fallecimiento[^:;]*|muert[^:;]*|falleci[^:;]*)\s*:\s*(\d+)/gi)];
      muertes = m.length ? m.reduce((a, x) => a + Number(x[2]), 0) : 1;
    }
    const principal = uniq.slice().sort((a, b) => b.severidad - a.severidad)[0] || C.clasificarTipo('Sin tipo');
    const fecha = parseFecha(get(row, 'fecha'), true);
    const fechaEnvio = parseFecha(get(row, 'fechaEnvio'));
    const recur = fuente === 'dependencia' ? get(row, 'recurrenciaDep') : get(row, 'recurrenciaCiu');
    const idTxt = get(row, 'id') || crypto.createHash('md5').update(origenId + '|' + row.join('|')).digest('hex').slice(0, 12);
    out.push({
      id: idTxt,
      fuente,
      dependencia: fuente === 'dependencia' ? get(row, 'dependencia') : 'Ciudadanía',
      municipio: municipioNormal(get(row, 'municipio'), coordOk ? lat : null, coordOk ? lng : null),
      colonia: limpiarColonia(get(row, 'colonia')) || 'Sin colonia',
      coloniaAprox: /^s/i.test(get(row, 'coloniaAprox')),
      calle: get(row, 'calle'),
      arroyo: /^s/i.test(get(row, 'arroyo')),
      lat: coordOk ? +lat.toFixed(6) : null,
      lng: coordOk ? +lng.toFixed(6) : null,
      fecha: fecha ? fecha.toISOString().slice(0, 10) : null,
      anio: fecha ? fecha.getUTCFullYear() : null,
      fechaEnvio: fechaEnvio ? fechaEnvio.toISOString() : null,
      tipos: uniq.map(t => t.tecnico),
      grupos: [...new Set(uniq.map(t => t.grupo))],
      categorias: [...new Set(uniq.map(t => t.categoria))],
      grupo: principal.grupo,
      severidad: principal.severidad,
      fatal,
      muertes,
      personas: num(get(row, 'personas')) || 0,
      detalle,
      descripcion: get(row, 'descripcion').slice(0, 400),
      evidencia: /^s/i.test(get(row, 'evidencia')) || !!get(row, 'linksEvidencia') || !!get(row, 'noticia'),
      noticia: (get(row, 'noticia').match(/https?:\/\/\S+/) || [''])[0],
      linksEvidencia: (get(row, 'linksEvidencia').match(/https?:\/\/\S+/g) || []).slice(0, 5),
      recurrencia: recur,
      sugerencia: get(row, 'sugerencia').slice(0, 300),
      unidades: get(row, 'unidades'),
      resultados: get(row, 'resultados').slice(0, 300),
      duracion: get(row, 'duracion'),
      estado: estado || (fuente === 'ciudadania' ? 'Sin revisar' : ''),
      // Nombres, teléfonos y correos NO se envían al navegador (privacidad).
    });
  }
  return { fuente, incidentes: out };
}

// ----------------------------------------------------------- caché datos
const cache = { incidentes: [], fuentes: [], actualizado: null, cargando: null };

async function refrescarDatos() {
  if (cache.cargando) return cache.cargando;
  cache.cargando = (async () => {
    const fuentes = []; let todos = [];
    let hojas = [];
    if (LOCAL_CSV_DIR) hojas = leerLocal().map(h => ({ ...h, ok: true }));
    else hojas = await Promise.all(SHEET_IDS.map(async id => {
      try { return { id, ok: true, filas: await descargarHoja(id) }; }
      catch (e) { return { id, ok: false, error: e.message }; }
    }));
    for (const h of hojas) {
      if (!h.ok) { fuentes.push({ id: h.id.slice(0, 8), ok: false, error: h.error }); continue; }
      const { fuente, incidentes } = normalizarHoja(h.filas, h.id);
      fuentes.push({ id: h.id.slice(0, 8), ok: true, fuente, filas: incidentes.length });
      todos = todos.concat(incidentes);
    }
    // Si una hoja falla, se conservan los últimos datos buenos de esa fuente
    const fallidas = fuentes.filter(f => !f.ok);
    if (fallidas.length && cache.incidentes.length) {
      const fuentesOk = new Set(fuentes.filter(f => f.ok).map(f => f.fuente));
      todos = todos.concat(cache.incidentes.filter(i => !fuentesOk.has(i.fuente)));
    }
    if (todos.length || !cache.incidentes.length) cache.incidentes = todos;
    cache.fuentes = fuentes;
    cache.actualizado = new Date().toISOString();
    console.log(`[datos] ${cache.incidentes.length} incidentes ·`, fuentes.map(f => f.ok ? `${f.fuente}:${f.filas}` : `ERROR ${f.id}: ${f.error}`).join(' | '));
  })().finally(() => { cache.cargando = null; });
  return cache.cargando;
}

// ------------------------------------------------------------ lluvia
const lluvia = { puntos: [], actualizado: null, error: null };

function puntosLluvia() {
  const pts = C.MUNICIPIOS.map(m => ({ nombre: m.nombre, municipio: m.nombre, tipo: 'municipio', lat: m.lat, lng: m.lng }));
  C.ZONAS_LLUVIA.forEach(z => pts.push({ ...z, tipo: 'zona' }));
  for (let la = 28.25; la <= 32.75; la += 0.5) for (let lo = -117.0; lo <= -112.9; lo += 0.5) {
    if (enPoligono(la, lo, C.BC_POLY)) pts.push({ nombre: '', municipio: municipioNormal('', la, lo), tipo: 'malla', lat: la, lng: lo });
  }
  return pts;
}

async function refrescarLluvia() {
  if (process.env.LLUVIA_MOCK_FILE) {
    lluvia.puntos = JSON.parse(fs.readFileSync(process.env.LLUVIA_MOCK_FILE, 'utf8'));
    lluvia.actualizado = new Date().toISOString(); return;
  }
  const pts = puntosLluvia();
  try {
    const url = 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
      latitude: pts.map(p => p.lat.toFixed(3)).join(','),
      longitude: pts.map(p => p.lng.toFixed(3)).join(','),
      hourly: 'precipitation,precipitation_probability',
      past_days: '1', forecast_days: '3', timezone: 'GMT',
    });
    const r = await fetch(url, { signal: AbortSignal.timeout(25000) });
    if (!r.ok) throw new Error('Open-Meteo HTTP ' + r.status);
    let j = await r.json();
    if (!Array.isArray(j)) j = [j];
    const ahora = Date.now();
    lluvia.puntos = pts.map((p, i) => {
      const h = (j[i] && j[i].hourly) || { time: [], precipitation: [] };
      let pasado24 = 0, prox24 = 0, prox72 = 0, prob = 0, maxHora = 0;
      h.time.forEach((t, k) => {
        const ts = Date.parse(t + 'Z'); const mm = h.precipitation[k] || 0;
        const dt = (ts - ahora) / 3600000;
        if (dt > -24 && dt <= 0) pasado24 += mm;
        if (dt > 0 && dt <= 24) { prox24 += mm; prob = Math.max(prob, (h.precipitation_probability || [])[k] || 0); maxHora = Math.max(maxHora, mm); }
        if (dt > 0 && dt <= 72) prox72 += mm;
      });
      const r1 = x => Math.round(x * 10) / 10;
      return { ...p, pasado24: r1(pasado24), prox24: r1(prox24), prox72: r1(prox72), prob, maxHora: r1(maxHora) };
    });
    lluvia.actualizado = new Date().toISOString(); lluvia.error = null;
    console.log(`[lluvia] ${lluvia.puntos.length} puntos actualizados`);
  } catch (e) {
    lluvia.error = e.message; console.warn('[lluvia] error:', e.message);
  }
}

// ------------------------------------------------------------- servidor
const PUBLIC = path.join(__dirname, 'public');
const GZ_CACHE = new Map();
const TIPOS_MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon' };

function enviarJSON(res, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

async function datosAPI() {
  const viejo = !cache.actualizado || (Date.now() - Date.parse(cache.actualizado)) > REFRESH_SECONDS * 1000;
  if (viejo) { const p = refrescarDatos(); if (!cache.actualizado) await p; }
  return {
    actualizado: cache.actualizado,
    fuentes: cache.fuentes,
    incidentes: cache.incidentes,
    lluvia: { actualizado: lluvia.actualizado, error: lluvia.error, puntos: lluvia.puntos },
    catalogo: { grupos: C.GRUPOS, factores: C.FACTORES, categorias: C.CATEGORIAS, municipios: C.MUNICIPIOS.map(m => m.nombre),
      demandas: C.DEMANDAS.map(d => ({ id: d.id, nombre: d.nombre, re: d.re.source })) },
    umbrales: UMBRALES,
    refrescoSegundos: REFRESH_SECONDS,
  };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/datos') return enviarJSON(res, await datosAPI());
    if (url.pathname === '/api/salud') return enviarJSON(res, { ok: true, incidentes: cache.incidentes.length, fuentes: cache.fuentes, lluvia: lluvia.actualizado, errorLluvia: lluvia.error });
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('No encontrado'); }
      const ext = path.extname(file);
      const cab = { 'Content-Type': TIPOS_MIME[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300', 'Vary': 'Accept-Encoding' };
      // Compresión gzip para texto (el mapa de colonias pesa ~900 KB y queda en ~250 KB)
      if (buf.length > 1024 && /gzip/.test(req.headers['accept-encoding'] || '') && ['.html', '.js', '.css', '.json', '.svg'].includes(ext)) {
        const k = file + ':' + buf.length + ':' + crypto.createHash('md5').update(buf).digest('hex');
        let gz = GZ_CACHE.get(k);
        if (!gz) { gz = zlib.gzipSync(buf, { level: 6 }); if (GZ_CACHE.size > 200) GZ_CACHE.clear(); GZ_CACHE.set(k, gz); }
        res.writeHead(200, { ...cab, 'Content-Encoding': 'gzip' });
        return res.end(gz);
      }
      res.writeHead(200, cab);
      res.end(buf);
    });
  } catch (e) {
    console.error(e); res.writeHead(500); res.end('Error interno');
  }
});

server.listen(PORT, () => {
  console.log(`Monitor de lluvias BC en http://localhost:${PORT}`);
  refrescarDatos();
  refrescarLluvia();
  setInterval(refrescarDatos, REFRESH_SECONDS * 1000);
  setInterval(refrescarLluvia, LLUVIA_REFRESH_MIN * 60000);
});
