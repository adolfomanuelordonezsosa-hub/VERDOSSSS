const express = require("express");
const bcrypt = require("bcryptjs");
const QRCode = require("qrcode");
const Incidente = require("../models/Incidente");
const Usuario = require("../models/Usuario");
const Sesion = require("../models/Sesion");
const Catalogo = require("../models/Catalogo");
const OpcionesCampo = require("../models/OpcionesCampo");
const { requiereSesion, soloAdmin, filtroDelegacion } = require("../middleware/auth");
const { FORMULARIOS, DELEGACIONES, TIPOS_INCIDENTE, obtenerFormulario, camposConfigurables, esPeriodico } = require("../config/formularios");
const { tokenAleatorio, prefijoDelegacion } = require("../utils/seguridad");
const fs = require("fs");
const path = require("path");
const { generarWordPlantilla } = require("../utils/plantillaWord");
const mongoose = require("mongoose");
const { obtenerOrganigrama, mapaPosiciones } = require("../utils/organigrama");
const { padresPermitidos, limpiarPersonas, aplicarPlan } = require("./organigrama");
const CARPETA_SCI = path.join(__dirname, "..", "uploads", "sci");
const { procesarPadron, clave: claveNombre } = require("../utils/personalCsv");

const router = express.Router();
router.use(requiereSesion);

function urlBase(req) {
  return (process.env.APP_URL || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");
}
function enlaceLlenado(req, token) {
  return `${urlBase(req)}/llenar.html?t=${token}`;
}
function escaparRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Busca el incidente respetando la delegación del subadmin.
async function cargarIncidente(req, res) {
  const inc = await Incidente.findOne({ _id: req.params.id, ...filtroDelegacion(req.usuario) });
  if (!inc) { res.status(404).json({ error: "Reporte no encontrado." }); return null; }
  return inc;
}

function anotar(inc, req, accion) {
  inc.bitacora.push({ quien: req.usuario.nombre, accion });
}

function resumenAsignacion(a, req, incluirDatos = false) {
  const f = obtenerFormulario(a.formulario);
  return {
    id: a._id,
    formulario: a.formulario,
    titulo: f ? f.titulo : a.formulario,
    seccion: f ? f.seccion : "",
    etiqueta: a.etiqueta,
    responsable: a.responsable,
    estado: a.estado,
    avance: a.avance,
    actualizado: a.actualizado,
    terminadoEn: a.terminadoEn,
    abiertoPrimeraVez: a.abiertoPrimeraVez,
    enlace: enlaceLlenado(req, a.token),
    nodoOrganigrama: a.nodoOrganigrama || "",
    area: a.area || "",
    periodo: a.periodo || 1,
    periodico: esPeriodico(a.formulario),
    ...(incluirDatos ? { datos: a.datos } : {}),
  };
}

function resumenIncidente(inc, req) {
  const asig = inc.asignaciones || [];
  const total = asig.length;
  const terminadas = asig.filter((a) => a.estado === "terminado").length;
  const avance = total ? Math.round(asig.reduce((s, a) => s + (a.estado === "terminado" ? 100 : a.avance || 0), 0) / total) : 0;
  const conteoTriage = { Rojo: 0, Amarillo: 0, Verde: 0, Negro: 0 };
  for (const v of inc.victimas || []) if (conteoTriage[v.triage] !== undefined) conteoTriage[v.triage]++;
  return {
    id: inc._id, folio: inc.folio, nombre: inc.nombre, tipo: inc.tipo, delegacion: inc.delegacion,
    lugar: inc.lugar, prioridad: inc.prioridad, estado: inc.estado, inicio: inc.inicio, cierre: inc.cierre,
    creadoPorNombre: inc.creadoPorNombre, descripcion: inc.descripcion,
    totalSecciones: total, seccionesTerminadas: terminadas, avance,
    victimas: (inc.victimas || []).length, triage: conteoTriage,
    actualizado: inc.updatedAt,
  };
}

function nuevaAsignacion({ formulario, etiqueta, responsable, nodoOrganigrama, area }) {
  return {
    _id: new mongoose.Types.ObjectId(),
    nodoOrganigrama: String(nodoOrganigrama || ""),
    area: String(area || "").slice(0, 80),
    formulario,
    etiqueta: String(etiqueta || "").slice(0, 120),
    responsable: {
      nombre: String(responsable?.nombre || "").slice(0, 150),
      telefono: String(responsable?.telefono || "").slice(0, 40),
      correo: String(responsable?.correo || "").slice(0, 150),
      posicion: String(responsable?.posicion || "").slice(0, 150),
    },
    token: tokenAleatorio(18),
  };
}

// ---------------------------------------------------------------- catálogo base
router.get("/config", (req, res) => {
  res.json({ formularios: FORMULARIOS, delegaciones: DELEGACIONES, tiposIncidente: TIPOS_INCIDENTE });
});

router.get("/resumen", async (req, res, next) => {
  try {
    const filtro = filtroDelegacion(req.usuario);
    const [activos, cerrados, porDelegacion] = await Promise.all([
      Incidente.countDocuments({ ...filtro, estado: "activo" }),
      Incidente.countDocuments({ ...filtro, estado: "cerrado" }),
      Incidente.aggregate([{ $match: { ...filtro, estado: "activo" } }, { $group: { _id: "$delegacion", n: { $sum: 1 } } }]),
    ]);
    res.json({ activos, cerrados, porDelegacion });
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------- incidentes
router.get("/incidentes", async (req, res, next) => {
  try {
    const filtro = { ...filtroDelegacion(req.usuario) };
    if (req.query.estado === "activo" || req.query.estado === "cerrado") filtro.estado = req.query.estado;
    if (req.query.delegacion && req.usuario.rol === "admin") filtro.delegacion = req.query.delegacion;
    if (req.query.q) {
      const r = new RegExp(escaparRegex(String(req.query.q).slice(0, 80)), "i");
      filtro.$or = [{ nombre: r }, { folio: r }, { lugar: r }, { tipo: r }];
    }
    if (req.query.desde || req.query.hasta) {
      filtro.inicio = {};
      if (req.query.desde) filtro.inicio.$gte = new Date(req.query.desde + "T00:00:00");
      if (req.query.hasta) filtro.inicio.$lte = new Date(req.query.hasta + "T23:59:59");
    }
    const lista = await Incidente.find(filtro)
      .select("-asignaciones.datos -bitacora")
      .sort({ inicio: -1 })
      .limit(Math.min(Number(req.query.limite) || 200, 500))
      .lean();
    res.json(lista.map((i) => resumenIncidente(i, req)));
  } catch (err) { next(err); }
});

router.post("/incidentes", async (req, res, next) => {
  try {
    const b = req.body || {};
    const nombre = String(b.nombre || "").trim();
    if (!nombre) return res.status(400).json({ error: "Escribe el nombre del incidente." });
    let delegacion = req.usuario.rol === "admin" ? String(b.delegacion || req.usuario.delegacion || "") : req.usuario.delegacion;
    if (!DELEGACIONES.includes(delegacion)) return res.status(400).json({ error: "Elige una delegación válida." });

    // Folio consecutivo por delegación y día. Si dos personas crean un
    // reporte en el mismo segundo, el índice único evita repetidos y se
    // reintenta con el siguiente número.
    const hoy = new Date();
    const ymd = `${hoy.getFullYear()}${String(hoy.getMonth() + 1).padStart(2, "0")}${String(hoy.getDate()).padStart(2, "0")}`;
    const prefijo = `${delegacion === "Estatal" ? "EST" : prefijoDelegacion(delegacion)}-${ymd}-`;

    // Organigrama que se armó en la pantalla de "Crear reporte".
    // Llega con ids temporales; aquí se convierten en ids reales.
    const mapa = mapaPosiciones(await obtenerOrganigrama());
    const entrada = (Array.isArray(b.organigrama) ? b.organigrama : []).slice(0, 300);
    const idPorTemp = {};
    const nodos = [];
    const unicosUsados = new Set();
    for (const n of entrada) {
      const pos = mapa[n.codigo];
      if (!pos) continue;
      if (!pos.permiteMultiples) { if (unicosUsados.has(pos.codigo)) continue; unicosUsados.add(pos.codigo); }
      const _id = new mongoose.Types.ObjectId();
      idPorTemp[String(n.id)] = String(_id);
      nodos.push({ _id, codigo: pos.codigo, etiqueta: pos.permiteMultiples ? String(n.etiqueta || "").trim().slice(0, 80) : "", padreTemp: String(n.padreNodo || ""), personas: limpiarPersonas(n.personas) });
    }
    for (const n of nodos) {
      const pos = mapa[n.codigo];
      let padreNodo = "";
      if (pos.permiteMultiples) {
        const permitidos = padresPermitidos(mapa, n.codigo);
        if (n.padreTemp.startsWith("pos:") && permitidos.includes(n.padreTemp.slice(4))) padreNodo = n.padreTemp;
        else if (idPorTemp[n.padreTemp]) {
          const padre = nodos.find((x) => String(x._id) === idPorTemp[n.padreTemp]);
          if (padre && permitidos.includes(padre.codigo)) padreNodo = String(padre._id);
        }
        if (!padreNodo && mapa[pos.padre] && !mapa[pos.padre].permiteMultiples) padreNodo = "pos:" + pos.padre;
      }
      n.padreNodo = padreNodo;
      delete n.padreTemp;
    }

    const asignaciones = [];
    const pedidas = Array.isArray(b.asignaciones) && b.asignaciones.length
      ? b.asignaciones
      : FORMULARIOS.map((f) => ({ formulario: f.codigo }));
    for (const a of pedidas) {
      if (!obtenerFormulario(a.formulario)) continue;
      asignaciones.push(nuevaAsignacion({ ...a, nodoOrganigrama: idPorTemp[String(a.nodoTemp || "")] || "" }));
    }
    for (const n of nodos) n.asignacionesLigadas = asignaciones.filter((a) => a.nodoOrganigrama === String(n._id)).map((a) => String(a._id));

    let inc = null;
    for (let intento = 0; intento < 5 && !inc; intento++) {
      const ultimos = await Incidente.countDocuments({ folio: new RegExp("^" + escaparRegex(prefijo)) });
      const folio = prefijo + String(ultimos + 1 + intento).padStart(3, "0");
      try {
        inc = await Incidente.create({
          folio, nombre: nombre.slice(0, 200), tipo: String(b.tipo || "").slice(0, 100), delegacion,
          lugar: String(b.lugar || "").slice(0, 300), descripcion: String(b.descripcion || "").slice(0, 3000),
          prioridad: ["Baja", "Media", "Alta", "Crítica"].includes(b.prioridad) ? b.prioridad : "Alta",
          coordenadas: b.lat && b.lng ? { lat: Number(b.lat), lng: Number(b.lng) } : undefined,
          creadoPor: req.usuario._id, creadoPorNombre: req.usuario.nombre,
          asignaciones,
          organigrama: nodos,
          staffActivo: b.staffActivo === undefined ? undefined : !!b.staffActivo,
          bitacora: [{ quien: req.usuario.nombre, accion: nodos.length ? `Creó el reporte con ${nodos.length} puesto(s) en el organigrama` : "Creó el reporte" }],
        });
      } catch (e) {
        if (e.code !== 11000) throw e;
      }
    }
    if (!inc) return res.status(500).json({ error: "No se pudo generar el folio, intenta de nuevo." });
    res.status(201).json({ id: inc._id, folio: inc.folio });
  } catch (err) { next(err); }
});

router.get("/incidentes/:id", async (req, res, next) => {
  try {
    const inc = await cargarIncidente(req, res);
    if (!inc) return;
    res.json({
      ...resumenIncidente(inc, req),
      coordenadas: inc.coordenadas,
      asignaciones: inc.asignaciones.map((a) => resumenAsignacion(a, req, req.query.datos === "1")),
      victimasLista: inc.victimas,
      organigrama: inc.organigrama || [],
      staffActivo: inc.staffActivo,
      periodoActual: inc.periodoActual || 1,
      organigramaImagen: inc.organigramaImagen || "",
      organigramaFirma: inc.organigramaFirma || "",
      bitacora: inc.bitacora.slice(-100).reverse(),
    });
  } catch (err) { next(err); }
});

router.put("/incidentes/:id", async (req, res, next) => {
  try {
    const inc = await cargarIncidente(req, res);
    if (!inc) return;
    const b = req.body || {};
    for (const k of ["nombre", "tipo", "lugar", "descripcion"]) if (b[k] !== undefined) inc[k] = String(b[k]).slice(0, k === "descripcion" ? 3000 : 300);
    if (["Baja", "Media", "Alta", "Crítica"].includes(b.prioridad)) inc.prioridad = b.prioridad;
    if (b.staffActivo !== undefined) {
      inc.staffActivo = !!b.staffActivo;
      if (!inc.staffActivo) {
        // Al apagar el Staff de Comando se quitan sus puestos del organigrama
        const org = await obtenerOrganigrama();
        const mapa = mapaPosiciones(org);
        const quitar = inc.organigrama.filter((n) => mapa[n.codigo] && /staff/i.test(mapa[n.codigo].tipo || ""));
        for (const n of quitar) n.deleteOne();
        if (quitar.length) aplicarPlan(inc, org, req);
      }
      anotar(inc, req, inc.staffActivo ? "Activó el Staff de Comando" : "Desactivó el Staff de Comando");
    } else anotar(inc, req, "Editó los datos generales");
    await inc.save();
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.post("/incidentes/:id/cerrar", async (req, res, next) => {
  try {
    const inc = await cargarIncidente(req, res);
    if (!inc) return;
    inc.estado = "cerrado";
    inc.cierre = new Date();
    anotar(inc, req, "Cerró el reporte (los enlaces QR quedan solo de lectura)");
    await inc.save();
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.post("/incidentes/:id/reabrir", soloAdmin, async (req, res, next) => {
  try {
    const inc = await cargarIncidente(req, res);
    if (!inc) return;
    inc.estado = "activo";
    inc.cierre = undefined;
    anotar(inc, req, "Reabrió el reporte");
    await inc.save();
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.delete("/incidentes/:id", soloAdmin, async (req, res, next) => {
  try {
    const inc = await cargarIncidente(req, res);
    if (!inc) return;
    if (String(req.body?.confirmar || "") !== inc.folio) return res.status(400).json({ error: `Para borrar escribe el folio exacto: ${inc.folio}` });
    await inc.deleteOne();
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------- asignaciones (secciones)
router.post("/incidentes/:id/asignaciones", async (req, res, next) => {
  try {
    const inc = await cargarIncidente(req, res);
    if (!inc) return;
    const f = obtenerFormulario(req.body.formulario);
    if (!f) return res.status(400).json({ error: "Formulario no válido." });
    const periodo = esPeriodico(f.codigo) ? inc.periodoActual || 1 : 1;
    if (!f.multiple && inc.asignaciones.some((a) => a.formulario === f.codigo && (a.periodo || 1) === periodo)) {
      return res.status(400).json({ error: `${f.codigo} ya está en este reporte (solo se permite uno).` });
    }
    inc.asignaciones.push({ ...nuevaAsignacion(req.body), periodo });
    anotar(inc, req, `Agregó la sección ${f.codigo}${req.body.etiqueta ? " — " + req.body.etiqueta : ""}`);
    await inc.save();
    const a = inc.asignaciones[inc.asignaciones.length - 1];
    res.status(201).json(resumenAsignacion(a, req));
  } catch (err) { next(err); }
});

router.put("/incidentes/:id/asignaciones/:aid", async (req, res, next) => {
  try {
    // Actualización puntual: no toca los datos que el responsable está llenando.
    const set = {};
    const b = req.body || {};
    if (b.etiqueta !== undefined) set["asignaciones.$.etiqueta"] = String(b.etiqueta).slice(0, 120);
    for (const k of ["nombre", "telefono", "correo", "posicion"]) {
      if (b.responsable && b.responsable[k] !== undefined) set[`asignaciones.$.responsable.${k}`] = String(b.responsable[k]).slice(0, 150);
    }
    // Si lo cambian a mano, deja de llenarse solo desde el organigrama
    if (b.responsable && b.responsable.nombre !== undefined) set["asignaciones.$.nodoOrganigrama"] = "";
    if (b.estado === "en_proceso") set["asignaciones.$.estado"] = "en_proceso"; // reabrir una sección terminada
    const r = await Incidente.updateOne(
      { _id: req.params.id, ...filtroDelegacion(req.usuario), "asignaciones._id": req.params.aid },
      { $set: set, $push: { bitacora: { quien: req.usuario.nombre, accion: "Actualizó responsable / estado de una sección" } } }
    );
    if (!r.matchedCount) return res.status(404).json({ error: "Sección no encontrada." });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.post("/incidentes/:id/asignaciones/:aid/regenerar", async (req, res, next) => {
  try {
    const token = tokenAleatorio(18);
    const r = await Incidente.updateOne(
      { _id: req.params.id, ...filtroDelegacion(req.usuario), "asignaciones._id": req.params.aid },
      { $set: { "asignaciones.$.token": token }, $push: { bitacora: { quien: req.usuario.nombre, accion: "Generó un QR nuevo para una sección (el anterior dejó de servir)" } } }
    );
    if (!r.matchedCount) return res.status(404).json({ error: "Sección no encontrada." });
    res.json({ enlace: enlaceLlenado(req, token) });
  } catch (err) { next(err); }
});

router.delete("/incidentes/:id/asignaciones/:aid", soloAdmin, async (req, res, next) => {
  try {
    const inc = await cargarIncidente(req, res);
    if (!inc) return;
    const a = inc.asignaciones.id(req.params.aid);
    if (!a) return res.status(404).json({ error: "Sección no encontrada." });
    anotar(inc, req, `Quitó la sección ${a.formulario}${a.etiqueta ? " — " + a.etiqueta : ""}`);
    a.deleteOne();
    await inc.save();
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.get("/incidentes/:id/asignaciones/:aid/qr", async (req, res, next) => {
  try {
    const inc = await Incidente.findOne({ _id: req.params.id, ...filtroDelegacion(req.usuario) }, { asignaciones: { $elemMatch: { _id: req.params.aid } } }).lean();
    const a = inc?.asignaciones?.[0];
    if (!a) return res.status(404).json({ error: "Sección no encontrada." });
    const png = await QRCode.toBuffer(enlaceLlenado(req, a.token), { width: 600, margin: 2, errorCorrectionLevel: "M" });
    res.type("png").send(png);
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------- periodo operacional
// Inicia el siguiente periodo: se crean de nuevo los formularios que van por
// periodo (202, 204, 205, 206, 214) con los mismos responsables y su QR
// nuevo. Los del periodo anterior se quedan como están (y si no tenían hora
// de fin, se les pone la hora actual).
router.post("/incidentes/:id/periodo", async (req, res, next) => {
  try {
    const inc = await cargarIncidente(req, res);
    if (!inc) return;
    if (inc.estado !== "activo") return res.status(400).json({ error: "El reporte está cerrado." });
    const anterior = inc.periodoActual || 1;
    const nuevo = anterior + 1;
    const ahora = new Date().toISOString();
    const delAnterior = inc.asignaciones.filter((a) => esPeriodico(a.formulario) && (a.periodo || 1) === anterior);
    for (const a of delAnterior) {
      if (!a.datos?.periodoFin) { a.datos = { ...(a.datos || {}), periodoFin: ahora }; a.markModified("datos"); }
      inc.asignaciones.push({ ...nuevaAsignacion({ formulario: a.formulario, etiqueta: a.etiqueta, responsable: a.responsable, nodoOrganigrama: a.nodoOrganigrama, area: a.area }), periodo: nuevo });
    }
    inc.periodoActual = nuevo;
    anotar(inc, req, `Inició el periodo operacional ${nuevo} (${delAnterior.length} formulario(s) nuevos con su QR)`);
    await inc.save();
    res.json({ periodo: nuevo, creados: delAnterior.length });
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------- imagen del organigrama
// La pantalla dibuja el organigrama tal cual se armó y lo manda aquí; se
// usa en el punto 18 del SCI-201 (Word y pantalla de llenado).
router.post("/incidentes/:id/organigrama-imagen", async (req, res, next) => {
  try {
    const inc = await cargarIncidente(req, res);
    if (!inc) return;
    const img = String(req.body?.imagen || "");
    if (!img.startsWith("data:image/png;base64,")) return res.status(400).json({ error: "Imagen no válida." });
    const buffer = Buffer.from(img.split(",")[1], "base64");
    if (buffer.length > 5 * 1024 * 1024) return res.status(400).json({ error: "La imagen es muy grande." });
    fs.mkdirSync(CARPETA_SCI, { recursive: true });
    const nombre = `org-${inc._id}-${Date.now()}.png`;
    fs.writeFileSync(path.join(CARPETA_SCI, nombre), buffer);
    const anterior = inc.organigramaImagen;
    if (anterior && /^\/uploads\/sci\/org-[\w-]+\.png$/.test(anterior)) fs.promises.unlink(path.join(CARPETA_SCI, path.basename(anterior))).catch(() => {});
    await Incidente.updateOne({ _id: inc._id }, { $set: { organigramaImagen: `/uploads/sci/${nombre}`, organigramaFirma: String(req.body?.firma || "").slice(0, 20000) } });
    res.json({ url: `/uploads/sci/${nombre}` });
  } catch (err) { next(err); }
});

function leerImagenOrganigrama(url) {
  try {
    if (!url || !/^\/uploads\/sci\/org-[\w-]+\.png$/.test(url)) return null;
    const ruta = path.join(CARPETA_SCI, path.basename(url));
    return fs.existsSync(ruta) ? fs.readFileSync(ruta) : null;
  } catch { return null; }
}

// ---------------------------------------------------------------- Word
// Se llena el formato oficial (plantillas/Formularios_SCI_NOM010.docx) tal cual.
router.get("/incidentes/:id/word", async (req, res, next) => {
  try {
    const inc = await Incidente.findOne({ _id: req.params.id, ...filtroDelegacion(req.usuario) }).lean();
    if (!inc) return res.status(404).json({ error: "Reporte no encontrado." });
    let soloAsignacion = null;
    if (req.query.asignacion) {
      soloAsignacion = inc.asignaciones.find((a) => String(a._id) === String(req.query.asignacion));
      if (!soloAsignacion) return res.status(404).json({ error: "Sección no encontrada." });
    }
    const lista = soloAsignacion ? [soloAsignacion] : inc.asignaciones;
    const buffer = await generarWordPlantilla(inc, lista, { obtenerFormulario, organigramaPng: leerImagenOrganigrama(inc.organigramaImagen) });
    const nombre = soloAsignacion ? `${inc.folio}_${soloAsignacion.formulario}.docx` : `${inc.folio}_SCI_completo.docx`;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    res.setHeader("Content-Disposition", `attachment; filename="${nombre}"`);
    res.send(buffer);
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------- padrón de personal (CSV)
// Se sube el Excel guardado como CSV. Se guarda en la base de datos (no en
// el código) y reemplaza al padrón anterior de las delegaciones que trae.
router.post("/personal/importar", soloAdmin, async (req, res, next) => {
  try {
    const texto = String(req.body?.texto || "");
    if (texto.length < 20 || texto.length > 4 * 1024 * 1024) return res.status(400).json({ error: "Archivo vacío o demasiado grande." });
    const { personas, duplicados, avisos } = procesarPadron(texto);
    if (!personas.length) return res.status(400).json({ error: "No se encontró personal en el archivo." });
    const delegaciones = [...new Set(personas.map((p) => p.delegacion))];
    // Se reemplaza solo lo que vino de un padrón de esas delegaciones
    await Catalogo.deleteMany({ tipo: "personal", "datos.origen": "padron", delegacion: { $in: delegaciones } });
    const usadas = new Set();
    const docs = personas.map((p) => {
      let k = "padron-" + claveNombre(p.nombre).replace(/ /g, "-");
      while (usadas.has(k)) k += "-2";
      usadas.add(k);
      return { tipo: "personal", clave: k, texto: p.nombre, delegacion: p.delegacion, datos: { origen: "padron", puesto: p.nivel, nivel: p.nivel, instructor: p.instructor, cursos: p.cursos, disponible: p.disponible, experiencia: p.experiencia, institucion: "Cruz Roja Mexicana" } };
    });
    await Catalogo.deleteMany({ tipo: "personal", clave: { $in: docs.map((d) => d.clave) } });
    await Catalogo.insertMany(docs, { ordered: false });
    const resumen = {};
    for (const p of personas) resumen[p.delegacion] = (resumen[p.delegacion] || 0) + 1;
    res.json({ total: personas.length, duplicados, avisos: avisos.slice(0, 50), porDelegacion: resumen });
  } catch (err) { next(err); }
});
router.get("/personal/padron", soloAdmin, async (req, res, next) => {
  try {
    const filtro = { tipo: "personal", "datos.origen": "padron" };
    if (req.usuario.rol !== "admin") filtro.delegacion = req.usuario.delegacion;
    const lista = await Catalogo.find(filtro).sort({ delegacion: 1, texto: 1 }).limit(5000).lean();
    res.json(lista.map((c) => ({ nombre: c.texto, delegacion: c.delegacion, ...c.datos })));
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------- catálogos (sugerencias)
router.get("/catalogos/:tipo", async (req, res, next) => {
  try {
    const filtro = { tipo: req.params.tipo };
    if (req.query.q) filtro.texto = new RegExp(escaparRegex(String(req.query.q).slice(0, 60)), "i");
    const lista = await Catalogo.find(filtro).sort({ texto: 1 }).limit(30).lean();
    res.json(lista.map((c) => ({ clave: c.clave, texto: c.texto, delegacion: c.delegacion, datos: c.datos })));
  } catch (err) { next(err); }
});

router.get("/catalogos", async (req, res, next) => {
  try {
    const r = await Catalogo.aggregate([{ $group: { _id: "$tipo", n: { $sum: 1 }, ultima: { $max: "$updatedAt" } } }, { $sort: { _id: 1 } }]);
    res.json(r);
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------- configuración de formularios SCI
// Listas de opciones por pregunta. Todos las pueden ver; solo el admin las edita.
router.get("/config-formularios", async (req, res, next) => {
  try {
    const guardadas = await OpcionesCampo.find().lean();
    const porClave = Object.fromEntries(guardadas.map((g) => [g.clave, g]));
    res.json(camposConfigurables().map((c) => ({
      ...c,
      opciones: porClave[c.clave]?.opciones || [],
      ayuda: porClave[c.clave]?.ayuda || "",
      actualizado: porClave[c.clave]?.updatedAt || null,
      actualizadoPor: porClave[c.clave]?.actualizadoPor || "",
    })));
  } catch (err) { next(err); }
});

router.put("/config-formularios/:clave", soloAdmin, async (req, res, next) => {
  try {
    const clave = String(req.params.clave);
    if (!camposConfigurables().some((c) => c.clave === clave)) return res.status(404).json({ error: "Esa pregunta no existe." });
    const vistas = new Set();
    const opciones = (Array.isArray(req.body.opciones) ? req.body.opciones : [])
      .map((o) => String(o || "").trim().slice(0, 500))
      .filter((o) => o && !vistas.has(o.toLowerCase()) && vistas.add(o.toLowerCase()))
      .slice(0, 100);
    const ayuda = String(req.body.ayuda || "").trim().slice(0, 300);
    await OpcionesCampo.updateOne({ clave }, { $set: { opciones, ayuda, actualizadoPor: req.usuario.nombre } }, { upsert: true });
    res.json({ ok: true, opciones, ayuda });
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------- usuarios (solo admin)
router.get("/usuarios", soloAdmin, async (req, res, next) => {
  try {
    const lista = await Usuario.find().select("-passwordHash").sort({ rol: 1, nombre: 1 }).lean();
    res.json(lista);
  } catch (err) { next(err); }
});

router.post("/usuarios", soloAdmin, async (req, res, next) => {
  try {
    const b = req.body || {};
    const usuario = String(b.usuario || "").trim().toLowerCase();
    if (!b.nombre || !usuario || !b.password) return res.status(400).json({ error: "Nombre, usuario y contraseña son obligatorios." });
    if (String(b.password).length < 6) return res.status(400).json({ error: "La contraseña debe tener al menos 6 caracteres." });
    if (!/^[a-z0-9._-]{3,40}$/.test(usuario)) return res.status(400).json({ error: "El usuario solo puede tener letras, números, punto, guion y guion bajo." });
    const rol = b.rol === "admin" ? "admin" : "subadmin";
    const delegacion = String(b.delegacion || "");
    if (rol === "subadmin" && !DELEGACIONES.includes(delegacion)) return res.status(400).json({ error: "Un subadministrador necesita una delegación." });
    if (await Usuario.exists({ usuario })) return res.status(400).json({ error: "Ese usuario ya existe." });
    const u = await Usuario.create({ nombre: String(b.nombre).trim(), usuario, rol, delegacion, passwordHash: await bcrypt.hash(String(b.password), 10) });
    res.status(201).json({ id: u._id });
  } catch (err) { next(err); }
});

router.put("/usuarios/:uid", soloAdmin, async (req, res, next) => {
  try {
    const u = await Usuario.findById(req.params.uid);
    if (!u) return res.status(404).json({ error: "Usuario no encontrado." });
    const b = req.body || {};
    if (b.nombre) u.nombre = String(b.nombre).trim();
    if (b.rol === "admin" || b.rol === "subadmin") u.rol = b.rol;
    if (b.delegacion !== undefined) u.delegacion = String(b.delegacion);
    if (u.rol === "subadmin" && !DELEGACIONES.includes(u.delegacion)) return res.status(400).json({ error: "Un subadministrador necesita una delegación." });
    if (typeof b.activo === "boolean") {
      if (!b.activo && String(u._id) === String(req.usuario._id)) return res.status(400).json({ error: "No puedes desactivarte a ti mismo." });
      u.activo = b.activo;
    }
    if (b.password) {
      if (String(b.password).length < 6) return res.status(400).json({ error: "La contraseña debe tener al menos 6 caracteres." });
      u.passwordHash = await bcrypt.hash(String(b.password), 10);
    }
    await u.save();
    if (!u.activo || b.password) await Sesion.deleteMany({ usuario: u._id, token: { $ne: req.tokenSesion } });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

module.exports = router;
