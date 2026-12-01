(() => {
  if (!SCI.token()) { location.href = "/login.html"; return; }
  const $ = (id) => document.getElementById(id);
  const esc = SCI.esc;
  let YO = SCI.usuario() || {};
  let CONFIG = { formularios: [], delegaciones: [], tiposIncidente: [] };
  let DETALLE = null;          // incidente abierto en el modal
  let refrescoDetalle = null;  // intervalo del modal
  let refrescoActivos = null;
  const ESTADOS = { pendiente: "Pendiente", en_proceso: "En proceso", terminado: "Terminado" };
  // ------------------------------------------------------------------ bienvenida
  // Se dibuja la cruz con el saludo; después la cruz se hace chica y vuela
  // al logo de la barra mientras el fondo se desvanece y entra el menú.
  (function bienvenida() {
    let nombre = "";
    try { nombre = sessionStorage.getItem("sci_bienvenida") || ""; sessionStorage.removeItem("sci_bienvenida"); } catch { /* sin almacenamiento */ }
    const intro = $("intro");
    if (!document.documentElement.classList.contains("con-intro")) { intro.remove(); return; }
    const primer = (YO.nombre || (nombre !== "1" ? nombre : "") || "").split(" ")[0];
    $("introTexto").textContent = primer ? `Bienvenido, ${primer}` : "Bienvenido";
    requestAnimationFrame(() => intro.classList.add("activa"));
    setTimeout(() => {
      const cruz = $("introCruz"), logo = $("barraLogo");
      const a = cruz.getBoundingClientRect(), b = logo.getBoundingClientRect();
      const escala = b.width / a.width;
      const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
      document.body.classList.add("bienvenida");
      intro.classList.add("saliendo");
      cruz.style.transform = `translate(${dx}px, ${dy}px) scale(${escala})`;
    }, 2300);
    setTimeout(() => { document.documentElement.classList.remove("con-intro"); intro.remove(); }, 3150);
    setTimeout(() => document.body.classList.remove("bienvenida"), 4000);
  })();

  // ------------------------------------------------------------------ arranque
  async function iniciar() {
    try {
      YO = await SCI.api("/api/auth/yo");
      CONFIG = await SCI.api("/api/admin/config");
    } catch (e) { return; }
    $("quienNombre").textContent = YO.nombre;
    $("quienRol").textContent = (YO.rol === "admin" ? "Administrador" : "Subadministrador") + (YO.delegacion ? " · " + YO.delegacion : " · Todo el estado");
    if (YO.rol === "admin") document.querySelectorAll(".soloAdmin").forEach((el) => el.classList.remove("oculto"));
    else document.querySelectorAll(".soloAdminInline").forEach((el) => el.classList.add("oculto"));

    const opcDel = CONFIG.delegaciones.map((d) => `<option>${esc(d)}</option>`).join("");
    $("cDelegacion").innerHTML = opcDel;
    if (YO.rol !== "admin") { $("cDelegacion").value = YO.delegacion; $("cDelegacion").disabled = true; }
    else if (YO.delegacion) $("cDelegacion").value = YO.delegacion;
    $("fActivosDel").innerHTML = `<option value="">Todas las delegaciones</option>` + opcDel;
    $("fHistDel").innerHTML = $("fActivosDel").innerHTML;
    $("uDelegacion").innerHTML = `<option value="">(Todo el estado)</option>` + opcDel;
    const opcTipos = CONFIG.tiposIncidente.map((t) => `<option>${esc(t)}</option>`).join("");
    $("cTipo").innerHTML = opcTipos;
    $("gTipo").innerHTML = opcTipos;
    $("detNuevoForm").innerHTML = CONFIG.formularios.map((f) => `<option value="${f.codigo}">${f.codigo} — ${esc(f.titulo)}</option>`).join("");
    $("urlApi").textContent = location.origin + "/api/v1";

    try { await OrgSCI.cargar(); await cargarEstatal(); usarEstatalEnCrear(); } catch (e) { $("crearOrganigrama").innerHTML = `<div class="vacio">${esc(e.message)}</div>`; }
    actualizarContadores();
    const inicial = (location.hash || "#activos").slice(1);
    $("cfgForm").innerHTML = `<option value="">Todos los formularios</option>` + CONFIG.formularios.map((f) => `<option value="${f.codigo}">${f.codigo} — ${esc(f.titulo)}</option>`).join("");
    mostrarVista(["crear", "activos", "historico", "usuarios", "integracion", "configuracion", "organigrama", "personal"].includes(inicial) ? inicial : "activos");
    window.addEventListener("beforeunload", (e) => { if (ESTATAL.cambios) { e.preventDefault(); e.returnValue = ""; } });
  }

  async function actualizarContadores() {
    try {
      const r = await SCI.api("/api/admin/resumen");
      $("cuentaActivos").textContent = r.activos;
      $("cuentaCerrados").textContent = r.cerrados;
    } catch {}
  }

  // ------------------------------------------------------------------ personal (padrón CSV)
  let PADRON = [];
  async function cargarPersonal() {
    try { PADRON = await SCI.api("/api/admin/personal/padron"); } catch (e) { SCI.aviso(e.message); PADRON = []; }
    const dels = [...new Set(PADRON.map((p) => p.delegacion))].sort();
    const sel = $("perDelegacion"), actual = sel.value;
    sel.innerHTML = `<option value="">Todas las delegaciones (${PADRON.length})</option>` + dels.map((d) => `<option ${d === actual ? "selected" : ""}>${esc(d)}</option>`).join("");
    pintarPersonal();
  }
  function pintarPersonal() {
    const q = $("perBuscar").value.trim().toLowerCase(), d = $("perDelegacion").value;
    const lista = PADRON.filter((p) => (!d || p.delegacion === d) && (!q || [p.nombre, p.nivel, (p.cursos || []).join(" ")].join(" ").toLowerCase().includes(q)));
    $("perTabla").innerHTML = PADRON.length
      ? `<tr><th>Nombre</th><th>Delegación</th><th>Nivel</th><th>Cursos</th><th>Instructor</th><th>Disponible 15 días</th></tr>` +
        lista.map((p) => `<tr><td>${esc(p.nombre)}</td><td>${esc(p.delegacion)}</td><td>${esc(p.nivel)}</td><td><small>${esc((p.cursos || []).join(", ")) || "—"}</small></td><td>${esc(p.instructor || "")}</td><td>${esc(p.disponible || "")}</td></tr>`).join("")
      : `<tr><td class="vacio">Todavía no se ha subido el padrón.</td></tr>`;
  }
  $("perBuscar").addEventListener("input", pintarPersonal);
  $("perDelegacion").addEventListener("change", pintarPersonal);
  $("perArchivo").addEventListener("change", async (e) => {
    const archivo = e.target.files[0];
    e.target.value = "";
    if (!archivo) return;
    const buf = await archivo.arrayBuffer();
    // Excel en Windows guarda el CSV con acentos en "Windows-1252"; si no es UTF-8 válido se lee así
    let texto;
    try { texto = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { texto = new TextDecoder("windows-1252").decode(buf); }
    $("perResultado").innerHTML = `<p class="ayuda">Subiendo…</p>`;
    try {
      const r = await SCI.api("/api/admin/personal/importar", { method: "POST", body: { texto } });
      $("perResultado").innerHTML = `<div class="aviso-ok">Se cargaron <b>${r.total}</b> personas: ${Object.entries(r.porDelegacion).map(([k, v]) => `${esc(k)} ${v}`).join(", ")}.${r.duplicados ? ` Se juntaron ${r.duplicados} repetido(s).` : ""}</div>` + (r.avisos.length ? `<ul class="ayuda">${r.avisos.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : "");
      cargarPersonal();
    } catch (ex) { $("perResultado").innerHTML = `<p class="error">${esc(ex.message)}</p>`; }
  });

  // ------------------------------------------------------------------ navegación
  let VISTA_ACTUAL = null;
  const VISTAS_MENU = ["crear", "activos", "historico"]; // tarjetas grandes; las demás son botones del menú secundario
  // Organigrama, Personal, Usuarios, Integraciones y Configuración: solo Administración
  const VISTAS_ADMIN = ["organigrama", "personal", "usuarios", "integracion", "configuracion"];
  function mostrarVista(v) {
    if (VISTAS_ADMIN.includes(v) && YO.rol !== "admin") v = "activos";
    document.querySelectorAll(".vista").forEach((el) => el.classList.toggle("oculto", el.id !== "vista-" + v));
    // Animación corta al cambiar de sección (no en la primera carga)
    const sec = $("vista-" + v);
    if (sec && VISTA_ACTUAL !== null && VISTA_ACTUAL !== v) {
      sec.classList.remove("entrando", "entrando-sec");
      void sec.offsetWidth; // reinicia la animación
      sec.classList.add(VISTAS_MENU.includes(v) ? "entrando" : "entrando-sec");
      const boton = document.querySelector(`[data-vista="${v}"]`);
      if (boton) { boton.classList.remove("tocada"); void boton.offsetWidth; boton.classList.add("tocada"); }
    }
    VISTA_ACTUAL = v;
    document.querySelectorAll("[data-vista]").forEach((el) => el.classList.toggle("activa", el.dataset.vista === v));
    history.replaceState(null, "", "#" + v);
    clearInterval(refrescoActivos);
    if (v === "activos") { cargarActivos(); refrescoActivos = setInterval(cargarActivos, 15000); }
    if (v === "historico") cargarHistorico();
    if (v === "usuarios") cargarUsuarios();
    if (v === "integracion") cargarCatalogos();
    if (v === "configuracion") cargarConfiguracion();
    if (v === "personal") cargarPersonal();
    document.body.classList.toggle("vista-ancha", v === "organigrama" || v === "crear");
    if (v === "organigrama") pintarEstatal();
    else OrgSCI.cerrarPanel();
  }
  document.querySelectorAll("[data-vista]").forEach((b) => b.addEventListener("click", () => mostrarVista(b.dataset.vista)));
  // Cerrar sesión: el logo regresa al centro, se despide y se va al inicio de sesión
  $("btnSalir").addEventListener("click", async () => {
    const cerrar = SCI.api("/api/auth/logout", { method: "POST" }).catch(() => {});
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { await cerrar; SCI.salir(); return; }
    const logo = $("barraLogo").getBoundingClientRect();
    const capa = document.createElement("div");
    capa.className = "salida";
    capa.innerHTML = `<div class="salida-cruz"><i class="v"></i><i class="h"></i></div><p class="salida-texto">Hasta pronto${YO.nombre ? ", " + esc(YO.nombre.split(" ")[0]) : ""}</p><p class="intro-sub salida-sub">Sesión cerrada</p>`;
    document.body.appendChild(capa);
    const cruz = capa.querySelector(".salida-cruz");
    const c = cruz.getBoundingClientRect();
    cruz.style.transform = `translate(${logo.left + logo.width / 2 - (c.left + c.width / 2)}px, ${logo.top + logo.height / 2 - (c.top + c.height / 2)}px) scale(${logo.width / c.width})`;
    $("barraLogo").style.opacity = "0";
    requestAnimationFrame(() => requestAnimationFrame(() => { capa.classList.add("activa"); cruz.style.transform = ""; }));
    try { sessionStorage.setItem("sci_salida", "1"); } catch { /* sin almacenamiento */ }
    const espera = (ms) => new Promise((r) => setTimeout(r, ms));
    await Promise.all([Promise.race([cerrar, espera(2500)]), espera(1700)]); // no se queda esperando si el servidor tarda
    SCI.salir();
  });

  document.addEventListener("click", (e) => {
    const id = e.target.closest("[data-cerrar]")?.dataset.cerrar;
    if (id) cerrarModal(id);
  });
  function abrirModal(id) { $(id).classList.remove("oculto"); document.body.style.overflow = "hidden"; }
  function cerrarModal(id) {
    $(id).classList.add("oculto");
    if (id === "modalDetalle") { clearInterval(refrescoDetalle); DETALLE = null; OrgSCI.cerrarPanel(); }
    if (!document.querySelector(".modal-fondo:not(.oculto)")) document.body.style.overflow = "";
  }

  // ------------------------------------------------------------------ crear (organigrama)
  // El organigrama se arma aquí mismo antes de crear el reporte; de él salen
  // solos los formularios SCI y sus responsables (nombre y teléfono).
  let CREAR_NODOS = [];   // puestos elegidos (ids temporales "t1", "t2"...)
  let CREAR_SEQ = 0;
  let CREAR_STAFF = false; // Staff de Comando: se enciende solo si el incidente lo necesita
  const posDe = (c) => OrgSCI.posicion(c) || { nombre: c, formularios: [], nivel: 9 };
  const puestoDe = (n) => posDe(n.codigo).nombre + (n.etiqueta ? " — " + n.etiqueta : "");

  const accionesCrear = {
    async guardar(info, personas) {
      CREAR_TOCADO = true;
      const p = posDe(info.codigo);
      let nodo = info.nodoId ? CREAR_NODOS.find((n) => n._id === info.nodoId) : null;
      if (!nodo && !p.permiteMultiples) nodo = CREAR_NODOS.find((n) => n.codigo === info.codigo) || null;
      if (!nodo) {
        nodo = { _id: "t" + (++CREAR_SEQ), codigo: info.codigo, padreNodo: info.padreNodo || "", etiqueta: "", personas: [] };
        CREAR_NODOS.push(nodo);
      }
      if (p.permiteMultiples && info.etiqueta) nodo.etiqueta = info.etiqueta;
      nodo.personas = personas.map((x) => ({ nombre: x.nombre, telefono: x.telefono || "", rol: x.rol || "Titular" }));
      // Un puesto único sin persona se quita del organigrama
      if (!nodo.personas.length && !p.permiteMultiples) CREAR_NODOS = CREAR_NODOS.filter((n) => n !== nodo);
      refrescarCrear();
      return { nodoId: CREAR_NODOS.includes(nodo) ? nodo._id : null };
    },
    async quitar(id) {
      const quitar = new Set([id]);
      let cambio = true;
      while (cambio) { cambio = false; for (const n of CREAR_NODOS) if (!quitar.has(n._id) && quitar.has(n.padreNodo)) { quitar.add(n._id); cambio = true; } }
      CREAR_NODOS = CREAR_NODOS.filter((n) => !quitar.has(n._id));
      refrescarCrear();
    },
    async staff(encender) {
      if (!encender) {
        const conStaff = CREAR_NODOS.filter((n) => OrgSCI.esStaff(n.codigo));
        if (conStaff.length && !confirm("Al desactivar el Staff de Comando se quitan las personas que asignaste ahí. ¿Continuar?")) return;
        CREAR_NODOS = CREAR_NODOS.filter((n) => !OrgSCI.esStaff(n.codigo));
      }
      CREAR_STAFF = encender;
      refrescarCrear();
    },
  };
  // ------------------------------------------------------------------ organigrama estatal (Administración)
  // Se edita igual que en "Crear reporte", pero se guarda como el
  // organigrama principal que reciben todos los reportes nuevos.
  const ESTATAL = { nodos: [], seq: 0, staff: false, cargado: false, cambios: false };
  const accionesEstatal = {
    async guardar(info, personas) {
      const p = posDe(info.codigo);
      let nodo = info.nodoId ? ESTATAL.nodos.find((n) => n._id === info.nodoId) : null;
      if (!nodo && !p.permiteMultiples) nodo = ESTATAL.nodos.find((n) => n.codigo === info.codigo) || null;
      if (!nodo) {
        nodo = { _id: "e" + (++ESTATAL.seq), codigo: info.codigo, padreNodo: info.padreNodo || "", etiqueta: "", personas: [] };
        ESTATAL.nodos.push(nodo);
      }
      if (p.permiteMultiples && info.etiqueta) nodo.etiqueta = info.etiqueta;
      nodo.personas = personas.map((x) => ({ nombre: x.nombre, telefono: x.telefono || "", rol: x.rol || "Titular" }));
      if (!nodo.personas.length && !p.permiteMultiples) ESTATAL.nodos = ESTATAL.nodos.filter((n) => n !== nodo);
      ESTATAL.cambios = true;
      pintarEstatal();
      return { nodoId: ESTATAL.nodos.includes(nodo) ? nodo._id : null };
    },
    async quitar(id) {
      const quitar = new Set([id]);
      let cambio = true;
      while (cambio) { cambio = false; for (const n of ESTATAL.nodos) if (!quitar.has(n._id) && quitar.has(n.padreNodo)) { quitar.add(n._id); cambio = true; } }
      ESTATAL.nodos = ESTATAL.nodos.filter((n) => !quitar.has(n._id));
      ESTATAL.cambios = true;
      pintarEstatal();
    },
    async staff(encender) {
      if (!encender) {
        if (ESTATAL.nodos.some((n) => OrgSCI.esStaff(n.codigo)) && !confirm("Al desactivar el Staff de Comando se quitan las personas asignadas ahí. ¿Continuar?")) return;
        ESTATAL.nodos = ESTATAL.nodos.filter((n) => !OrgSCI.esStaff(n.codigo));
      }
      ESTATAL.staff = encender;
      ESTATAL.cambios = true;
      pintarEstatal();
    },
  };
  async function cargarEstatal() {
    try {
      const r = await SCI.api("/api/admin/organigrama-estatal");
      ESTATAL.nodos = r.nodos || [];
      ESTATAL.staff = !!r.staffActivo;
      ESTATAL.seq = ESTATAL.nodos.reduce((m, n) => Math.max(m, Number(String(n._id).replace(/\D/g, "")) || 0), 0);
      ESTATAL.cargado = true;
      ESTATAL.actualizado = r.actualizado;
      ESTATAL.por = r.por;
    } catch { ESTATAL.cargado = true; }
  }
  function pintarEstatal() {
    if (!$("orgEstatal")) return;
    OrgSCI.montar($("orgEstatal"), { modo: "crear", nodos: ESTATAL.nodos, editable: YO.rol === "admin", acciones: accionesEstatal, staffActivo: ESTATAL.staff });
    $("orgEstatalInfo").textContent = (ESTATAL.cambios ? "Hay cambios sin guardar. " : "")
      + (ESTATAL.actualizado ? `Última vez guardado: ${SCI.fecha(ESTATAL.actualizado)}${ESTATAL.por ? " por " + ESTATAL.por : ""}.` : "Todavía no se ha guardado un organigrama estatal.");
  }
  $("btnGuardarEstatal").addEventListener("click", async () => {
    const b = $("btnGuardarEstatal");
    b.disabled = true;
    try {
      const r = await SCI.api("/api/admin/organigrama-estatal", { method: "PUT", body: { nodos: ESTATAL.nodos, staffActivo: ESTATAL.staff } });
      ESTATAL.cambios = false;
      ESTATAL.actualizado = r.actualizado;
      ESTATAL.por = YO.nombre;
      pintarEstatal();
      // El siguiente reporte nuevo ya sale con este organigrama
      if (!CREAR_TOCADO) usarEstatalEnCrear();
      SCI.aviso("Organigrama estatal guardado. Los reportes nuevos empezarán con él.");
    } catch (ex) { SCI.aviso(ex.message); }
    b.disabled = false;
  });
  // "Crear reporte" empieza con una copia del organigrama estatal (con ids temporales nuevos)
  let CREAR_TOCADO = false;
  function usarEstatalEnCrear() {
    const nuevos = {};
    for (const n of ESTATAL.nodos) nuevos[n._id] = "t" + (++CREAR_SEQ);
    CREAR_NODOS = ESTATAL.nodos.map((n) => ({
      _id: nuevos[n._id], codigo: n.codigo, etiqueta: n.etiqueta || "",
      padreNodo: n.padreNodo && nuevos[n.padreNodo] ? nuevos[n.padreNodo] : (n.padreNodo && String(n.padreNodo).startsWith("pos:") ? n.padreNodo : ""),
      personas: (n.personas || []).map((p) => ({ ...p })),
    }));
    CREAR_STAFF = ESTATAL.staff;
    CREAR_TOCADO = false;
    refrescarCrear();
  }

  function refrescarCrear() {
    OrgSCI.montar($("crearOrganigrama"), { modo: "crear", nodos: CREAR_NODOS, editable: true, acciones: accionesCrear, staffActivo: CREAR_STAFF });
    pintarSeccionesCrear();
  }

  // Formularios por área (NOM-010): cada sección lleva sus formularios una
  // sola vez; el responsable sale del organigrama.
  const CLASE_AREA = { "Mando": "c-mando", "Operaciones": "c-ops", "Planificación": "c-plan", "Logística": "c-log", "Administración y Finanzas": "c-fin" };
  // Los formularios y sus responsables salen directo del organigrama: cada
  // área lleva sus formularios (los 3 obligatorios siempre van).
  function asignacionesCrear() {
    const lista = [];
    for (const it of OrgSCI.planFormularios(CREAR_NODOS)) {
      const f = CONFIG.formularios.find((x) => x.codigo === it.formulario);
      if (!f || !(it.activa || it.obligatorio)) continue;
      const persona = it.nodo ? OrgSCI.personaActual(it.nodo) : null;
      lista.push({
        formulario: f.codigo,
        etiqueta: f.multiple ? it.area : "",
        area: it.area,
        responsable: { nombre: persona?.nombre || "", telefono: persona?.telefono || "", posicion: it.nodo ? puestoDe(it.nodo) : "" },
        nodoTemp: it.nodo ? it.nodo._id : "",
      });
    }
    return lista;
  }
  function pintarSeccionesCrear() {
    const lista = asignacionesCrear();
    const sinNombre = lista.filter((a) => !a.responsable.nombre).map((a) => a.formulario);
    $("resumenCrear").innerHTML = `Se generarán ${lista.length} formularios con su QR: ${lista.map((a) => esc(a.formulario)).join(", ")}.`
      + (sinNombre.length ? ` <b>Sin responsable todavía:</b> ${[...new Set(sinNombre)].map(esc).join(", ")} (asigna al Comandante del Incidente o al puesto del área).` : "");
  }

  $("formCrear").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("errorCrear").textContent = "";
    const asignaciones = asignacionesCrear();
    const btn = $("btnCrear");
    btn.disabled = true; btn.textContent = "Creando…";
    try {
      const r = await SCI.api("/api/admin/incidentes", {
        method: "POST",
        body: {
          nombre: $("cNombre").value, tipo: $("cTipo").value, delegacion: $("cDelegacion").value,
          lugar: $("cLugar").value, descripcion: $("cDescripcion").value, prioridad: $("cPrioridad").value, asignaciones,
          staffActivo: CREAR_STAFF,
          organigrama: CREAR_NODOS.map((n) => ({ id: n._id, codigo: n.codigo, etiqueta: n.etiqueta, padreNodo: n.padreNodo, personas: n.personas })),
        },
      });
      $("formCrear").reset();
      if (YO.rol !== "admin") $("cDelegacion").value = YO.delegacion;
      // Imagen del organigrama tal cual se formó (para el SCI-201, punto 18)
      try { await subirImagenOrg(r.id, nodosParaImagen(CREAR_NODOS), CREAR_STAFF); } catch { /* se vuelve a intentar al abrir el reporte */ }
      CREAR_NODOS = []; CREAR_STAFF = false;
      usarEstatalEnCrear(); // el siguiente reporte vuelve a empezar con el organigrama estatal
      OrgSCI.cerrarPanel($("crearOrganigrama"));
      refrescarCrear();
      SCI.aviso(`Reporte ${r.folio} creado. Ya puedes mandar los QR.`);
      actualizarContadores();
      mostrarVista("activos");
      abrirDetalle(r.id, "secciones");
    } catch (ex) {
      $("errorCrear").textContent = ex.message;
    } finally {
      btn.disabled = false; btn.textContent = "Crear reporte y generar QR";
    }
  });

  // ------------------------------------------------------------------ listas
  function tarjetaIncidente(i) {
    const t = i.triage || {};
    return `
      <article class="inc-tarjeta ${i.estado}" data-id="${i.id}">
        <div>
          <div class="inc-meta"><b style="color:var(--rojo)">${esc(i.folio)}</b><span>${esc(i.delegacion)}</span><span>${esc(i.tipo || "")}</span><span>${SCI.fecha(i.inicio)}</span></div>
          <h3>${esc(i.nombre)}</h3>
          <div class="inc-meta">${i.lugar ? esc(i.lugar) : ""} <span>Creó: ${esc(i.creadoPorNombre || "—")}</span></div>
        </div>
        <div class="inc-lado">
          <div><span class="etiqueta e-${i.estado}">${i.estado === "activo" ? "ACTIVO" : "CERRADO"}</span> <span class="etiqueta p-${esc(i.prioridad)}">${esc(i.prioridad)}</span></div>
          <div style="font-size:.82rem">${i.seccionesTerminadas}/${i.totalSecciones} secciones · ${i.avance}%</div>
          <div class="barra-avance" style="width:160px"><i style="width:${i.avance}%"></i></div>
          ${i.victimas ? `<div class="triage-mini">${["Rojo", "Amarillo", "Verde", "Negro"].map((c) => `<span class="t-${c}" title="${c}">${t[c] || 0}</span>`).join("")}</div>` : ""}
        </div>
      </article>`;
  }

  async function cargarActivos() {
    const p = new URLSearchParams({ estado: "activo" });
    if ($("fActivosQ").value) p.set("q", $("fActivosQ").value);
    if ($("fActivosDel").value) p.set("delegacion", $("fActivosDel").value);
    try {
      const lista = await SCI.api("/api/admin/incidentes?" + p);
      $("listaActivos").innerHTML = lista.length ? lista.map(tarjetaIncidente).join("") : `<div class="vacio">No hay reportes activos.</div>`;
      $("cuentaActivos").textContent = lista.length;
    } catch (e) { $("listaActivos").innerHTML = `<div class="vacio">${esc(e.message)}</div>`; }
  }
  async function cargarHistorico() {
    const p = new URLSearchParams();
    if ($("fHistEstado").value) p.set("estado", $("fHistEstado").value);
    if ($("fHistQ").value) p.set("q", $("fHistQ").value);
    if ($("fHistDel").value) p.set("delegacion", $("fHistDel").value);
    if ($("fHistDesde").value) p.set("desde", $("fHistDesde").value);
    if ($("fHistHasta").value) p.set("hasta", $("fHistHasta").value);
    try {
      const lista = await SCI.api("/api/admin/incidentes?" + p);
      $("listaHistorico").innerHTML = lista.length ? lista.map(tarjetaIncidente).join("") : `<div class="vacio">No hay reportes con esos filtros.</div>`;
    } catch (e) { $("listaHistorico").innerHTML = `<div class="vacio">${esc(e.message)}</div>`; }
  }
  let temporizador;
  const conPausa = (fn) => () => { clearTimeout(temporizador); temporizador = setTimeout(fn, 300); };
  $("fActivosQ").addEventListener("input", conPausa(cargarActivos));
  $("fActivosDel").addEventListener("change", cargarActivos);
  ["fHistQ"].forEach((id) => $(id).addEventListener("input", conPausa(cargarHistorico)));
  ["fHistDel", "fHistEstado", "fHistDesde", "fHistHasta"].forEach((id) => $(id).addEventListener("change", cargarHistorico));
  ["listaActivos", "listaHistorico"].forEach((id) => $(id).addEventListener("click", (e) => {
    const t = e.target.closest(".inc-tarjeta");
    if (t) abrirDetalle(t.dataset.id);
  }));

  // ------------------------------------------------------------------ imagen del organigrama
  // Los nodos de "crear" usan ids temporales; se pasan tal cual (solo sirven para dibujar).
  const nodosParaImagen = (lista) => lista.map((n) => ({ ...n, _id: String(n._id) }));
  async function subirImagenOrg(id, nodos, staffActivo) {
    await OrgSCI.cargar();
    const imagen = OrgSCI.imagenOrganigrama(nodos, staffActivo);
    const firma = OrgSCI.firmaOrganigrama(nodos, staffActivo);
    await SCI.api(`/api/admin/incidentes/${id}/organigrama-imagen`, { method: "POST", body: { imagen, firma } });
    return firma;
  }
  const staffDe = (d) => (d.staffActivo === undefined || d.staffActivo === null ? (d.organigrama || []).some((n) => OrgSCI.esStaff(n.codigo)) : !!d.staffActivo);
  // Antes de descargar el Word (o si cambió el organigrama) se actualiza la imagen
  async function asegurarImagenOrg(d = DETALLE) {
    if (!d || !d.organigrama) return;
    await OrgSCI.cargar();
    const staff = staffDe(d);
    const firma = OrgSCI.firmaOrganigrama(d.organigrama, staff);
    if (firma === d.organigramaFirma && d.organigramaImagen) return;
    await subirImagenOrg(d.id, d.organigrama, staff);
    d.organigramaFirma = firma;
  }

  // ------------------------------------------------------------------ detalle
  let ORG_PINTADO = "";
  // Cambios al organigrama de un reporte ya creado (se guardan en el servidor)
  const accionesIncidente = {
    async guardar(info, personas) {
      const base = `/api/admin/incidentes/${DETALLE.id}/organigrama`;
      const body = { personas, crearBitacora: true, ...(info.etiqueta ? { etiqueta: info.etiqueta } : {}) };
      const r = info.nodoId
        ? await SCI.api(`${base}/${info.nodoId}`, { method: "PUT", body })
        : await SCI.api(base, { method: "POST", body: { ...body, codigo: info.codigo, padreNodo: info.padreNodo || "" } });
      if (r.formularios && r.formularios.length) SCI.aviso(`Formularios a su nombre: ${r.formularios.join(", ")}`, 4000);
      await refrescarDetalle(false);
      return { nodoId: r.nodo && r.nodo._id };
    },
    async quitar(id) {
      await SCI.api(`/api/admin/incidentes/${DETALLE.id}/organigrama/${id}`, { method: "DELETE" });
      await refrescarDetalle(false);
    },
    async staff(encender) {
      if (!encender && (DETALLE.organigrama || []).some((n) => OrgSCI.esStaff(n.codigo)) && !confirm("Al desactivar el Staff de Comando se quitan las personas asignadas ahí. ¿Continuar?")) return;
      await SCI.api(`/api/admin/incidentes/${DETALLE.id}`, { method: "PUT", body: { staffActivo: encender } });
      await refrescarDetalle(false);
    },
  };
  async function abrirDetalle(id, pestana = "secciones") {
    DETALLE = { id };
    ORG_PINTADO = "";
    document.querySelectorAll("#detPestanas button").forEach((b) => b.classList.toggle("activa", b.dataset.pest === pestana));
    document.querySelectorAll("[data-pestana]").forEach((p) => p.classList.toggle("oculto", p.dataset.pestana !== pestana));
    abrirModal("modalDetalle");
    await refrescarDetalle(true);
    clearInterval(refrescoDetalle);
    refrescoDetalle = setInterval(() => refrescarDetalle(false), 10000);
  }

  async function refrescarDetalle(llenarDatosGen) {
    if (!DETALLE) return;
    let d;
    try { d = await SCI.api(`/api/admin/incidentes/${DETALLE.id}`); } catch (e) { SCI.aviso(e.message); return; }
    if (!DETALLE || DETALLE.id !== String(d.id)) return;
    DETALLE = { ...d, id: String(d.id) };
    const activo = d.estado === "activo";
    // Organigrama: solo se vuelve a dibujar si cambió algo
    const firmaOrg = JSON.stringify([d.organigrama, d.staffActivo, d.asignaciones.map((a) => [a.id, a.nodoOrganigrama, a.estado, a.avance]), activo]);
    if (firmaOrg !== ORG_PINTADO) {
      try {
        await OrgSCI.cargar();
        OrgSCI.montar($("detOrganigrama"), { modo: "incidente", nodos: d.organigrama || [], editable: activo, acciones: accionesIncidente, staffActivo: staffDe(d) });
        ORG_PINTADO = firmaOrg;
        if (activo) asegurarImagenOrg(DETALLE).catch(() => {});
      } catch (e) { $("detOrganigrama").innerHTML = `<div class="vacio">${esc(e.message)}</div>`; }
    }
    $("detFolio").textContent = `${d.folio} · ${d.delegacion}`;
    $("detNombre").textContent = d.nombre;
    $("detMeta").innerHTML = `<span class="etiqueta e-${d.estado}">${activo ? "ACTIVO" : "CERRADO"}</span><span class="etiqueta p-${esc(d.prioridad)}">${esc(d.prioridad)}</span><span>${esc(d.tipo || "")}</span>${d.lugar ? `<span>${esc(d.lugar)}</span>` : ""}`;
    const t = d.triage || {};
    $("detResumen").innerHTML = `
      <div class="dato"><small>Avance general</small><b>${d.avance}%</b><div class="barra-avance" style="margin-top:6px"><i style="width:${d.avance}%"></i></div></div>
      <div class="dato"><small>Secciones terminadas</small><b>${d.seccionesTerminadas} de ${d.totalSecciones}</b></div>
      <div class="dato"><small>Víctimas (triage)</small><b>${d.victimas}</b> <span class="triage-mini" style="display:inline-flex">${["Rojo", "Amarillo", "Verde", "Negro"].map((c) => `<span class="t-${c}">${t[c] || 0}</span>`).join("")}</span></div>
      <div class="dato"><small>${activo ? "Inicio" : "Cerrado"}</small><b>${SCI.fecha(activo ? d.inicio : d.cierre)}</b></div>`;

    $("detTablaSecciones").innerHTML = `
      <tr><th>Formulario</th><th>Responsable</th><th>Estado</th><th>Avance</th><th>Última actividad</th><th>Acciones</th></tr>
      ${d.asignaciones.map((a) => `
        <tr data-aid="${a.id}">
          <td><b style="color:var(--rojo)">${a.formulario}</b> ${esc(a.titulo)}${a.periodico ? ` <span class="etiqueta e-periodo">Periodo ${a.periodo}</span>` : ""}${a.etiqueta ? `<br><small class="ayuda">${esc(a.etiqueta)}</small>` : ""}</td>
          <td>${a.responsable?.nombre ? esc(a.responsable.nombre) : `<span class="ayuda">Sin asignar</span>`}${a.responsable?.telefono ? `<br><small class="ayuda">${esc(a.responsable.telefono)}</small>` : ""}</td>
          <td><span class="etiqueta e-${a.estado}">${ESTADOS[a.estado]}</span>${a.abiertoPrimeraVez ? "" : `<br><small class="ayuda">QR sin abrir</small>`}</td>
          <td style="min-width:110px">${a.estado === "terminado" ? 100 : a.avance}%<div class="barra-avance"><i style="width:${a.estado === "terminado" ? 100 : a.avance}%"></i></div></td>
          <td><small>${SCI.hace(a.actualizado)}</small></td>
          <td><div class="acciones">
            <button class="btn btn-oscuro btn-chico" data-acc="qr">QR</button>
            <button class="btn btn-borde btn-chico" data-acc="resp">Responsable</button>
            <button class="btn btn-borde btn-chico" data-acc="word">Word</button>
            ${a.estado === "terminado" && activo ? `<button class="btn btn-borde btn-chico" data-acc="reabrirSec">Reabrir</button>` : ""}
            ${activo ? `<button class="btn btn-borde btn-chico" data-acc="regenerar" title="El QR anterior deja de funcionar">QR nuevo</button>` : ""}
            ${YO.rol === "admin" ? `<button class="btn btn-peligro btn-chico" data-acc="quitar">Quitar</button>` : ""}
          </div></td>
        </tr>`).join("")}`;

    $("detTablaVictimas").innerHTML = d.victimasLista.length
      ? `<tr><th>Triage</th><th>Nombre</th><th>Sexo</th><th>Edad</th><th>Traslado</th><th>Trasladado por</th><th>Fecha/hora</th><th>Origen</th></tr>` +
        d.victimasLista.map((v) => `<tr><td><span class="etiqueta t-${esc(v.triage)}" style="color:#fff">${esc(v.triage || "—")}</span></td><td>${esc(v.nombre)}</td><td>${esc(v.sexo)}</td><td>${esc(v.edad)}</td><td>${esc(v.lugarTraslado)}</td><td>${esc(v.trasladadoPor)}</td><td>${SCI.fecha(v.fechaHora)}</td><td><small>${esc(v.origen)}</small></td></tr>`).join("")
      : `<tr><td class="vacio">Todavía no llegan víctimas desde la app de triage. Cuando los paramédicos las registren con el folio <b>${esc(d.folio)}</b> aparecerán aquí y en el SCI-207.</td></tr>`;

    $("detTablaBitacora").innerHTML = `<tr><th>Fecha</th><th>Quién</th><th>Acción</th></tr>` +
      d.bitacora.map((b) => `<tr><td><small>${SCI.fecha(b.fecha)}</small></td><td>${esc(b.quien)}</td><td>${esc(b.accion)}</td></tr>`).join("");

    $("btnCerrarInc").classList.toggle("oculto", !activo);
    $("btnPeriodo").classList.toggle("oculto", !activo);
    $("btnPeriodo").textContent = `Iniciar periodo operacional ${(d.periodoActual || 1) + 1}`;
    $("btnReabrir").classList.toggle("oculto", activo || YO.rol !== "admin");
    $("detAgregarCaja").classList.toggle("oculto", !activo);
    if (llenarDatosGen) {
      $("gNombre").value = d.nombre; $("gPrioridad").value = d.prioridad; $("gTipo").value = d.tipo || CONFIG.tiposIncidente[0];
      $("gLugar").value = d.lugar || ""; $("gDescripcion").value = d.descripcion || "";
    }
  }

  $("detPestanas").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-pest]");
    if (!b) return;
    document.querySelectorAll("#detPestanas button").forEach((x) => x.classList.toggle("activa", x === b));
    document.querySelectorAll("[data-pestana]").forEach((p) => p.classList.toggle("oculto", p.dataset.pestana !== b.dataset.pest));
  });

  $("detTablaSecciones").addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-acc]");
    if (!b) return;
    const aid = b.closest("tr").dataset.aid;
    const a = DETALLE.asignaciones.find((x) => String(x.id) === aid);
    const base = `/api/admin/incidentes/${DETALLE.id}/asignaciones/${aid}`;
    try {
      if (b.dataset.acc === "qr") mostrarQR(a);
      if (b.dataset.acc === "resp") abrirResponsable(a);
      if (b.dataset.acc === "word") { try { await asegurarImagenOrg(); } catch { /* sale con la última imagen */ } }
      if (b.dataset.acc === "word") await SCI.descargar(`/api/admin/incidentes/${DETALLE.id}/word?asignacion=${aid}`, `${DETALLE.folio}_${a.formulario}.docx`);
      if (b.dataset.acc === "reabrirSec") { await SCI.api(base, { method: "PUT", body: { estado: "en_proceso" } }); SCI.aviso("Sección reabierta: el responsable ya puede editarla."); refrescarDetalle(); }
      if (b.dataset.acc === "regenerar") {
        if (!confirm("Se generará un QR nuevo y el anterior dejará de funcionar. ¿Continuar?")) return;
        await SCI.api(base + "/regenerar", { method: "POST" });
        await refrescarDetalle();
        mostrarQR(DETALLE.asignaciones.find((x) => String(x.id) === aid));
      }
      if (b.dataset.acc === "quitar") {
        if (!confirm(`¿Quitar ${a.formulario}${a.etiqueta ? " (" + a.etiqueta + ")" : ""} y todo lo que se haya llenado en ella?`)) return;
        await SCI.api(base, { method: "DELETE" });
        refrescarDetalle();
      }
    } catch (ex) { SCI.aviso(ex.message); }
  });

  function mostrarQR(a) {
    $("qrFolio").textContent = `${DETALLE.folio} · ${DETALLE.nombre}`;
    $("qrTitulo").textContent = `${a.formulario} — ${a.titulo}${a.etiqueta ? " (" + a.etiqueta + ")" : ""}`;
    const urlQR = `/api/admin/incidentes/${DETALLE.id}/asignaciones/${a.id}/qr?token=${encodeURIComponent(SCI.token())}&v=${Date.now()}`;
    $("qrImg").src = urlQR;
    $("qrDescargar").href = urlQR;
    $("qrDescargar").download = `QR_${DETALLE.folio}_${a.formulario}${a.etiqueta ? "_" + a.etiqueta.replace(/\W+/g, "") : ""}.png`;
    $("qrEnlace").value = a.enlace;
    $("qrAbrir").href = a.enlace + "&vista=admin"; // revisar sin marcar la hora de apertura
    $("qrResp").textContent = a.responsable?.nombre ? `Responsable: ${a.responsable.nombre}` : "Sin responsable asignado todavía";
    const msj = `*SISTEMA DE COMANDO DE INCIDENTES — Cruz Roja*\nIncidente: ${DETALLE.nombre} (${DETALLE.folio})\nTe toca llenar: *${a.formulario} — ${a.titulo}*${a.etiqueta ? " (" + a.etiqueta + ")" : ""}\nAbre este enlace: ${a.enlace}`;
    let tel = String(a.responsable?.telefono || "").replace(/\D/g, "");
    if (tel.length === 10) tel = "52" + tel;
    $("qrWhats").href = `https://wa.me/${tel}?text=${encodeURIComponent(msj)}`;
    abrirModal("modalQR");
  }
  $("btnCopiar").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($("qrEnlace").value); SCI.aviso("Enlace copiado."); }
    catch { $("qrEnlace").select(); document.execCommand("copy"); SCI.aviso("Enlace copiado."); }
  });

  let RESP_ACTUAL = null;
  function abrirResponsable(a) {
    RESP_ACTUAL = a;
    $("respTitulo").textContent = `${a.formulario} — ${a.titulo}`;
    $("rEtiqueta").value = a.etiqueta || "";
    $("rNombre").value = a.responsable?.nombre || "";
    $("rPosicion").value = a.responsable?.posicion || "";
    $("rTelefono").value = a.responsable?.telefono || "";
    $("rCorreo").value = a.responsable?.correo || "";
    abrirModal("modalResp");
  }
  $("formResp").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await SCI.api(`/api/admin/incidentes/${DETALLE.id}/asignaciones/${RESP_ACTUAL.id}`, {
        method: "PUT",
        body: { etiqueta: $("rEtiqueta").value, responsable: { nombre: $("rNombre").value, posicion: $("rPosicion").value, telefono: $("rTelefono").value, correo: $("rCorreo").value } },
      });
      cerrarModal("modalResp");
      SCI.aviso("Responsable guardado.");
      refrescarDetalle();
    } catch (ex) { SCI.aviso(ex.message); }
  });

  $("btnAgregarSeccion").addEventListener("click", async () => {
    try {
      await SCI.api(`/api/admin/incidentes/${DETALLE.id}/asignaciones`, { method: "POST", body: { formulario: $("detNuevoForm").value, etiqueta: $("detNuevoEtiqueta").value } });
      $("detNuevoEtiqueta").value = "";
      SCI.aviso("Sección agregada. Ya tiene su QR.");
      refrescarDetalle();
    } catch (ex) { SCI.aviso(ex.message); }
  });

  $("formDatosGen").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await SCI.api(`/api/admin/incidentes/${DETALLE.id}`, { method: "PUT", body: { nombre: $("gNombre").value, prioridad: $("gPrioridad").value, tipo: $("gTipo").value, lugar: $("gLugar").value, descripcion: $("gDescripcion").value } });
      SCI.aviso("Datos guardados.");
      refrescarDetalle(true);
    } catch (ex) { SCI.aviso(ex.message); }
  });

  $("btnWordCompleto").addEventListener("click", async () => {
    const b = $("btnWordCompleto");
    b.disabled = true; b.textContent = "Generando…";
    try { try { await asegurarImagenOrg(); } catch { /* sale con la última imagen */ } await SCI.descargar(`/api/admin/incidentes/${DETALLE.id}/word`, `${DETALLE.folio}_SCI_completo.docx`); }
    catch (ex) { SCI.aviso(ex.message); }
    finally { b.disabled = false; b.textContent = "Descargar Word completo"; }
  });
  $("btnPeriodo").addEventListener("click", async () => {
    const n = (DETALLE.periodoActual || 1) + 1;
    if (!confirm(`Se iniciará el periodo operacional ${n}.\n\nSe crean de nuevo el SCI-202, 204, 205, 206 y 214 con los mismos responsables y QR nuevos. Lo del periodo ${n - 1} se queda guardado.\n\n¿Continuar?`)) return;
    try {
      const r = await SCI.api(`/api/admin/incidentes/${DETALLE.id}/periodo`, { method: "POST" });
      SCI.aviso(`Periodo operacional ${r.periodo} iniciado: ${r.creados} formulario(s) nuevos. Manda los QR nuevos.`, 5000);
      refrescarDetalle();
    } catch (ex) { SCI.aviso(ex.message); }
  });
  $("btnCerrarInc").addEventListener("click", async () => {
    const pend = DETALLE.asignaciones.filter((a) => a.estado !== "terminado").length;
    if (!confirm(pend ? `Hay ${pend} sección(es) sin terminar. Al cerrar, los QR quedan solo de lectura. ¿Cerrar el reporte de todas formas?` : "¿Cerrar el reporte? Los QR quedarán solo de lectura y pasará al histórico.")) return;
    try { await SCI.api(`/api/admin/incidentes/${DETALLE.id}/cerrar`, { method: "POST" }); SCI.aviso("Reporte cerrado y enviado al histórico."); refrescarDetalle(); cargarActivos(); actualizarContadores(); }
    catch (ex) { SCI.aviso(ex.message); }
  });
  $("btnReabrir").addEventListener("click", async () => {
    try { await SCI.api(`/api/admin/incidentes/${DETALLE.id}/reabrir`, { method: "POST" }); SCI.aviso("Reporte reabierto."); refrescarDetalle(); actualizarContadores(); }
    catch (ex) { SCI.aviso(ex.message); }
  });
  $("btnBorrarInc").addEventListener("click", async () => {
    const folio = prompt(`Esto borra el reporte para siempre.\nEscribe el folio ${DETALLE.folio} para confirmar:`);
    if (!folio) return;
    try {
      await SCI.api(`/api/admin/incidentes/${DETALLE.id}`, { method: "DELETE", body: { confirmar: folio.trim() } });
      cerrarModal("modalDetalle"); SCI.aviso("Reporte borrado."); cargarActivos(); cargarHistorico(); actualizarContadores();
    } catch (ex) { SCI.aviso(ex.message); }
  });

  // ------------------------------------------------------------------ usuarios
  async function cargarUsuarios() {
    try {
      const lista = await SCI.api("/api/admin/usuarios");
      $("tablaUsuarios").innerHTML = `<tr><th>Nombre</th><th>Usuario</th><th>Rol</th><th>Delegación</th><th>Último acceso</th><th>Estado</th><th>Acciones</th></tr>` +
        lista.map((u) => `
          <tr data-uid="${u._id}">
            <td>${esc(u.nombre)}</td><td>${esc(u.usuario)}</td>
            <td>${u.rol === "admin" ? "Administrador" : "Subadministrador"}</td>
            <td>${esc(u.delegacion || "Todo el estado")}</td>
            <td><small>${SCI.fecha(u.ultimoAcceso)}</small></td>
            <td><span class="etiqueta ${u.activo ? "e-terminado" : "e-cerrado"}">${u.activo ? "Activo" : "Inactivo"}</span></td>
            <td><div class="acciones">
              <button class="btn btn-borde btn-chico" data-u="pass">Cambiar contraseña</button>
              <button class="btn btn-borde btn-chico" data-u="activo" data-valor="${!u.activo}">${u.activo ? "Desactivar" : "Activar"}</button>
            </div></td>
          </tr>`).join("");
    } catch (e) { $("tablaUsuarios").innerHTML = `<tr><td>${esc(e.message)}</td></tr>`; }
  }
  $("formUsuario").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("errorUsuario").textContent = "";
    try {
      await SCI.api("/api/admin/usuarios", { method: "POST", body: { nombre: $("uNombre").value, usuario: $("uUsuario").value, password: $("uPassword").value, rol: $("uRol").value, delegacion: $("uDelegacion").value } });
      $("formUsuario").reset();
      SCI.aviso("Usuario agregado.");
      cargarUsuarios();
    } catch (ex) { $("errorUsuario").textContent = ex.message; }
  });
  $("tablaUsuarios").addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-u]");
    if (!b) return;
    const uid = b.closest("tr").dataset.uid;
    try {
      if (b.dataset.u === "pass") {
        const p = prompt("Nueva contraseña (mínimo 6 caracteres):");
        if (!p) return;
        await SCI.api(`/api/admin/usuarios/${uid}`, { method: "PUT", body: { password: p } });
        SCI.aviso("Contraseña cambiada.");
      }
      if (b.dataset.u === "activo") {
        await SCI.api(`/api/admin/usuarios/${uid}`, { method: "PUT", body: { activo: b.dataset.valor === "true" } });
        cargarUsuarios();
      }
    } catch (ex) { SCI.aviso(ex.message); }
  });

  async function cargarCatalogos() {
    try {
      const lista = await SCI.api("/api/admin/catalogos");
      $("tablaCatalogos").innerHTML = lista.length
        ? `<tr><th>Catálogo</th><th>Registros</th><th>Última sincronización</th></tr>` + lista.map((c) => `<tr><td>${esc(c._id)}</td><td>${c.n}</td><td>${SCI.fecha(c.ultima)}</td></tr>`).join("")
        : `<tr><td class="vacio">Aún no se ha sincronizado nada desde SQL Server. Sigue los pasos de <b>integracion/sqlserver/LEEME.md</b>.</td></tr>`;
    } catch (e) { $("tablaCatalogos").innerHTML = `<tr><td>${esc(e.message)}</td></tr>`; }
  }

  // ------------------------------------------------------------------ configuración de formularios SCI
  let CFG = [];            // preguntas con sus opciones (como están en el servidor)
  const CFG_EDIT = {};     // cambios sin guardar por clave
  async function cargarConfiguracion() {
    try {
      CFG = await SCI.api("/api/admin/config-formularios");
      pintarConfiguracion();
    } catch (e) { $("cfgLista").innerHTML = `<div class="vacio">${esc(e.message)}</div>`; }
  }
  function estadoCfg(clave) {
    if (!CFG_EDIT[clave]) {
      const c = CFG.find((x) => x.clave === clave);
      CFG_EDIT[clave] = { opciones: [...(c.opciones || [])], ayuda: c.ayuda || "", sucio: false };
    }
    return CFG_EDIT[clave];
  }
  function tarjetaCfg(c) {
    const e = estadoCfg(c.clave);
    const k = esc(c.clave);
    return `
      <article class="cfg-tarjeta ${e.sucio ? "sucia" : ""}" data-clave="${k}">
        <div class="cfg-cab">
          <div><span class="codigo">${c.formulario}</span> <b>${esc(c.etiqueta)}</b>
            <div class="ayuda">${c.tipo === "area" ? "Respuesta de varias líneas: al tocar una opción se agrega como renglón" : "Respuesta corta: al tocar una opción se pone como respuesta"}${c.enTabla ? " · columna de tabla" : ""}</div></div>
          <span class="etiqueta ${e.opciones.length ? "e-terminado" : "e-pendiente"}">${e.opciones.length} opción(es)</span>
        </div>
        <ol class="cfg-opciones">
          ${e.opciones.map((o, i) => `
            <li>
              <input type="text" value="${esc(o)}" data-cfg-op="${i}" maxlength="500">
              <button type="button" class="btn btn-borde btn-chico" data-cfg-subir="${i}" ${i === 0 ? "disabled" : ""} title="Subir">↑</button>
              <button type="button" class="btn btn-borde btn-chico" data-cfg-bajar="${i}" ${i === e.opciones.length - 1 ? "disabled" : ""} title="Bajar">↓</button>
              <button type="button" class="btn btn-peligro btn-chico" data-cfg-quitar="${i}" title="Quitar">✕</button>
            </li>`).join("")}
        </ol>
        <div class="cfg-agregar">
          <input type="text" data-cfg-nueva placeholder="Escribe una opción nueva y presiona Agregar" maxlength="500">
          <button type="button" class="btn btn-oscuro btn-chico" data-cfg-agregar>+ Agregar</button>
        </div>
        <label class="campo" style="margin:10px 0 0"><span style="font-weight:600;font-size:.8rem">Instrucción para quien llena (opcional)</span>
          <input type="text" data-cfg-ayuda value="${esc(e.ayuda)}" maxlength="300" placeholder="Ej. Elige todas las que apliquen y agrega detalles"></label>
        <div class="cfg-pie">
          <small class="ayuda">${c.actualizado ? `Última edición: ${esc(c.actualizadoPor)} · ${SCI.fecha(c.actualizado)}` : "Sin configurar"}</small>
          ${e.sucio ? `<button type="button" class="btn btn-borde btn-chico" data-cfg-descartar>Descartar</button>` : ""}
          <button type="button" class="btn btn-rojo btn-chico" data-cfg-guardar ${e.sucio ? "" : "disabled"}>${e.sucio ? "Guardar cambios" : "Guardado"}</button>
        </div>
      </article>`;
  }
  function pintarConfiguracion() {
    const form = $("cfgForm").value, q = $("cfgBuscar").value.trim().toLowerCase(), solo = $("cfgSolo").value;
    const sinAcentos = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const lista = CFG.filter((c) => (!form || c.formulario === form)
      && (!q || sinAcentos(c.etiqueta + " " + c.tituloFormulario).includes(sinAcentos(q)))
      && (!solo || (solo === "con" ? estadoCfg(c.clave).opciones.length : !estadoCfg(c.clave).opciones.length)));
    let html = "", ultimo = "";
    for (const c of lista) {
      if (c.formulario !== ultimo) { html += `<h3 class="cfg-grupo">${c.formulario} — ${esc(c.tituloFormulario)}</h3>`; ultimo = c.formulario; }
      html += tarjetaCfg(c);
    }
    $("cfgLista").innerHTML = html || `<div class="vacio">No hay preguntas con ese filtro.</div>`;
  }
  function repintarTarjeta(clave) {
    const el = document.querySelector(`.cfg-tarjeta[data-clave="${CSS.escape(clave)}"]`);
    const c = CFG.find((x) => x.clave === clave);
    if (el && c) el.outerHTML = tarjetaCfg(c);
  }
  ["cfgForm", "cfgSolo"].forEach((id) => $(id).addEventListener("change", pintarConfiguracion));
  $("cfgBuscar").addEventListener("input", conPausa(pintarConfiguracion));
  $("cfgLista").addEventListener("input", (ev) => {
    const t = ev.target, card = t.closest(".cfg-tarjeta");
    if (!card) return;
    const e = estadoCfg(card.dataset.clave);
    if (t.dataset.cfgOp !== undefined) { e.opciones[Number(t.dataset.cfgOp)] = t.value; }
    else if (t.dataset.cfgAyuda !== undefined) { e.ayuda = t.value; }
    else return;
    if (!e.sucio) { e.sucio = true; card.classList.add("sucia"); const g = card.querySelector("[data-cfg-guardar]"); g.disabled = false; g.textContent = "Guardar cambios"; }
  });
  $("cfgLista").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && ev.target.dataset.cfgNueva !== undefined) { ev.preventDefault(); ev.target.closest(".cfg-tarjeta").querySelector("[data-cfg-agregar]").click(); }
  });
  $("cfgLista").addEventListener("click", async (ev) => {
    const b = ev.target.closest("button");
    const card = b?.closest(".cfg-tarjeta");
    if (!b || !card) return;
    const clave = card.dataset.clave;
    const e = estadoCfg(clave);
    const marcar = () => { e.sucio = true; repintarTarjeta(clave); };
    if (b.dataset.cfgAgregar !== undefined) {
      const inp = card.querySelector("[data-cfg-nueva]");
      const v = inp.value.trim();
      if (!v) { inp.focus(); return; }
      if (e.opciones.some((o) => o.toLowerCase() === v.toLowerCase())) { SCI.aviso("Esa opción ya está en la lista."); return; }
      e.opciones.push(v); marcar();
      document.querySelector(`.cfg-tarjeta[data-clave="${CSS.escape(clave)}"] [data-cfg-nueva]`)?.focus();
    }
    if (b.dataset.cfgQuitar !== undefined) { e.opciones.splice(Number(b.dataset.cfgQuitar), 1); marcar(); }
    if (b.dataset.cfgSubir !== undefined) { const i = Number(b.dataset.cfgSubir); [e.opciones[i - 1], e.opciones[i]] = [e.opciones[i], e.opciones[i - 1]]; marcar(); }
    if (b.dataset.cfgBajar !== undefined) { const i = Number(b.dataset.cfgBajar); [e.opciones[i + 1], e.opciones[i]] = [e.opciones[i], e.opciones[i + 1]]; marcar(); }
    if (b.dataset.cfgDescartar !== undefined) { delete CFG_EDIT[clave]; repintarTarjeta(clave); }
    if (b.dataset.cfgGuardar !== undefined) {
      b.disabled = true; b.textContent = "Guardando…";
      try {
        const r = await SCI.api(`/api/admin/config-formularios/${encodeURIComponent(clave)}`, { method: "PUT", body: { opciones: e.opciones, ayuda: e.ayuda } });
        const c = CFG.find((x) => x.clave === clave);
        Object.assign(c, { opciones: r.opciones, ayuda: r.ayuda, actualizado: new Date(), actualizadoPor: YO.nombre });
        delete CFG_EDIT[clave];
        repintarTarjeta(clave);
        SCI.aviso("Opciones guardadas.");
      } catch (ex) { SCI.aviso(ex.message); b.disabled = false; b.textContent = "Guardar cambios"; }
    }
  });
  window.addEventListener("beforeunload", (ev) => { if (Object.values(CFG_EDIT).some((e) => e.sucio)) { ev.preventDefault(); ev.returnValue = ""; } });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const abierto = [...document.querySelectorAll(".modal-fondo:not(.oculto)")].pop();
    if (abierto) cerrarModal(abierto.id);
  });

  iniciar();
})();
