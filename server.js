// =====================================================================
//  MONITOR DE RIESGO POR LLUVIAS – BAJA CALIFORNIA
//  Servidor para Railway: lee en vivo las hojas de Google Sheets
//  (Dependencias y Ciudadanía = HISTÓRICO; hoja de incidencias actuales
//  y hoja de pluviómetros = ACTUAL), las normaliza y agrega el pronóstico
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
// Datos ACTUALES (los alumnos los capturan conforme ocurren): incidencias y lecturas de pluviómetros
const SHEET_IDS_ACTUAL = (process.env.SHEET_IDS_ACTUAL || '1RRwsieGKYdBjmn_if5q1_g4x4v5flOqHgTgrHh9sIQQ')
  .split(',').map(s => s.trim()).filter(Boolean);
const SHEET_GID_ACTUAL = process.env.SHEET_GID_ACTUAL || '0';
const PLUVIO_SHEET_ID = (process.env.PLUVIO_SHEET_ID || '1lZqE-ctlEGufkFpSYUWRzkuvCPw4fkP0EOZQq1tPbZk').trim();
const PLUVIO_GID_LECTURAS = process.env.PLUVIO_GID_LECTURAS || '0';
const PLUVIO_GID_ESTACIONES = process.env.PLUVIO_GID_ESTACIONES || '1';
const PLUVIO_HORA_DEFECTO = process.env.PLUVIO_HORA_DEFECTO || '08:00';   // si la lectura no trae hora
const LOCAL_CSV_DIR_ACTUAL = process.env.LOCAL_CSV_DIR_ACTUAL || '';      // solo para pruebas locales
const LOCAL_PLUVIO_DIR = process.env.LOCAL_PLUVIO_DIR || '';              // solo para pruebas locales
// Cada cuánto se releen las hojas de Google (máx. 60 s para que los cambios se vean en menos de 1 minuto)
const REFRESH_SECONDS = Math.max(15, Math.min(60, Number(process.env.REFRESH_SECONDS || 30)));
const LLUVIA_REFRESH_MIN = Number(process.env.LLUVIA_REFRESH_MIN || 60);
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
const esIncidencias = enc => enc.some(h => h.startsWith('latitud')) && enc.some(h => h.includes('tipo') && h.includes('incidente'));

// Descarga una pestaña como CSV. Primero por gid; si no, por nombre de pestaña.
async function descargarHoja(id, { gid = SHEET_GID, nombre = SHEET_NAME, valida = esIncidencias, msg = 'La primera pestaña no es "Reporte de Incidencias"' } = {}) {
  const nocache = Date.now();   // pide siempre la versión más reciente (sin copias en caché)
  const urls = [
    `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}&_=${nocache}`,
    `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(nombre)}&_=${nocache}`,
  ];
  let ultimoError = 'sin respuesta';
  for (const url of urls) {
    try {
      const r = await fetch(url, { redirect: 'follow', cache: 'no-store', headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(20000) });
      const txt = await r.text();
      if (!r.ok) { ultimoError = `HTTP ${r.status}`; continue; }
      if (/^\s*<(!doctype|html)/i.test(txt)) { ultimoError = 'La hoja no es pública (compártela como "Cualquier persona con el enlace: Lector")'; continue; }
      const filas = parse(txt);
      const enc = (filas[0] || []).map(C.normalizar);
      if (valida(enc)) return filas;
      ultimoError = msg;
    } catch (e) { ultimoError = e.message; }
  }
  throw new Error(ultimoError);
}

function leerLocal(dir = LOCAL_CSV_DIR) {
  return fs.readdirSync(dir).filter(f => f.endsWith('.csv')).sort().map(f => ({
    id: f, filas: parse(fs.readFileSync(path.join(dir, f), 'utf8')),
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
    fecha: idx('mes/ano del incidente', 'fecha del incidente'),
    hora: idx('hora del incidente'),
    fallecidos: idx('fallecidos'),
    rescatados: idx('personas rescatadas'),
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
  // En la hoja actual la fecha es exacta (dd/mm/aaaa); en la histórica es mes/año
  const fechaExacta = col.fecha.length > 0 && enc[col.fecha[0]].startsWith('fecha del incidente');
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
    const fallecidosTxt = get(row, 'fallecidos');
    const rescatados = num(get(row, 'rescatados')) || 0;
    let fatal = uniq.some(t => C.TIPOS_FATALES.includes(t.tecnico));
    let muertes = 0;
    if (fallecidosTxt !== '' && num(fallecidosTxt) != null) {
      muertes = Math.max(0, Math.round(num(fallecidosTxt)));
      if (muertes > 0) fatal = true;
      else if (fatal) muertes = 1;
    } else if (fatal) {
      const m = [...detalle.matchAll(/(ahogamiento fatal|fallecimiento[^:;]*|muert[^:;]*|falleci[^:;]*)\s*:\s*(\d+)/gi)];
      muertes = m.length ? m.reduce((a, x) => a + Number(x[2]), 0) : 1;
    }
    const principal = uniq.slice().sort((a, b) => b.severidad - a.severidad)[0] || C.clasificarTipo('Sin tipo');
    const fecha = parseFecha(get(row, 'fecha'), !fechaExacta);
    let fechaHora = null;
    if (fecha && fechaExacta) {
      const h = (get(row, 'hora').match(/^(\d{1,2}):(\d{2})/) || []);
      fechaHora = new Date(fecha.getUTCFullYear(), fecha.getUTCMonth(), fecha.getUTCDate(), h[1] ? +h[1] : 12, h[2] ? +h[2] : 0);
    }
    const fechaEnvio = parseFecha(get(row, 'fechaEnvio'));
    // Fuente por fila: en la hoja actual una misma hoja trae dependencias y ciudadanía
    const tipoPersona = get(row, 'tipoPersona');
    const fuenteFila = /ciudad/i.test(tipoPersona) ? 'ciudadania' : (/depend/i.test(tipoPersona) ? 'dependencia' : fuente);
    const recur = fuenteFila === 'dependencia' ? get(row, 'recurrenciaDep') : get(row, 'recurrenciaCiu');
    const idTxt = get(row, 'id') || crypto.createHash('md5').update(origenId + '|' + row.join('|')).digest('hex').slice(0, 12);
    out.push({
      id: idTxt,
      fuente: fuenteFila,
      dependencia: fuenteFila === 'dependencia' ? (get(row, 'dependencia') || 'Dependencia') : 'Ciudadanía',
      municipio: municipioNormal(get(row, 'municipio'), coordOk ? lat : null, coordOk ? lng : null),
      colonia: limpiarColonia(get(row, 'colonia')) || 'Sin colonia',
      coloniaAprox: /^s/i.test(get(row, 'coloniaAprox')),
      calle: get(row, 'calle'),
      arroyo: /^s/i.test(get(row, 'arroyo')),
      lat: coordOk ? +lat.toFixed(6) : null,
      lng: coordOk ? +lng.toFixed(6) : null,
      fecha: fecha ? fecha.toISOString().slice(0, 10) : null,
      anio: fecha ? fecha.getUTCFullYear() : null,
      fechaHora: fechaHora ? fechaHora.toISOString() : null,
      fechaEnvio: fechaEnvio ? fechaEnvio.toISOString() : null,
      tipos: uniq.map(t => t.tecnico),
      grupos: [...new Set(uniq.map(t => t.grupo))],
      categorias: [...new Set(uniq.map(t => t.categoria))],
      grupo: principal.grupo,
      severidad: principal.severidad,
      fatal,
      muertes,
      rescatados,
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
// Dos juegos de datos con la misma lógica: el histórico y el actual (capturado por los alumnos)
const nuevoCache = () => ({ incidentes: [], fuentes: [], actualizado: null, cargando: null });
const CACHES = { historico: nuevoCache(), actual: nuevoCache() };
const cache = CACHES.historico;   // compatibilidad con /api/salud

function refrescarDatos() {
  return Promise.all([refrescarModo('historico'), refrescarModo('actual'), refrescarPluvio()]);
}

async function refrescarModo(modo) {
  const cache = CACHES[modo];
  if (cache.cargando) return cache.cargando;
  const ids = modo === 'actual' ? SHEET_IDS_ACTUAL : SHEET_IDS;
  const dirLocal = modo === 'actual' ? LOCAL_CSV_DIR_ACTUAL : LOCAL_CSV_DIR;
  const gid = modo === 'actual' ? SHEET_GID_ACTUAL : SHEET_GID;
  cache.cargando = (async () => {
    const fuentes = []; let todos = [];
    let hojas = [];
    if (dirLocal) hojas = leerLocal(dirLocal).map(h => ({ ...h, ok: true }));
    else hojas = await Promise.all(ids.map(async id => {
      try { return { id, ok: true, filas: await descargarHoja(id, { gid }) }; }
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
    // Si todas las hojas respondieron, lo que hay en ellas manda (aunque esté vacía)
    if (!fallidas.length || todos.length || !cache.incidentes.length) cache.incidentes = todos;
    cache.fuentes = fuentes;
    cache.actualizado = new Date().toISOString();
    console.log(`[datos ${modo}] ${cache.incidentes.length} incidentes ·`, fuentes.map(f => f.ok ? `${f.fuente}:${f.filas}` : `ERROR ${f.id}: ${f.error}`).join(' | '));
  })().finally(() => { cache.cargando = null; });
  return cache.cargando;
}

// ------------------------------------------------- pluviómetros (lluvia medida por los alumnos)
const pluvio = { estaciones: [], lecturas: [], actualizado: null, error: null, cargando: null };

function normalizarPluvio(filasLect, filasEst) {
  const indice = filas => {
    const enc = (filas[0] || []).map(C.normalizar);
    return (...nombres) => {
      for (const n of nombres) { const nn = C.normalizar(n); const i = enc.findIndex(h => h === nn); if (i >= 0) return i; }
      for (const n of nombres) { const nn = C.normalizar(n); const i = enc.findIndex(h => h.startsWith(nn)); if (i >= 0) return i; }
      return -1;
    };
  };
  const val = (row, i) => (i >= 0 && row[i] != null ? String(row[i]).trim() : '');
  const coordOk = (la, lo) => la != null && lo != null && la > 27.5 && la < 33.2 && lo > -118.5 && lo < -112;

  // Catálogo de pluviómetros (pestaña "Pluviómetros")
  const cat = new Map();
  if (filasEst && filasEst.length > 1) {
    const ix = indice(filasEst);
    const c = { id: ix('pluviometro (id)', 'pluviometro', 'id'), ubic: ix('ubicacion'), mun: ix('municipio'), col: ix('colonia'), lat: ix('latitud'), lng: ix('longitud') };
    for (const row of filasEst.slice(1)) {
      const id = val(row, c.id); if (!id) continue;
      const la = num(val(row, c.lat)), lo = num(val(row, c.lng));
      cat.set(C.normalizar(id), { id, nombre: val(row, c.ubic), municipio: val(row, c.mun), colonia: val(row, c.col), lat: coordOk(la, lo) ? la : null, lng: coordOk(la, lo) ? lo : null });
    }
  }

  // Lecturas
  const ix = indice(filasLect);
  const c = { fecha: ix('fecha de lectura', 'fecha'), hora: ix('hora de lectura', 'hora'), id: ix('pluviometro (id)', 'pluviometro'),
    mun: ix('municipio'), col: ix('colonia'), lat: ix('latitud'), lng: ix('longitud'), mm: ix('lluvia (mm)', 'lluvia'),
    horas: ix('horas que cubre la lectura', 'horas'), obs: ix('observaciones'), estado: ix('estado') };
  const [hd, md] = PLUVIO_HORA_DEFECTO.split(':').map(Number);
  const ultCoord = new Map(); const lecturas = [];
  for (const row of filasLect.slice(1)) {
    if (!row || row.every(v => !String(v || '').trim())) continue;
    if (/descart|rechaz|duplic/i.test(val(row, c.estado))) continue;
    const mm = num(val(row, c.mm)); if (mm == null || mm < 0) continue;
    const f = parseFecha(val(row, c.fecha)); if (!f) continue;
    const h = val(row, c.hora).match(/^(\d{1,2}):(\d{2})/);
    const ts = new Date(f.getUTCFullYear(), f.getUTCMonth(), f.getUTCDate(), h ? +h[1] : hd, h ? +h[2] : md);
    const idTxt = val(row, c.id);
    const k = C.normalizar(idTxt);
    const est = k ? cat.get(k) : null;
    // Si el pluviómetro está dado de alta, su ubicación sale SIEMPRE de la pestaña "Pluviómetros":
    // así, si se corrige ahí, todas sus lecturas (viejas y nuevas) se mueven con él.
    let la = null, lo = null;
    if (est && est.lat != null) { la = est.lat; lo = est.lng; }
    else {
      la = num(val(row, c.lat)); lo = num(val(row, c.lng));
      if (!coordOk(la, lo)) { la = null; lo = null; }
      if (la == null && k && ultCoord.has(k)) [la, lo] = ultCoord.get(k);
      if (la != null && k) ultCoord.set(k, [la, lo]);
    }
    const municipio = (est && est.municipio) || val(row, c.mun) || '';
    lecturas.push({
      estacion: (est && est.id) || idTxt || (la != null ? `${la.toFixed(4)},${lo.toFixed(4)}` : 'Sin ID'),
      municipio: municipioNormal(municipio, la, lo),
      colonia: (est && est.colonia) || val(row, c.col) || '',
      lat: la != null ? +la.toFixed(6) : null, lng: lo != null ? +lo.toFixed(6) : null,
      mm: r1(mm), horas: num(val(row, c.horas)) || 24, ts: ts.toISOString(),
      obs: val(row, c.obs).slice(0, 200),
      // "Capturado por" no se envía al navegador
    });
  }
  lecturas.sort((a, b) => a.ts.localeCompare(b.ts));

  // Resumen por pluviómetro
  const ahora = Date.now(), porEst = new Map();
  const hoyISO = fechaISO(new Date());
  for (const l of lecturas) {
    const k = C.normalizar(l.estacion);
    const e = porEst.get(k) || { id: l.estacion, nombre: (cat.get(k) || {}).nombre || '', municipio: l.municipio, colonia: l.colonia,
      lat: null, lng: null, h24: null, h72: null, d7: null, total: null, n: 0, ultima: null, dias: {} };
    const t = Date.parse(l.ts), dh = (ahora - t) / 3600000;
    const suma = (k2) => { e[k2] = (e[k2] || 0) + l.mm; };
    if (dh >= -1 && dh <= 24) suma('h24');            // -1 h de tolerancia por relojes desfasados
    if (dh >= -1 && dh <= 72) suma('h72');
    if (dh >= -1 && dh <= 24 * 7) suma('d7');
    suma('total'); e.n++;
    if (l.lat != null) { e.lat = l.lat; e.lng = l.lng; }
    if (l.colonia) e.colonia = l.colonia;
    if (l.municipio && l.municipio !== 'Sin municipio') e.municipio = l.municipio;
    e.ultima = { ts: l.ts, mm: l.mm, horas: l.horas };
    const dia = fechaISO(new Date(t));
    if (dia <= hoyISO) e.dias[dia] = r1((e.dias[dia] || 0) + l.mm);
    porEst.set(k, e);
  }
  // Solo se muestran pluviómetros con lecturas: si se borran sus filas de la hoja, desaparecen del mapa
  const estaciones = [...porEst.values()].map(e => ({ ...e, h24: e.h24 == null ? null : r1(e.h24), h72: e.h72 == null ? null : r1(e.h72),
    d7: e.d7 == null ? null : r1(e.d7), total: e.total == null ? null : r1(e.total),
    horasDesdeUltima: e.ultima ? Math.round((ahora - Date.parse(e.ultima.ts)) / 360000) / 10 : null }));
  return { estaciones, lecturas };
}

async function refrescarPluvio() {
  if (pluvio.cargando) return pluvio.cargando;
  pluvio.cargando = (async () => {
    try {
      let lect, est = null;
      if (LOCAL_PLUVIO_DIR) {
        const arch = leerLocal(LOCAL_PLUVIO_DIR);
        lect = (arch.find(a => /lectura/i.test(a.id)) || arch[0] || { filas: [[]] }).filas;
        est = (arch.find(a => /estacion|pluviometros/i.test(a.id)) || {}).filas || null;
      } else {
        if (!PLUVIO_SHEET_ID) throw new Error('Sin hoja de pluviómetros configurada (PLUVIO_SHEET_ID)');
        const esLect = enc => enc.some(h => h.startsWith('lluvia')) && enc.some(h => h.startsWith('pluviometro'));
        const esEst = enc => enc.some(h => h.startsWith('pluviometro')) && enc.some(h => h.startsWith('latitud'));
        lect = await descargarHoja(PLUVIO_SHEET_ID, { gid: PLUVIO_GID_LECTURAS, nombre: 'Lecturas de Pluviómetro', valida: esLect,
          msg: 'La primera pestaña de la hoja de lluvia no es "Lecturas de Pluviómetro"' });
        try { est = await descargarHoja(PLUVIO_SHEET_ID, { gid: PLUVIO_GID_ESTACIONES, nombre: 'Pluviómetros', valida: esEst, msg: 'Sin pestaña "Pluviómetros"' }); }
        catch (e) { console.warn('[pluvio] catálogo de pluviómetros:', e.message); }
      }
      const r = normalizarPluvio(lect, est);
      pluvio.estaciones = r.estaciones; pluvio.lecturas = r.lecturas; pluvio.error = null;
      console.log(`[pluvio] ${r.lecturas.length} lecturas · ${r.estaciones.length} pluviómetros`);
    } catch (e) {
      pluvio.error = e.message; console.warn('[pluvio] error:', e.message);
    }
    pluvio.actualizado = new Date().toISOString();
  })().finally(() => { pluvio.cargando = null; });
  return pluvio.cargando;
}

// ------------------------------------------------------------ lluvia
// Fuente: Open-Meteo (gratis, sin clave). Últimas 24 h y pronóstico desde la API de pronóstico;
// histórico mensual por colonia desde la API de archivo (reanálisis ERA5 / ERA5-Land).
const lluvia = { puntos: [], actualizado: null, error: null };
const CELDA = 0.25; // grados: resolución del modelo histórico; agrupa colonias cercanas
// Dónde se guarda el histórico de lluvia descargado. En Railway, si el servicio tiene un Volumen,
// se usa solo (RAILWAY_VOLUME_MOUNT_PATH) y el histórico sobrevive a cada nuevo deploy.
// Sin volumen, cada deploy borra la carpeta y el histórico se vuelve a descargar (~2 h).
const CACHE_DIR = process.env.CACHE_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, 'cache');
const HIST_DESDE = process.env.LLUVIA_HIST_DESDE || '2023-01-01';
const HIST_PAUSA_S = Number(process.env.LLUVIA_HIST_PAUSA_S || 100);
const HIST_FILE = path.join(CACHE_DIR, 'lluvia-historico.json');

// Celdas de lluvia: una por cada grupo de colonias (a partir del mapa de colonias)
const CELDAS = []; const ZONA_CELDA = [];
(function prepararCeldas() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'data', 'colonias-bc.json'), 'utf8'));
    const idx = new Map();
    j.z.forEach(z => {
      let s = 90, n = -90, w = 180, e = -180;
      z[3].forEach(pl => pl.forEach(r => { for (let i = 0; i < r.length; i += 2) { if (r[i] < s) s = r[i]; if (r[i] > n) n = r[i]; if (r[i + 1] < w) w = r[i + 1]; if (r[i + 1] > e) e = r[i + 1]; } }));
      const la = Math.round(((s + n) / 2) / CELDA), lo = Math.round(((w + e) / 2) / CELDA), k = la + '_' + lo;
      if (!idx.has(k)) { idx.set(k, CELDAS.length); CELDAS.push({ k, lat: +(la * CELDA).toFixed(3), lng: +(lo * CELDA).toFixed(3), municipio: z[1] }); }
      ZONA_CELDA.push(idx.get(k));
    });
    console.log(`[lluvia] ${CELDAS.length} celdas para ${ZONA_CELDA.length} colonias`);
  } catch (e) { console.warn('[lluvia] sin mapa de colonias:', e.message); }
})();

function puntosLluvia() {
  const pts = C.MUNICIPIOS.map(m => ({ nombre: m.nombre, municipio: m.nombre, tipo: 'municipio', lat: m.lat, lng: m.lng }));
  C.ZONAS_LLUVIA.forEach(z => pts.push({ ...z, tipo: 'zona' }));
  CELDAS.forEach(c => pts.push({ nombre: '', municipio: c.municipio, tipo: 'celda', k: c.k, lat: c.lat, lng: c.lng }));
  return pts;
}

const fechaISO = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const r1 = x => Math.round(x * 10) / 10;

async function refrescarLluvia() {
  if (process.env.LLUVIA_MOCK_FILE) {
    lluvia.puntos = JSON.parse(fs.readFileSync(process.env.LLUVIA_MOCK_FILE, 'utf8'));
    lluvia.actualizado = new Date().toISOString(); return;
  }
  const pts = puntosLluvia();
  try {
    const salida = [];
    for (let a = 0; a < pts.length; a += 100) {             // en bloques para no hacer URLs enormes
      const bloque = pts.slice(a, a + 100);
      const url = 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
        latitude: bloque.map(p => p.lat.toFixed(3)).join(','),
        longitude: bloque.map(p => p.lng.toFixed(3)).join(','),
        hourly: 'precipitation,precipitation_probability',
        past_days: '7', forecast_days: '3', timezone: 'America/Tijuana',
      });
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error('Open-Meteo HTTP ' + r.status);
      let j = await r.json(); if (!Array.isArray(j)) j = [j];
      salida.push(...j);
    }
    const ahora = Date.now();
    lluvia.puntos = pts.map((p, i) => {
      const h = (salida[i] && salida[i].hourly) || { time: [], precipitation: [] };
      let pasado24 = 0, prox24 = 0, prox72 = 0, prob = 0, maxHora = 0; const dias = {};
      h.time.forEach((t, k) => {
        const ts = Date.parse(t); const mm = h.precipitation[k] || 0;
        const dt = (ts - ahora) / 3600000;
        if (dt <= 0) dias[t.slice(0, 10)] = (dias[t.slice(0, 10)] || 0) + mm;
        if (dt > -24 && dt <= 0) pasado24 += mm;
        if (dt > 0 && dt <= 24) { prox24 += mm; prob = Math.max(prob, (h.precipitation_probability || [])[k] || 0); maxHora = Math.max(maxHora, mm); }
        if (dt > 0 && dt <= 72) prox72 += mm;
      });
      Object.keys(dias).forEach(d => { dias[d] = r1(dias[d]); });
      return { ...p, pasado24: r1(pasado24), prox24: r1(prox24), prox72: r1(prox72), prob, maxHora: r1(maxHora), dias };
    });
    lluvia.actualizado = new Date().toISOString(); lluvia.error = null;
    histMemo = null;
    console.log(`[lluvia] ${lluvia.puntos.length} puntos actualizados`);
  } catch (e) {
    lluvia.error = e.message; console.warn('[lluvia] error:', e.message);
  }
}

// ---- histórico diario por celda (se guarda en disco para no volver a pedirlo)
const hist = { desde: HIST_DESDE, celdas: {}, estado: 'pendiente', actualizado: null, error: null, trabajando: false };
let histMemo = null;
try {
  const g = JSON.parse(fs.readFileSync(HIST_FILE, 'utf8'));
  if (g.desde === HIST_DESDE) { hist.celdas = g.celdas || {}; hist.actualizado = g.actualizado; }
} catch (e) { /* sin caché todavía */ }
function guardarHist() {
  try { fs.mkdirSync(CACHE_DIR, { recursive: true }); fs.writeFileSync(HIST_FILE, JSON.stringify({ desde: hist.desde, celdas: hist.celdas, actualizado: hist.actualizado })); }
  catch (e) { console.warn('[historico] no se pudo guardar:', e.message); }
}
const dormir = ms => new Promise(r => setTimeout(r, ms));
const sumarDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const difDias = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);

function histMock() {
  // Solo para pruebas locales (LLUVIA_HIST_MOCK=1): datos sintéticos con estacionalidad de invierno
  const fin = fechaISO(new Date(Date.now() - 6 * 864e5)), n = difDias(HIST_DESDE, fin) + 1;
  CELDAS.forEach((c, ci) => {
    let s = ci * 9301 + 49297; const R = () => ((s = (s * 233280 + 1) % 2147483647) / 2147483647);
    const base = 0.4 + (c.lat - 30) * 0.25 + (c.lng > -116.2 ? -0.3 : 0.15);
    const v = []; for (let i = 0; i < n; i++) { const m = new Date(Date.parse(HIST_DESDE) + i * 864e5).getUTCMonth(); const est = [1, 1.1, .9, .4, .1, 0, 0, .1, .2, .3, .6, .9][m]; v.push(R() < 0.12 * est ? r1(R() * 25 * Math.max(base, .15)) : 0); }
    hist.celdas[c.k] = { d0: HIST_DESDE, v };
  });
  hist.estado = 'listo'; hist.actualizado = new Date().toISOString(); histMemo = null;
}

async function actualizarHistorico() {
  if (process.env.LLUVIA_HIST_MOCK) return histMock();
  if (hist.trabajando || !CELDAS.length) return;
  hist.trabajando = true; hist.estado = 'cargando';
  const fin = fechaISO(new Date(Date.now() - 6 * 864e5));   // el archivo tiene ~5 días de retraso
  try {
    // Primero las zonas más cercanas a Tijuana y Rosarito, para que lo importante aparezca antes
    const orden = CELDAS.slice().sort((a, b) =>
      ((a.lat - 32.42) ** 2 + (a.lng + 117.0) ** 2) - ((b.lat - 32.42) ** 2 + (b.lng + 117.0) ** 2));
    for (const c of orden) {
      const prev = hist.celdas[c.k];
      const ultimo = prev ? sumarDias(prev.d0, prev.v.length - 1) : null;
      if (ultimo && ultimo >= fin) continue;
      const inicio = ultimo ? sumarDias(ultimo, -3) : HIST_DESDE;
      const url = 'https://archive-api.open-meteo.com/v1/archive?' + new URLSearchParams({
        latitude: c.lat, longitude: c.lng, start_date: inicio, end_date: fin,
        daily: 'precipitation_sum', timezone: 'America/Tijuana',
      });
      let j = null;
      for (let intento = 0; intento < 4 && !j; intento++) {
        try {
          const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
          if (r.status === 429) { console.warn('[historico] límite de Open-Meteo, esperando 15 min'); await dormir(15 * 60000); continue; }
          if (!r.ok) throw new Error('HTTP ' + r.status);
          j = await r.json();
        } catch (e) { hist.error = e.message; await dormir(30000); }
      }
      if (!j || !j.daily) continue;
      const t = j.daily.time, p = j.daily.precipitation_sum;
      const cel = prev || { d0: HIST_DESDE, v: [] };
      t.forEach((dia, i) => {
        if (p[i] == null) return;
        const ix = difDias(cel.d0, dia); if (ix < 0) return;
        while (cel.v.length < ix) cel.v.push(null);
        cel.v[ix] = r1(p[i]);
      });
      hist.celdas[c.k] = cel; hist.actualizado = new Date().toISOString(); histMemo = null;
      guardarHist();
      console.log(`[historico] celda ${c.k} lista (${Object.keys(hist.celdas).length}/${CELDAS.length})`);
      await dormir((ultimo ? 3 : HIST_PAUSA_S) * 1000);    // pausa para no rebasar el límite gratuito
    }
    hist.estado = 'listo'; hist.error = null;
  } finally { hist.trabajando = false; }
}

// Totales mensuales por celda = archivo histórico + últimos días del pronóstico (cubre el retraso del archivo)
function historicoAPI() {
  if (histMemo) return histMemo;
  const hoy = fechaISO(new Date()), meses = [];
  for (let d = new Date(HIST_DESDE + 'T12:00:00Z'); d.toISOString().slice(0, 7) <= hoy.slice(0, 7); d.setUTCMonth(d.getUTCMonth() + 1)) meses.push(d.toISOString().slice(0, 7));
  const im = new Map(meses.map((m, i) => [m, i]));
  const recientes = new Map(lluvia.puntos.filter(p => p.tipo === 'celda').map(p => [p.k, p]));
  const celdas = CELDAS.map(c => {
    const m = new Array(meses.length).fill(null), h = hist.celdas[c.k];
    let ultimo = null;
    if (h) h.v.forEach((v, i) => { if (v == null) return; const dia = sumarDias(h.d0, i), ix = im.get(dia.slice(0, 7)); if (ix == null) return; m[ix] = (m[ix] || 0) + v; ultimo = dia; });
    const rp = recientes.get(c.k);
    if (rp && rp.dias) Object.entries(rp.dias).forEach(([dia, v]) => { if (ultimo && dia <= ultimo) return; const ix = im.get(dia.slice(0, 7)); if (ix != null) m[ix] = (m[ix] || 0) + v; });
    return { k: c.k, lat: c.lat, lng: c.lng, h24: rp ? rp.pasado24 : null, m: m.map(v => (v == null ? null : r1(v))), tiene: !!h };
  });
  histMemo = {
    estado: hist.estado, error: hist.error, actualizado: hist.actualizado, desde: HIST_DESDE, meses,
    listas: Object.keys(hist.celdas).length, total: CELDAS.length, celdas, zonaCelda: ZONA_CELDA,
    fuente: 'Open-Meteo (reanálisis ERA5/ERA5-Land y modelos de pronóstico)', resolucionGrados: CELDA,
  };
  return histMemo;
}

// ------------------------------------------------------------- servidor
const PUBLIC = path.join(__dirname, 'public');
const GZ_CACHE = new Map();
const TIPOS_MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon' };

function enviarJSON(res, obj, req) {
  const body = JSON.stringify(obj);
  const cab = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Vary': 'Accept-Encoding' };
  if (req && body.length > 2048 && /gzip/.test(req.headers['accept-encoding'] || '')) {
    res.writeHead(200, { ...cab, 'Content-Encoding': 'gzip' });
    return res.end(zlib.gzipSync(body, { level: 5 }));
  }
  res.writeHead(200, cab);
  res.end(body);
}

async function datosAPI() {
  const espera = [];
  for (const modo of ['historico', 'actual']) {
    const c = CACHES[modo];
    const viejo = !c.actualizado || (Date.now() - Date.parse(c.actualizado)) > REFRESH_SECONDS * 1000;
    if (viejo) { const p = refrescarModo(modo); if (!c.actualizado) espera.push(p); }
  }
  const pViejo = !pluvio.actualizado || (Date.now() - Date.parse(pluvio.actualizado)) > REFRESH_SECONDS * 1000;
  if (pViejo) { const p = refrescarPluvio(); if (!pluvio.actualizado) espera.push(p); }
  if (espera.length) await Promise.all(espera);
  const H = CACHES.historico, A = CACHES.actual;
  return {
    // Histórico en los mismos campos de siempre (compatibilidad con versiones anteriores de la página)
    actualizado: H.actualizado,
    fuentes: H.fuentes,
    incidentes: H.incidentes,
    // Datos actuales (hoja de incidencias de los alumnos)
    actual: { actualizado: A.actualizado, fuentes: A.fuentes, incidentes: A.incidentes },
    pluvio: { actualizado: pluvio.actualizado, error: pluvio.error, estaciones: pluvio.estaciones,
      lecturas: pluvio.lecturas.slice(-300) },
    lluvia: { actualizado: lluvia.actualizado, error: lluvia.error, puntos: lluvia.puntos.map(({ dias, ...p }) => p) },
    catalogo: { grupos: C.GRUPOS, factores: C.FACTORES, categorias: C.CATEGORIAS, municipios: C.MUNICIPIOS.map(m => m.nombre),
      demandas: C.DEMANDAS.map(d => ({ id: d.id, nombre: d.nombre, re: d.re.source })) },
    umbrales: UMBRALES,
    refrescoSegundos: REFRESH_SECONDS,
  };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/datos') return enviarJSON(res, await datosAPI(), req);
    if (url.pathname === '/api/lluvia-historica') return enviarJSON(res, historicoAPI(), req);
    if (url.pathname === '/api/salud') return enviarJSON(res, { ok: true, incidentes: cache.incidentes.length, fuentes: cache.fuentes,
      actual: { incidentes: CACHES.actual.incidentes.length, fuentes: CACHES.actual.fuentes },
      pluviometros: { lecturas: pluvio.lecturas.length, estaciones: pluvio.estaciones.length, error: pluvio.error },
      lluvia: lluvia.actualizado, errorLluvia: lluvia.error, historico: { estado: hist.estado, listas: Object.keys(hist.celdas).length, total: CELDAS.length, error: hist.error } });
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('No encontrado'); }
      const ext = path.extname(file);
      const cab = { 'Content-Type': TIPOS_MIME[ext] || 'application/octet-stream',
        // HTML, JS y CSS se revalidan siempre: así nunca se mezcla una página nueva con código viejo en caché
        'Cache-Control': ['.html', '.js', '.css'].includes(ext) ? 'no-cache' : 'public, max-age=300', 'Vary': 'Accept-Encoding' };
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
  console.log(`[historico] guardado en ${CACHE_DIR} · ${Object.keys(hist.celdas).length}/${CELDAS.length} zonas ya en disco` +
    (process.env.RAILWAY_VOLUME_MOUNT_PATH || process.env.CACHE_DIR ? '' : ' · SIN VOLUMEN: se perderá en el próximo deploy'));
  refrescarDatos();
  refrescarLluvia();
  setTimeout(actualizarHistorico, 5000);
  setInterval(refrescarDatos, REFRESH_SECONDS * 1000);
  setInterval(refrescarLluvia, LLUVIA_REFRESH_MIN * 60000);
  setInterval(actualizarHistorico, 24 * 3600000);
});
