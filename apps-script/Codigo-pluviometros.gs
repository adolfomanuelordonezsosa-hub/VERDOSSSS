/**
 * ============================================================
 *  LLUVIA mm ACTUAL (PLUVIÓMETROS) · Llenado automático
 *  Monitor de Riesgo por Lluvias BC · Cruz Roja Tijuana · UABC
 * ============================================================
 *  En la pestaña "Lecturas de Pluviómetro":
 *   - Al elegir el Pluviómetro (ID) se llenan solos Municipio, Colonia,
 *     Latitud, Longitud y Capturado por (desde la pestaña "Pluviómetros").
 *   - Al elegir el Tipo de lluvia se ponen solas las Horas que cubre la
 *     lectura: Ligera = 24, Moderada = 6, Intensa = 1.
 *   - Al escribir la Lluvia (mm) se ponen solas la Fecha y la Hora de
 *     lectura (si están vacías) y el Estado "Válida".
 *     Si la fecha y la hora ya tienen algo escrito, NO se cambian
 *     (para cuando se captura después desde notas en papel).
 *
 *   - Si se cambia el ID de una lectura (se equivocaron de pluviómetro),
 *     sus datos se vuelven a llenar con los del ID correcto.
 *  En la pestaña "Pluviómetros":
 *   - Si se corrige el municipio, la colonia o las coordenadas de un
 *     pluviómetro, se actualizan todas sus lecturas.
 *
 *  Las columnas se buscan por su nombre en la fila 1, así que funciona
 *  aunque se cambien de lugar. No cambies los nombres de los encabezados.
 * ============================================================
 */

const HOJA_LECTURAS = 'Lecturas de Pluviómetro';
const HOJA_PLUVIOMETROS = 'Pluviómetros';
const HORAS_POR_TIPO = { ligera: 24, moderada: 6, intensa: 1 };

// Menú para completar filas que se capturaron antes de instalar este script
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Pluviómetros')
    .addItem('Completar datos automáticos de todas las filas', 'completarTodo')
    .addToUi();
}

// Se ejecuta solo cada vez que alguien edita la hoja
function onEdit(e) {
  if (!e || !e.range) return;
  const hoja = e.range.getSheet();
  if (hoja.getName() === HOJA_PLUVIOMETROS) return corregirLecturas_(e);
  if (hoja.getName() !== HOJA_LECTURAS) return;

  const fila0 = e.range.getRow();
  const filaN = fila0 + e.range.getNumRows() - 1;
  if (filaN < 2) return;                                  // solo se editó el encabezado
  const col0 = e.range.getColumn();
  const colN = col0 + e.range.getNumColumns() - 1;

  const col = columnas_(hoja);
  const toca = c => c > 0 && c >= col0 && c <= colN;
  if (!toca(col.id) && !toca(col.tipo) && !toca(col.mm)) return;

  const catalogo = toca(col.id) ? leerCatalogo_(e.source) : null;
  const zona = e.source.getSpreadsheetTimeZone();

  for (let f = Math.max(2, fila0); f <= filaN; f++) {
    if (toca(col.id)) llenarDesdeId_(hoja, f, col, catalogo);
    if (toca(col.tipo)) ponerHoras_(hoja, f, col, true);
    if (toca(col.mm)) sellarLectura_(hoja, f, col, zona);
  }
}

// ------------------------------------------------------------ reglas

// Si se corrige un pluviómetro en la pestaña "Pluviómetros" (municipio, colonia o coordenadas),
// se actualizan todas sus lecturas. "Capturado por" de lecturas viejas no se toca.
function corregirLecturas_(e) {
  if (e.range.getLastRow() < 2) return;
  const libro = e.source;
  const catalogo = leerCatalogo_(libro);
  const hojaP = e.range.getSheet();
  const encP = hojaP.getRange(1, 1, 1, hojaP.getLastColumn()).getValues()[0].map(normalizar_);
  const colIdP = encP.findIndex(h => h.startsWith('pluviometro')) + 1;
  if (!colIdP) return;
  const ids = hojaP.getRange(Math.max(2, e.range.getRow()), colIdP, e.range.getLastRow() - Math.max(2, e.range.getRow()) + 1, 1)
    .getValues().map(r => normalizar_(r[0])).filter(Boolean);
  if (!ids.length) return;

  const hoja = libro.getSheetByName(HOJA_LECTURAS);
  const col = columnas_(hoja);
  const ultima = hoja.getLastRow();
  if (ultima < 2 || !col.id) return;
  const idsLect = hoja.getRange(2, col.id, ultima - 1, 1).getValues();
  let n = 0;
  idsLect.forEach((r, i) => {
    const id = normalizar_(r[0]);
    if (!ids.includes(id) || !catalogo[id]) return;
    const p = catalogo[id], f = i + 2;
    poner_(hoja, f, col.municipio, p.municipio);
    poner_(hoja, f, col.colonia, p.colonia);
    poner_(hoja, f, col.lat, p.lat);
    poner_(hoja, f, col.lng, p.lng);
    n++;
  });
  if (n) libro.toast(`Se actualizaron ${n} lectura(s) con los datos corregidos del pluviómetro.`, 'Pluviómetros', 5);
}

// Copia los datos del pluviómetro a la lectura
function llenarDesdeId_(hoja, f, col, catalogo) {
  const celdaId = hoja.getRange(f, col.id);
  const id = normalizar_(celdaId.getValue());
  if (!id) {
    celdaId.setNote('');
    // Si se borró el ID y la fila no tiene lluvia, se limpian los datos automáticos
    if (col.mm && vacio_(hoja.getRange(f, col.mm).getValue())) {
      [col.municipio, col.colonia, col.lat, col.lng, col.capturado].forEach(c => { if (c) hoja.getRange(f, c).clearContent(); });
    }
    return;
  }
  const p = catalogo[id];
  if (!p) {
    celdaId.setNote('Este ID no está en la pestaña "Pluviómetros". Dalo de alta ahí para que se llenen sus datos.');
    return;
  }
  celdaId.setNote('');
  poner_(hoja, f, col.municipio, p.municipio);
  poner_(hoja, f, col.colonia, p.colonia);
  poner_(hoja, f, col.lat, p.lat);
  poner_(hoja, f, col.lng, p.lng);
  if (col.capturado) {
    let quien = p.responsable;
    if (vacio_(quien)) { try { quien = Session.getActiveUser().getEmail(); } catch (err) { quien = ''; } }
    if (!vacio_(quien)) poner_(hoja, f, col.capturado, quien);
  }
}

// Ligera = 24 h, Moderada = 6 h, Intensa = 1 h
function ponerHoras_(hoja, f, col, forzar) {
  if (!col.tipo || !col.horas) return;
  const tipo = normalizar_(hoja.getRange(f, col.tipo).getValue());
  const clave = Object.keys(HORAS_POR_TIPO).find(k => tipo.startsWith(k));
  if (!clave) return;
  const celda = hoja.getRange(f, col.horas);
  if (forzar || vacio_(celda.getValue())) celda.setValue(HORAS_POR_TIPO[clave]);
}

// Al escribir la lluvia: fecha y hora del momento (si están vacías), horas y estado
function sellarLectura_(hoja, f, col, zona) {
  if (vacio_(hoja.getRange(f, col.mm).getValue())) return;
  const ahora = new Date();
  if (col.fecha) {
    const c = hoja.getRange(f, col.fecha);
    if (vacio_(c.getValue())) c.setValue(Utilities.formatDate(ahora, zona, 'dd/MM/yyyy'));
  }
  if (col.hora) {
    const c = hoja.getRange(f, col.hora);
    if (vacio_(c.getValue())) c.setValue(Utilities.formatDate(ahora, zona, 'HH:mm'));
  }
  if (col.horas && vacio_(hoja.getRange(f, col.horas).getValue())) {
    ponerHoras_(hoja, f, col, false);
    if (vacio_(hoja.getRange(f, col.horas).getValue())) hoja.getRange(f, col.horas).setValue(24);
  }
  if (col.estado) {
    const c = hoja.getRange(f, col.estado);
    if (vacio_(c.getValue())) c.setValue('Válida');
  }
}

// Menú: completa los datos del pluviómetro, las horas y el estado en todas las filas
// (la fecha y la hora no se inventan: si faltan, hay que escribirlas a mano)
function completarTodo() {
  const libro = SpreadsheetApp.getActive();
  const hoja = libro.getSheetByName(HOJA_LECTURAS);
  const col = columnas_(hoja);
  const catalogo = leerCatalogo_(libro);
  const ultima = hoja.getLastRow();
  let n = 0;
  for (let f = 2; f <= ultima; f++) {
    if (vacio_(hoja.getRange(f, col.id).getValue())) continue;
    llenarDesdeId_(hoja, f, col, catalogo);
    if (col.horas && vacio_(hoja.getRange(f, col.horas).getValue())) ponerHoras_(hoja, f, col, false);
    if (col.estado && !vacio_(hoja.getRange(f, col.mm).getValue()) && vacio_(hoja.getRange(f, col.estado).getValue())) hoja.getRange(f, col.estado).setValue('Válida');
    n++;
  }
  SpreadsheetApp.getUi().alert(`Listo: se revisaron ${n} lecturas.`);
}

// ------------------------------------------------------------ utilidades

function columnas_(hoja) {
  const enc = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getValues()[0].map(normalizar_);
  const buscar = (...nombres) => {
    for (const n of nombres) { const i = enc.indexOf(normalizar_(n)); if (i >= 0) return i + 1; }
    for (const n of nombres) { const i = enc.findIndex(h => h.startsWith(normalizar_(n))); if (i >= 0) return i + 1; }
    return 0;
  };
  return {
    id: buscar('pluviometro (id)', 'pluviometro'),
    tipo: buscar('tipo de lluvia'),
    mm: buscar('lluvia (mm)'),
    fecha: buscar('fecha de lectura'),
    hora: buscar('hora de lectura'),
    horas: buscar('horas que cubre la lectura'),
    municipio: buscar('municipio'),
    colonia: buscar('colonia'),
    lat: buscar('latitud'),
    lng: buscar('longitud'),
    capturado: buscar('capturado por'),
    estado: buscar('estado'),
  };
}

function leerCatalogo_(libro) {
  const hoja = libro.getSheetByName(HOJA_PLUVIOMETROS);
  const out = {};
  if (!hoja || hoja.getLastRow() < 2) return out;
  const datos = hoja.getRange(1, 1, hoja.getLastRow(), hoja.getLastColumn()).getValues();
  const enc = datos[0].map(normalizar_);
  const i = n => enc.findIndex(h => h.startsWith(n));
  const c = { id: i('pluviometro'), mun: i('municipio'), col: i('colonia'), lat: i('latitud'), lng: i('longitud'), resp: i('responsable') };
  const v = (fila, k) => (c[k] >= 0 ? fila[c[k]] : '');
  datos.slice(1).forEach(fila => {
    const id = normalizar_(v(fila, 'id'));
    if (id) out[id] = { municipio: v(fila, 'mun'), colonia: v(fila, 'col'), lat: v(fila, 'lat'), lng: v(fila, 'lng'), responsable: v(fila, 'resp') };
  });
  return out;
}

function poner_(hoja, f, c, valor) {
  if (!c || vacio_(valor)) return;
  hoja.getRange(f, c).setValue(valor);
}

function vacio_(v) { return v === '' || v === null || v === undefined; }

function normalizar_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
