// Pantalla que abre el responsable desde el QR (pensada para celular).
// Dibuja el formulario a partir de su definición, guarda solo cada pocos
// segundos y deja una copia en el teléfono por si se pierde la señal.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = SCI.esc;
  const TOKEN = new URLSearchParams(location.search).get("t") || "";
  const CLAVE_LOCAL = "sci_borrador_" + TOKEN;
  // La administración abre con &vista=admin para revisar sin marcar la hora de apertura
  const SUFIJO_VISTA = new URLSearchParams(location.search).get("vista") === "admin" ? "?vista=admin" : "";

  let INFO = null;      // respuesta del servidor
  let F = null;         // definición del formulario
  let DATOS = {};       // lo que se está llenando
  let VERSION = 0;
  let SOLO_LECTURA = false;
  let sucio = false;
  let guardando = false;
  let temporizador = null;
  let BLOQUE_ABIERTO = null; // bloque plegable abierto (índice)

  // ------------------------------------------------------------------ util
  function aLocalInput(v) {
    if (!v) return "";
    const d = new Date(v);
    if (isNaN(d)) return "";
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function desdeLocalInput(v) { return v ? new Date(v).toISOString() : ""; }
  function marcar(texto) { $("estadoGuardado").textContent = texto; }
  function guardarLocal() { try { localStorage.setItem(CLAVE_LOCAL, JSON.stringify({ version: VERSION, datos: DATOS, fecha: Date.now() })); } catch {} }
  function borrarLocal() { try { localStorage.removeItem(CLAVE_LOCAL); } catch {} }
  function leerLocal() { try { return JSON.parse(localStorage.getItem(CLAVE_LOCAL) || "null"); } catch { return null; } }

  async function api(url, op = {}) {
    const r = await fetch(url, { ...op, headers: { "Content-Type": "application/json", ...(op.headers || {}) } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || "Error " + r.status), { status: r.status, datos: d });
    return d;
  }

  // ------------------------------------------------------------------ carga
  async function cargar() {
    if (!TOKEN) { $("cuerpo").innerHTML = `<div class="vacio">Este enlace está incompleto. Vuelve a escanear el QR.</div>`; return; }
    try {
      INFO = await api(`/api/llenar/${encodeURIComponent(TOKEN)}${SUFIJO_VISTA}`);
    } catch (e) {
      $("cabIncidente").textContent = "Enlace no válido";
      $("cuerpo").innerHTML = `<div class="vacio">${esc(e.message)}</div>`;
      return;
    }
    F = INFO.formulario;
    VERSION = INFO.asignacion.version || 0;
    DATOS = JSON.parse(JSON.stringify(INFO.asignacion.datos || {}));
    SOLO_LECTURA = INFO.soloLectura;

    // Si quedó algo sin subir en este teléfono (se fue la señal), se recupera
    const local = leerLocal();
    if (!SOLO_LECTURA && local && local.version === VERSION && JSON.stringify(local.datos) !== JSON.stringify(DATOS)) {
      DATOS = local.datos;
      sucio = true;
      setTimeout(() => SCI.aviso("Se recuperó lo que habías escrito sin conexión. Se subirá ahora."), 400);
      programarGuardado(1500);
    }

    const sugeridos = !SOLO_LECTURA && aplicarSugerencias();
    const i = INFO.incidente;
    $("cabIncidente").textContent = `${i.folio} · ${i.nombre}`;
    document.title = `${F.codigo} — ${i.nombre}`;
    pintar();
    climaAlAbrir();
    $("barraGuardar").classList.toggle("oculto", SOLO_LECTURA);
    if (sugeridos) { sucio = true; guardarLocal(); marcar("Nombres llenados desde el organigrama…"); programarGuardado(2000); }
  }

  // ------------------------------------------------------------------ pintar
  // Nombres que se llenan solos con el organigrama del incidente (solo si
  // el campo está vacío; la persona puede cambiarlos)
  function nombreSugerido(origen) {
    const r = INFO.asignacion.responsable || {};
    if (origen === "responsable") return r.nombre || "";
    if (origen === "responsable.posicion") return r.posicion || "";
    if (origen === "responsable+posicion") return [r.nombre, r.posicion].filter(Boolean).join(" — ");
    const e = (INFO.organigrama || []).find((x) => x.codigo === origen && x.nombre);
    return e ? e.nombre : "";
  }
  function aplicarSugerencias() {
    let cambiado = false;
    for (const c of F.campos) {
      if (c.firmaDe && c.tipo === "firma") {
        const actual = DATOS[c.id] || {};
        const n = nombreSugerido(c.firmaDe);
        if (n && !String(actual.nombre || "").trim()) { DATOS[c.id] = { ...actual, nombre: n }; cambiado = true; }
      } else if (c.porDefecto && c.tipo === "seleccion" && !DATOS[c.id]) {
        DATOS[c.id] = c.porDefecto; cambiado = true;
      } else if (c.sugerirDe && (c.tipo === "texto" || c.tipo === "area")) {
        const n = nombreSugerido(c.sugerirDe);
        if (n && !String(DATOS[c.id] || "").trim()) { DATOS[c.id] = n; cambiado = true; }
      }
    }
    return cambiado;
  }

  function valorAuto(c) {
    const campo = c.auto.split(".")[1];
    return INFO.incidente[campo] || "";
  }

  // ------------------------------------------------------------------ opciones configuradas por la administración
  function claveOpciones(ruta) { return ruta.split(".").filter((p) => !/^\d+$/.test(p)).join("."); }
  function confOpciones(ruta) {
    const conf = (INFO.opciones || {})[claveOpciones(ruta)];
    if (conf) return conf;
    // Opciones que trae la definición del campo (ej. observaciones del hospital)
    const def = defDeRuta(ruta);
    return def && def.sugeridas ? { opciones: def.sugeridas, ayuda: "" } : null;
  }
  function defDeRuta(ruta) {
    const p = ruta.split(".");
    const c = F.campos.find((x) => x.id === p[0]);
    if (!c) return null;
    return p.length >= 3 && c.columnas ? c.columnas.find((x) => x.id === p[2]) || null : c;
  }
  const quitarVineta = (l) => l.replace(/^\s*[•\-]\s*/, "").trim();
  function opcionMarcada(tipo, valor, opcion) {
    const v = String(valor || "");
    if (tipo === "area") return v.split(/\r?\n/).some((l) => quitarVineta(l) === opcion);
    return v.trim() === opcion;
  }
  function chipsHTML(c, valor, ruta) {
    const conf = confOpciones(ruta);
    if (!conf) return "";
    const ayuda = conf.ayuda ? `<small class="ayuda" style="display:block;margin-top:4px">${esc(conf.ayuda)}</small>` : "";
    if (SOLO_LECTURA || !conf.opciones.length) return ayuda;
    return `${ayuda}<div class="opciones-titulo">${c.tipo === "area" ? "Toca para agregar o quitar:" : "Toca para elegir:"}</div>
      <div class="opciones-sci" data-chips="${esc(ruta)}">${conf.opciones.map((o, i) =>
        `<button type="button" class="chip ${opcionMarcada(c.tipo, valor, o) ? "marcada" : ""}" data-chip="${esc(ruta)}" data-i="${i}" data-tipo="${c.tipo}">${esc(o)}</button>`).join("")}</div>`;
  }
  function refrescarChips(ruta) {
    const caja = document.querySelector(`[data-chips="${CSS.escape(ruta)}"]`);
    const conf = confOpciones(ruta);
    if (!caja || !conf) return;
    const valor = leerRuta(ruta);
    caja.querySelectorAll(".chip").forEach((b) => b.classList.toggle("marcada", opcionMarcada(b.dataset.tipo, valor, conf.opciones[Number(b.dataset.i)])));
  }
  function tocarChip(b) {
    const ruta = b.dataset.chip, conf = confOpciones(ruta);
    const opcion = conf?.opciones[Number(b.dataset.i)];
    if (!opcion) return;
    let valor = String(leerRuta(ruta) || "");
    if (b.dataset.tipo === "area") {
      const lineas = valor.split(/\r?\n/);
      if (lineas.some((l) => quitarVineta(l) === opcion)) valor = lineas.filter((l) => quitarVineta(l) !== opcion).join("\n");
      else valor = (valor.trim() ? valor.replace(/\s+$/, "") + "\n" : "") + "• " + opcion;
    } else {
      valor = valor.trim() === opcion ? "" : opcion;
    }
    asignarRuta(ruta, valor);
    const control = document.querySelector(`[data-ruta="${CSS.escape(ruta)}"]`);
    if (control) control.value = valor;
    refrescarChips(ruta);
    cambio();
  }

  function controlSimple(c, valor, ruta) {
    const dis = SOLO_LECTURA ? "disabled" : "";
    const attrs = `data-ruta="${esc(ruta)}" ${dis}`;
    const lista = c.catalogo ? `list="dl-${c.catalogo}" data-catalogo="${c.catalogo}"` : "";
    switch (c.tipo) {
      case "area": return `<textarea ${attrs}>${esc(valor)}</textarea>${chipsHTML(c, valor, ruta)}`;
      case "ubicacion": return controlUbicacion(valor, ruta);
      case "numero": return `<input type="number" inputmode="numeric" ${attrs} value="${esc(valor)}">`;
      case "fechahora": return `<div style="display:flex;gap:6px"><input type="datetime-local" ${attrs} data-tipo="fechahora" value="${esc(aLocalInput(valor))}">${SOLO_LECTURA ? "" : `<button type="button" class="btn btn-borde btn-chico" data-ahora="${esc(ruta)}" title="Poner fecha y hora actual">Ahora</button>`}</div>`;
      case "hospital": return controlHospital(c, valor, ruta);
      case "persona": return controlPersona(valor, ruta);
      case "seleccion": {
        // Opciones según otra columna del mismo renglón (ej. Tipo según la Clase)
        let ops = c.opciones || [];
        if (c.opcionesSegun) {
          const p = ruta.split(".");
          const otra = leerRuta(`${p[0]}.${p[1]}.${c.opcionesSegun.columna}`);
          ops = c.opcionesSegun.mapa[otra] || [];
          if (!ops.length) return `<select ${attrs} disabled><option value="">Primero elige la clase</option></select>`;
        }
        return `<select ${attrs}><option value="">— Elegir —</option>${ops.map((o) => `<option ${o === valor ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
      }
      default: return `<input type="text" ${attrs} ${lista} value="${esc(valor)}" autocomplete="off">${chipsHTML(c, valor, ruta)}`;
    }
  }

  // ------------------------------------------------------------------ ubicación: mapa interactivo
  // Un toque en el mapa pone (o mueve) el pin; doble toque sobre el pin lo quita.
  // Un solo pin por pregunta. También: GPS del celular y buscador.
  const CENTROS = {
    Tijuana: [32.5149, -117.0382], Mexicali: [32.6245, -115.4523], Ensenada: [31.8667, -116.5964], Tecate: [32.5672, -116.6251],
    "Playas de Rosarito": [32.3614, -117.0553], "San Quintín": [30.5606, -115.9386], "San Felipe": [31.0252, -114.8407],
  };
  const MAPAS = {}; // ruta -> { mapa, marcador, pendiente, ultimo }
  let MAPA_CALLES_RESPALDO = false; // true si OpenStreetMap falló y se usan las calles de Esri
  const TEXTO_AUTOMATICO = new Set(); // descripciones que llenó el sistema (se actualizan si mueven el pin)
  function normalizarUbic(v) {
    if (!v) return { texto: "" };
    if (typeof v === "string") return { texto: v };
    return v;
  }
  function tienePunto(u) { return Number.isFinite(u.lat) && Number.isFinite(u.lng); }
  function urlGoogle(u) { return `https://www.google.com/maps/search/?api=1&query=${u.lat},${u.lng}`; }

  function infoUbic(u) {
    if (!tienePunto(u)) return SOLO_LECTURA ? "Sin punto marcado" : "Toca el mapa para poner el pin · toca dos veces el pin para quitarlo";
    const origen = u.origen === "gps" ? ` · GPS${u.precision ? " ±" + u.precision + " m" : ""}` : u.origen === "mapa" ? " · marcado en el mapa" : " · búsqueda";
    return `${u.lat.toFixed(6)}, ${u.lng.toFixed(6)}${origen} · <a href="${urlGoogle(u)}" target="_blank" rel="noopener">Abrir en Google Maps</a>`;
  }

  function controlUbicacion(valor, ruta) {
    const u = normalizarUbic(valor);
    const r = esc(ruta);
    const mapa = `<div class="ubic-mapa" data-mapa="${r}"><div class="ubic-cargando">Cargando mapa…</div></div>
      <div class="ubic-coords" data-ubic-info="${r}">${infoUbic(u)}</div>`;
    if (SOLO_LECTURA) return `<div class="ubic"><div>${esc(u.texto || "—")}</div>${mapa}</div>`;
    return `<div class="ubic">
      <input type="text" data-ruta="${r}.texto" value="${esc(u.texto || "")}" placeholder="Descripción: calle, cruce, referencia…" autocomplete="off">
      <div class="ubic-botones">
        <button type="button" class="btn btn-oscuro btn-chico" data-ubic-gps="${r}">Usar mi ubicación</button>
        <button type="button" class="btn btn-borde btn-chico" data-ubic-abrir="${r}">Buscar lugar</button>
        <button type="button" class="btn btn-peligro btn-chico ${tienePunto(u) ? "" : "oculto"}" data-ubic-quitar="${r}">Quitar pin</button>
      </div>
      <div class="ubic-busqueda oculto" data-ubic-caja="${r}">
        <div style="display:flex;gap:6px">
          <input type="search" data-ubic-q="${r}" placeholder="Dirección, lugar, coordenadas o enlace de Google Maps" autocomplete="off">
          <button type="button" class="btn btn-rojo btn-chico" data-ubic-buscar="${r}">Buscar</button>
        </div>
        <ul class="ubic-resultados" data-ubic-res="${r}"></ul>
      </div>
      ${mapa}
    </div>`;
  }

  function iconoPin() {
    return L.divIcon({
      className: "pin-sci",
      html: `<svg width="34" height="46" viewBox="0 0 34 46" aria-hidden="true"><path d="M17 0C7.6 0 0 7.6 0 17c0 12.8 17 29 17 29s17-16.2 17-29C34 7.6 26.4 0 17 0z" fill="#c8102e"/><circle cx="17" cy="17" r="7" fill="#fff"/></svg>`,
      iconSize: [34, 46], iconAnchor: [17, 46],
    });
  }

  // Centro del mapa cuando todavía no hay pin: otro pin ya puesto en este
  // formulario, las coordenadas del incidente o el centro de la delegación.
  function centroInicial() {
    for (const k in MAPAS) { const m = MAPAS[k].marcador; if (m) { const p = m.getLatLng(); return [[p.lat, p.lng], 15]; } }
    const c = INFO.incidente.coordenadas;
    if (c && Number.isFinite(c.lat) && Number.isFinite(c.lng)) return [[c.lat, c.lng], 15];
    return [CENTROS[INFO.incidente.delegacion] || CENTROS.Tijuana, 13];
  }

  let observadorMapas = null;
  function iniciarMapas() {
    const cajas = document.querySelectorAll("[data-mapa]");
    if (!cajas.length) return;
    if (!window.L) {
      cajas.forEach((el) => { el.innerHTML = `<div class="ubic-cargando">No se pudo cargar el mapa (revisa tu conexión). Puedes usar "Usar mi ubicación" o "Buscar lugar".</div>`; });
      return;
    }
    if (observadorMapas) observadorMapas.disconnect();
    // Los mapas se crean cuando aparecen en pantalla (más rápido si hay muchos)
    observadorMapas = "IntersectionObserver" in window
      ? new IntersectionObserver((entradas) => entradas.forEach((en) => { if (en.isIntersecting) { observadorMapas.unobserve(en.target); crearMapa(en.target); } }), { rootMargin: "300px" })
      : null;
    cajas.forEach((el) => (observadorMapas ? observadorMapas.observe(el) : crearMapa(el)));
  }

  function crearMapa(el) {
    const ruta = el.dataset.mapa;
    if (MAPAS[ruta] || !el.isConnected) return;
    el.innerHTML = "";
    const u = normalizarUbic(leerRuta(ruta));
    const [centro, zoom] = tienePunto(u) ? [[u.lat, u.lng], 17] : centroInicial();
    const mapa = L.map(el, { doubleClickZoom: false, scrollWheelZoom: false }).setView(centro, zoom);
    // Crédito obligatorio de los mapas, pero como texto chiquito y SIN enlaces
    // (para que nadie salga del formulario por tocarlo por error)
    mapa.attributionControl.setPrefix(false);
    const opc = { maxZoom: 19, referrerPolicy: "strict-origin-when-cross-origin", crossOrigin: true };
    const calles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { ...opc, attribution: "© OpenStreetMap" });
    const calles2 = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", { ...opc, attribution: "© Esri" });
    const satelite = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { ...opc, attribution: "© Esri" });
    (MAPA_CALLES_RESPALDO ? calles2 : calles).addTo(mapa);
    // Tres vistas: si una no carga, se puede cambiar con el botón de capas
    L.control.layers({ "Calles": calles, "Calles (alterno)": calles2, "Satélite": satelite }, null, { position: "topright" }).addTo(mapa);
    // Si OpenStreetMap no responde, se cambia solo a las calles alternas
    // (y se recuerda para los demás mapas de la página).
    let errores = 0;
    calles.on("tileerror", () => {
      if (++errores !== 3 || !mapa.hasLayer(calles)) return;
      MAPA_CALLES_RESPALDO = true;
      mapa.removeLayer(calles);
      calles2.addTo(mapa);
    });
    // La rueda del mouse solo hace zoom después de dar clic en el mapa (para no atorar la página)
    mapa.on("focus", () => mapa.scrollWheelZoom.enable());
    mapa.on("blur", () => mapa.scrollWheelZoom.disable());
    const reg = { mapa, marcador: null, pendiente: null, ultimo: null };
    MAPAS[ruta] = reg;
    if (tienePunto(u)) reg.marcador = L.marker([u.lat, u.lng], { icon: iconoPin(), interactive: false }).addTo(mapa);
    if (!SOLO_LECTURA) mapa.on("click", (e) => tocarMapa(ruta, e));
  }

  function tocarMapa(ruta, e) {
    const reg = MAPAS[ruta];
    const ahora = Date.now();
    const p = e.containerPoint;
    // ¿Segundo toque rápido en el mismo lugar? = doble toque
    if (reg.ultimo && ahora - reg.ultimo.t < 420 && p.distanceTo(reg.ultimo.p) < 40) {
      clearTimeout(reg.pendiente);
      reg.ultimo = null;
      if (reg.marcador && reg.mapa.latLngToContainerPoint(reg.marcador.getLatLng()).distanceTo(p) < 60) quitarPunto(ruta);
      return;
    }
    reg.ultimo = { t: ahora, p };
    clearTimeout(reg.pendiente);
    reg.pendiente = setTimeout(() => {
      fijarPunto(ruta, { lat: e.latlng.lat, lng: e.latlng.lng, origen: "mapa" }, true, false);
    }, 330);
  }

  // Guarda el punto, mueve el pin y actualiza la información sin redibujar la página
  async function fijarPunto(ruta, punto, buscarDireccion = true, centrar = true, textoSugerido = "") {
    const actual = normalizarUbic(leerRuta(ruta));
    const nuevo = { texto: actual.texto || "", lat: Math.round(punto.lat * 1e6) / 1e6, lng: Math.round(punto.lng * 1e6) / 1e6, origen: punto.origen };
    if (punto.precision) nuevo.precision = punto.precision;
    asignarRuta(ruta, nuevo);
    const reg = MAPAS[ruta];
    if (reg) {
      if (reg.marcador) reg.marcador.setLatLng([nuevo.lat, nuevo.lng]);
      else reg.marcador = L.marker([nuevo.lat, nuevo.lng], { icon: iconoPin(), interactive: false }).addTo(reg.mapa);
      if (centrar) reg.mapa.setView([nuevo.lat, nuevo.lng], Math.max(reg.mapa.getZoom(), 17));
    }
    actualizarInfoUbic(ruta);
    cambio();
    // Si no han escrito descripción (o la puso el sistema), se llena con la dirección aproximada
    if (!String(nuevo.texto).trim() || TEXTO_AUTOMATICO.has(ruta)) {
      const dir = textoSugerido || (buscarDireccion ? await direccionDe(nuevo.lat, nuevo.lng) : "");
      const vigente = normalizarUbic(leerRuta(ruta));
      if (dir && (!String(vigente.texto || "").trim() || TEXTO_AUTOMATICO.has(ruta)) && vigente.lat === nuevo.lat) {
        TEXTO_AUTOMATICO.add(ruta);
        asignarRuta(ruta + ".texto", dir);
        const inp = document.querySelector(`[data-ruta="${CSS.escape(ruta + ".texto")}"]`);
        if (inp) inp.value = dir;
        cambio();
      }
    }
  }

  function quitarPunto(ruta) {
    const u = normalizarUbic(leerRuta(ruta));
    asignarRuta(ruta, { texto: u.texto || "" });
    const reg = MAPAS[ruta];
    if (reg && reg.marcador) { reg.mapa.removeLayer(reg.marcador); reg.marcador = null; }
    actualizarInfoUbic(ruta);
    cambio();
  }

  function actualizarInfoUbic(ruta) {
    const u = normalizarUbic(leerRuta(ruta));
    const info = document.querySelector(`[data-ubic-info="${CSS.escape(ruta)}"]`);
    if (info) info.innerHTML = infoUbic(u);
    document.querySelector(`[data-ubic-quitar="${CSS.escape(ruta)}"]`)?.classList.toggle("oculto", !tienePunto(u));
  }

  function destruirMapas() {
    if (observadorMapas) observadorMapas.disconnect();
    for (const k in MAPAS) { try { MAPAS[k].mapa.remove(); } catch {} delete MAPAS[k]; }
  }

  async function direccionDe(lat, lng) {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&accept-language=es`);
      const d = await r.json();
      const a = d.address || {};
      const partes = [[a.road, a.house_number].filter(Boolean).join(" "), a.neighbourhood || a.suburb, a.city || a.town || a.village].filter(Boolean);
      return partes.join(", ") || d.display_name || "";
    } catch { return ""; }
  }

  function usarGPS(ruta, boton) {
    if (!navigator.geolocation) { SCI.aviso("Este teléfono no permite obtener la ubicación."); return; }
    const txt = boton.textContent;
    boton.disabled = true; boton.textContent = "Obteniendo ubicación…";
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const lat = pos.coords.latitude, lng = pos.coords.longitude;
      boton.disabled = false; boton.textContent = txt;
      crearMapaSiFalta(ruta);
      fijarPunto(ruta, { lat, lng, precision: Math.round(pos.coords.accuracy || 0), origen: "gps" });
      SCI.aviso(pos.coords.accuracy > 100 ? "Ubicación tomada, pero con poca precisión. Si puedes, sal a cielo abierto y vuelve a intentarlo." : "Ubicación marcada.");
    }, (err) => {
      boton.disabled = false; boton.textContent = txt;
      SCI.aviso(err.code === 1
        ? "No diste permiso de ubicación. Actívalo en el candado de la barra de direcciones o en Ajustes > Ubicación del navegador."
        : "No se pudo obtener la ubicación. Revisa que el GPS esté prendido.", 6000);
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 15000 });
  }

  // Acepta coordenadas ("32.52, -117.03") o enlaces de Google Maps con @lat,lng / q=lat,lng / !3d..!4d..
  function coordenadasEnTexto(t) {
    const pats = [/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/, /[?&](?:q|query|ll)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, /^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/];
    for (const p of pats) { const m = t.match(p); if (m) return { lat: Number(m[1]), lng: Number(m[2]) }; }
    return null;
  }

  async function buscarLugar(ruta) {
    const q = document.querySelector(`[data-ubic-q="${CSS.escape(ruta)}"]`).value.trim();
    const lista = document.querySelector(`[data-ubic-res="${CSS.escape(ruta)}"]`);
    if (!q) return;
    const c = coordenadasEnTexto(q);
    if (c) { crearMapaSiFalta(ruta); fijarPunto(ruta, { ...c, origen: "busqueda" }); lista.innerHTML = ""; return; }
    if (/goo\.gl|maps\.app/.test(q)) { lista.innerHTML = `<li class="ayuda">Los enlaces cortos de Google Maps no traen las coordenadas. En Google Maps mantén presionado el punto, copia los números (ej. 32.5149, -117.0382) y pégalos aquí.</li>`; return; }
    lista.innerHTML = `<li class="ayuda">Buscando…</li>`;
    try {
      const zona = INFO.incidente.delegacion ? `, ${INFO.incidente.delegacion}, Baja California` : ", Baja California";
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=mx&accept-language=es&viewbox=-118.6,33.0,-112.5,27.9&q=${encodeURIComponent(/baja california|b\.?c\.?$/i.test(q) ? q : q + zona)}`;
      let res = await (await fetch(url)).json();
      if (!res.length) res = await (await fetch(url.replace(/&q=.*/, "&q=" + encodeURIComponent(q)))).json();
      UBIC_RESULTADOS[ruta] = res;
      lista.innerHTML = res.length
        ? res.map((x, i) => `<li data-ubic-elegir="${esc(ruta)}" data-i="${i}">${esc(x.display_name)}</li>`).join("")
        : `<li class="ayuda">No se encontró. Prueba con calle y colonia, o usa "Usar mi ubicación".</li>`;
    } catch { lista.innerHTML = `<li class="ayuda">Sin conexión para buscar. Puedes usar tu GPS o escribir la descripción.</li>`; }
  }
  const UBIC_RESULTADOS = {};
  function crearMapaSiFalta(ruta) {
    const el = document.querySelector(`[data-mapa="${CSS.escape(ruta)}"]`);
    if (el && window.L && !MAPAS[ruta]) crearMapa(el);
  }

  function campoHTML(c) {
    const ancho = c.ancho === "medio" ? "f-medio" : c.ancho === "tercio" ? "f-tercio" : "f-completo";
    if (c.tipo === "aviso") return `<div class="f-aviso">${esc(c.etiqueta)}</div>`;
    if (c.autoSistema === "periodo") {
      const n = F.campos.some((x) => x.finPeriodo) ? INFO.asignacion.periodo || 1 : INFO.incidente.periodoActual || 1;
      return `<label class="campo ${ancho}"><span>${esc(c.etiqueta)}</span><input type="text" value="${n}" disabled><small class="ayuda">Lo pone el sistema.</small></label>`;
    }
    if (c.autoSistema === "inicioPeriodo") return `<label class="campo ${ancho}"><span>${esc(c.etiqueta)}</span><input type="text" value="${esc(DATOS.fechaPrep ? SCI.fecha(DATOS.fechaPrep) : "Se registra al abrir")}" disabled><small class="ayuda">Igual a la fecha y hora de preparación.</small></label>`;
    if (c.finPeriodo) return `<label class="campo ${ancho}"><span>${esc(c.etiqueta)}</span>${controlSimple(c, DATOS[c.id] ?? "", c.id)}<small class="ayuda">${SOLO_LECTURA ? "" : "Si lo dejas vacío, se pone sola al terminar el formulario."}</small></label>`;
    if (c.auto) return `<label class="campo ${ancho}"><span>${esc(c.etiqueta)}</span><input type="text" value="${esc(valorAuto(c))}" disabled></label>`;
    if (c.autoApertura) return `<label class="campo ${ancho}"><span>${esc(c.etiqueta)}</span><input type="text" value="${esc(DATOS[c.id] ? SCI.fecha(DATOS[c.id]) : "Se registra al abrir")}" disabled><small class="ayuda">Se registró sola cuando abriste esta sección.</small></label>`;
    if (c.tipo === "ubicacion") return `<div class="campo ${ancho}" style="margin-bottom:14px"><span class="campo-titulo">${esc(c.etiqueta)}</span>${controlUbicacion(DATOS[c.id], c.id)}</div>`;
    const v = DATOS[c.id];

    if (c.selectorPersonal) return personalHTML(c, ancho);
    if (c.tipo === "lista") return listaHTML(c, ancho);
    if (c.tipo === "desde201") return desde201HTML(c, ancho);
    if (c.tipo === "clima") return climaHTML(c, ancho);
    if (c.tipo === "plan") return planHTML(c, ancho);
    if (c.tipo === "casillas") {
      const marcadas = Array.isArray(v) ? v : [];
      return `<div class="campo ${ancho}" style="margin-bottom:14px"><span class="campo-titulo">${esc(c.etiqueta)}</span><div class="casillas">
        ${(c.opciones || []).map((o) => `<label><input type="checkbox" data-casilla="${esc(c.id)}" value="${esc(o)}" ${marcadas.includes(o) ? "checked" : ""} ${SOLO_LECTURA ? "disabled" : ""}> ${esc(o)}</label>`).join("")}
      </div></div>`;
    }
    if (c.tipo === "firma") {
      const f = v || {};
      return `<div class="campo ${ancho}" style="margin-bottom:14px"><span class="campo-titulo">${esc(c.etiqueta)}</span>
        <input type="text" placeholder="Nombre y apellidos" data-ruta="${esc(c.id)}.nombre" value="${esc(f.nombre || "")}" ${SOLO_LECTURA ? "disabled" : ""} style="margin-bottom:8px">
        ${f.trazo ? `<div class="firma-caja"><img class="firma-img" src="${f.trazo}" alt="Firma"></div>${SOLO_LECTURA ? "" : `<button type="button" class="btn btn-borde btn-chico" data-firma-borrar="${esc(c.id)}" style="margin-top:6px">Volver a firmar</button>`}`
          : SOLO_LECTURA ? `<div class="ayuda">Sin firma</div>` : `<div class="firma-caja"><canvas data-firma="${esc(c.id)}"></canvas></div><div style="display:flex;gap:6px;margin-top:6px"><button type="button" class="btn btn-borde btn-chico" data-firma-limpiar="${esc(c.id)}">Limpiar</button><button type="button" class="btn btn-oscuro btn-chico" data-firma-ok="${esc(c.id)}">Guardar firma</button><span class="ayuda" style="align-self:center">Firma con el dedo</span></div>`}
      </div>`;
    }
    if (c.tipo === "imagen") {
      // SCI-201 punto 18: el organigrama tal cual se armó en el sistema
      if (c.id === "organigrama" && INFO.organigramaImagen) {
        return `<div class="campo ${ancho}" style="margin-bottom:14px"><span class="campo-titulo">${esc(c.etiqueta)}</span>
          <div class="org-llenar"><img class="org-llenar-img" src="${esc(INFO.organigramaImagen)}" alt="Organigrama del incidente"><div class="ayuda" style="margin-top:6px">Organigrama del incidente tal cual se formó. Así sale en el documento.</div></div></div>`;
      }
      const orgSistema = c.id === "organigrama" && (INFO.organigrama || []).length
        ? `<div class="org-llenar"><div class="ayuda" style="margin-bottom:6px">Organigrama actual del incidente.</div>
            ${INFO.organigrama.map((e) => `<div class="org-llenar-fila" style="padding-left:${e.profundidad * 16 + 8}px"><b>${esc(e.puesto)}${e.etiqueta ? " — " + esc(e.etiqueta) : ""}</b>: ${e.nombre ? esc(e.nombre) : "<i>sin asignar</i>"}</div>`).join("")}</div>`
        : "";
      return `<div class="campo ${ancho}" style="margin-bottom:14px"><span class="campo-titulo">${esc(c.etiqueta)}</span>${orgSistema}
        ${v ? `<img class="imagen-prev" src="${esc(v)}" alt="">` : orgSistema ? "" : `<div class="ayuda" style="margin-bottom:6px">Sin imagen</div>`}
        ${SOLO_LECTURA ? "" : `<label class="btn btn-borde btn-chico">${v ? "Cambiar" : "Tomar o subir"} imagen<input type="file" accept="image/*" data-imagen="${esc(c.id)}" hidden></label>
        ${v ? `<button type="button" class="btn btn-peligro btn-chico" data-imagen-quitar="${esc(c.id)}">Quitar</button>` : ""}`}
      </div>`;
    }
    if (c.tipo === "tabla") {
      const filas = Array.isArray(v) ? v : [];
      let triage = "";
      if (F.recibeTriage && c.id === "pacientes" && INFO.victimas?.length) {
        triage = `<p class="ayuda" style="margin:0 0 8px">${INFO.victimas.length} víctima(s) llegaron desde la app de triage (solo lectura). Abajo puedes agregar más a mano.</p>` +
          INFO.victimas.map((p) => `<div class="fila-tarjeta fila-triage" style="border-left-color:${{ Rojo: "#d0021b", Amarillo: "#f5b800", Verde: "#1f9d55", Negro: "#222" }[p.triage] || "#999"}">
            <div class="num">${esc(p.triage || "Sin clasificar")} · App de triage</div>
            <div style="padding-bottom:10px"><b>${esc(p.nombre || "Desconocido")}</b> · ${esc(p.sexo || "")} ${p.edad ? "· " + esc(p.edad) + " años" : ""}<br>
            <small class="ayuda">${p.lugarTraslado ? "Traslado: " + esc(p.lugarTraslado) : ""} ${p.trasladadoPor ? "· Por: " + esc(p.trasladadoPor) : ""} · ${SCI.fecha(p.fechaHora)}</small></div></div>`).join("");
      }
      return `<div class="tabla-campo"><span class="campo-titulo" style="font-size:1rem">${esc(c.etiqueta)}</span>${triage}
        <div data-tabla="${esc(c.id)}">${filas.map((fila, n) => filaHTML(c, fila, n)).join("")}</div>
        ${SOLO_LECTURA ? (filas.length ? "" : `<div class="ayuda">Sin registros</div>`) : `<button type="button" class="btn btn-borde" data-fila-agregar="${esc(c.id)}">+ Agregar renglón</button>`}
      </div>`;
    }
    return `<label class="campo ${ancho}"><span>${esc(c.etiqueta)}</span>${controlSimple(c, v ?? "", c.id)}</label>`;
  }

  // ------------------------------------------------------------------ listas desplegables (SCI-201 punto 4)
  // Se toca el recuadro, se despliega la lista por grupos y se marca.
  function valorLista(c) {
    let v = DATOS[c.id];
    if (typeof v === "string") v = v.trim() ? { sel: [], detalle: v } : { sel: [] }; // datos viejos de texto libre
    if (!v || typeof v !== "object") v = { sel: [] };
    if (!Array.isArray(v.sel)) v.sel = [];
    for (const e of c.extras || []) {
      if (e.desdeDelegacion && !v[e.id] && (e.opciones || []).includes(INFO.incidente.delegacion)) v[e.id] = INFO.incidente.delegacion;
    }
    DATOS[c.id] = v;
    return v;
  }
  const campoDe = (id) => F.campos.find((x) => x.id === id);
  function resumenLista(c, v) {
    const sel = v.sel.slice();
    if (String(v.otro || "").trim()) sel.push("Otro: " + v.otro.trim());
    if (!sel.length) return `<span class="lista-vacia">${SOLO_LECTURA ? "Sin selección" : "Toca para elegir"}</span>`;
    return sel.map((x, i) => `<span class="lista-sel">${c.nombresSeleccion && c.nombresSeleccion[i] ? `<i>${esc(c.nombresSeleccion[i])}</i>` : ""}${esc(x)}</span>`).join("");
  }
  function listaHTML(c, ancho) {
    const v = valorLista(c);
    const dis = SOLO_LECTURA ? "disabled" : "";
    // Primero solo se ven los títulos de los grupos; al tocar uno se despliegan sus opciones
    const unGrupo = (c.grupos || []).length === 1;
    // Grupos sugeridos según otra respuesta (ej. mensajes de seguridad según la naturaleza)
    const base = c.sugerirSegun ? (DATOS[c.sugerirSegun] && Array.isArray(DATOS[c.sugerirSegun].sel) ? DATOS[c.sugerirSegun].sel : []) : [];
    const sugerido = (g) => !!(g.segun && g.segun.some((x) => base.includes(x)));
    const orden = (c.grupos || []).map((g, i) => ({ g, i, peso: g.siempre ? 0 : sugerido(g) ? 1 : 2 })).sort((a, b) => a.peso - b.peso || a.i - b.i).map((x) => x.g);
    const grupos = orden.map((g) => {
      const cuenta = g.opciones.filter((o) => v.sel.includes(o)).length;
      return `<div class="lista-grupo" data-lista-grupo>
        ${unGrupo ? "" : `<button type="button" class="lista-grupo-t" data-grupo-abrir="1" aria-expanded="false"><span>${esc(g.titulo)}${sugerido(g) ? ` <small class="lista-sugerido">Sugerido</small>` : ""}</span><span class="lista-cuenta ${cuenta ? "" : "oculto"}">${cuenta}</span><b class="lista-flecha" aria-hidden="true"></b></button>`}
        <div class="lista-grupo-ops ${unGrupo ? "" : "oculto"}">
        ${g.opciones.map((o) => {
          const n = v.sel.indexOf(o);
          return `<label class="lista-op ${n >= 0 ? "marcada" : ""}" data-texto="${esc(o.toLowerCase())}"><input type="checkbox" data-lista-op="${esc(c.id)}" value="${esc(o)}" ${n >= 0 ? "checked" : ""} ${dis}><span>${esc(o)}</span>${c.nombresSeleccion && n >= 0 ? `<em>${esc(c.nombresSeleccion[n])}</em>` : ""}</label>`;
        }).join("")}
        </div>
      </div>`;
    }).join("");
    const extras = (c.extras || []).map((e) => `<label class="campo lista-extra"><span>${esc(e.etiqueta)}</span>${e.tipo === "seleccion"
      ? `<select data-ruta="${esc(c.id)}.${esc(e.id)}" ${dis}><option value="">— Elegir —</option>${e.opciones.map((o) => `<option ${o === v[e.id] ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`
      : `<input type="text" data-ruta="${esc(c.id)}.${esc(e.id)}" value="${esc(v[e.id] || "")}" ${dis} autocomplete="off">`}</label>`).join("");
    // Dentro del bloque "Evaluación inicial" no hace falta repetirlo en cada pregunta
    const titulo = c.etiqueta.replace(/^4\.\s*Evaluación inicial\s*—\s*/, "");
    return `<div class="campo ${ancho} lista-campo" style="margin-bottom:14px" data-lista="${esc(c.id)}">
      <span class="campo-titulo">${esc(titulo)}</span>
      <button type="button" class="lista-cuadro" data-lista-abrir="${esc(c.id)}" aria-expanded="false" ${SOLO_LECTURA ? 'tabindex="-1"' : ""}>
        <span class="lista-resumen">${resumenLista(c, v)}</span>${SOLO_LECTURA ? "" : `<b class="lista-flecha" aria-hidden="true"></b>`}
      </button>
      ${SOLO_LECTURA ? "" : `<div class="lista-panel oculto" data-lista-panel="${esc(c.id)}">
        ${c.ayuda ? `<div class="ayuda lista-ayuda">${esc(c.ayuda)}</div>` : ""}
        <div class="lista-opciones">${grupos}</div>
        ${c.otro ? otroHTML(`<label class="campo lista-otro"><span>Otro (escribe si no está en la lista)</span><input type="text" data-ruta="${esc(c.id)}.otro" value="${esc(v.otro || "")}" autocomplete="off"></label>`, v.otro, "+ Escribir otro que no está en la lista") : ""}
        <button type="button" class="btn btn-oscuro btn-chico lista-listo" data-lista-cerrar="${esc(c.id)}">Listo</button>
      </div>`}
      ${extras ? `<div class="lista-extras">${extras}</div>` : ""}
      ${c.detalle ? `<label class="campo lista-detalle"><span>${esc(c.detalle)}</span><textarea data-ruta="${esc(c.id)}.detalle" ${dis} rows="2">${esc(v.detalle || "")}</textarea></label>`
        : v.detalle ? `<div class="ayuda">Anotado antes: ${esc(v.detalle)}</div>` : ""}
    </div>`;
  }
  function refrescarLista(id) {
    const c = campoDe(id), v = valorLista(c);
    const caja = document.querySelector(`[data-lista="${CSS.escape(id)}"]`);
    if (!caja) return;
    caja.querySelector(".lista-resumen").innerHTML = resumenLista(c, v);
    caja.querySelectorAll("[data-lista-grupo]").forEach((g) => {
      const n = [...g.querySelectorAll("[data-lista-op]")].filter((cb) => v.sel.includes(cb.value)).length;
      const b = g.querySelector(".lista-cuenta");
      if (b) { b.textContent = n; b.classList.toggle("oculto", !n); }
    });
    caja.querySelectorAll("[data-lista-op]").forEach((cb) => {
      const n = v.sel.indexOf(cb.value);
      cb.checked = n >= 0;
      const lab = cb.closest(".lista-op");
      lab.classList.toggle("marcada", n >= 0);
      lab.querySelector("em")?.remove();
      if (c.nombresSeleccion && n >= 0) lab.insertAdjacentHTML("beforeend", `<em>${esc(c.nombresSeleccion[n])}</em>`);
    });
  }
  function abrirLista(id, abrir) {
    document.querySelectorAll("[data-lista-panel]").forEach((p) => {
      const esta = p.dataset.listaPanel === id;
      const mostrar = esta && (abrir === undefined ? p.classList.contains("oculto") : abrir);
      p.classList.toggle("oculto", !mostrar);
      p.closest("[data-lista]").querySelector(".lista-cuadro").setAttribute("aria-expanded", String(mostrar));
      p.closest("[data-lista]").classList.toggle("abierta", mostrar);
    });
  }
  function marcarOpcionLista(cb) {
    const c = campoDe(cb.dataset.listaOp), v = valorLista(c);
    if (cb.checked) {
      if (!v.sel.includes(cb.value)) {
        if (c.max && v.sel.length >= c.max) {
          // Ya hay principal y secundaria: la nueva toma el lugar de la secundaria
          SCI.aviso(`Solo ${c.max}: ${(c.nombresSeleccion || []).join(" y ").toLowerCase()}. Se cambió la ${(c.nombresSeleccion || [])[c.max - 1]?.toLowerCase() || "última"}.`);
          v.sel = v.sel.slice(0, c.max - 1);
        }
        v.sel.push(cb.value);
      }
    } else v.sel = v.sel.filter((x) => x !== cb.value);
    refrescarLista(c.id);
    // Los mensajes de seguridad sugeridos dependen de la naturaleza del incidente
    for (const otro of F.campos) if (otro.sugerirSegun === c.id) repintarCampo(otro.id);
    cambio();
  }
  function repintarCampo(id) {
    const el = document.querySelector(`[data-lista="${CSS.escape(id)}"]`);
    const c = campoDe(id);
    if (!el || !c) return;
    const abierta = el.classList.contains("abierta");
    const grupoAbierto = el.querySelector(".lista-grupo.abierto .lista-grupo-t span")?.textContent;
    el.outerHTML = campoHTML(c);
    if (abierta) {
      abrirLista(id, true);
      if (grupoAbierto) [...document.querySelectorAll(`[data-lista="${CSS.escape(id)}"] .lista-grupo-t`)].find((b) => b.querySelector("span").textContent === grupoAbierto)?.click();
    }
  }

  // ------------------------------------------------------------------ objetivos → estrategias → tácticas (SCI-201 puntos 5, 6 y 7)
  // Eliges objetivos; se sugieren sólo sus estrategias; al elegir estrategias
  // se sugieren sólo sus tácticas. Lo que va entre [ ] se completa a mano.
  function valorPlan(c) {
    let v = DATOS[c.id];
    if (typeof v === "string") v = { items: [], otro: v };
    if (!v || typeof v !== "object") v = { items: [], otro: "" };
    if (!Array.isArray(v.items)) v.items = [];
    if (typeof v.otro !== "string") v.otro = "";
    DATOS[c.id] = v;
    return v;
  }
  function gruposPlan(c) {
    const { temas, tacticas } = c.plan;
    if (c.nivel === "objetivo") return temas.map((t) => ({ titulo: t.titulo, opciones: t.objetivos }));
    if (c.nivel === "estrategia") {
      const ids = valorPlan(campoDe(c.depende)).items.map((x) => x.id);
      return temas.filter((t) => t.objetivos.some((o) => ids.includes(o.id))).map((t) => ({ titulo: t.titulo, opciones: t.estrategias }));
    }
    // tácticas: las de las estrategias elegidas, agrupadas por área
    const elegidas = valorPlan(campoDe(c.depende)).items.map((x) => x.id);
    const permitidas = new Set(temas.flatMap((t) => t.estrategias).filter((e) => elegidas.includes(e.id)).flatMap((e) => e.tacticas));
    return tacticas.map((g) => ({ titulo: g.grupo, opciones: g.items.filter((x) => permitidas.has(x.id)) })).filter((g) => g.opciones.length);
  }
  const conLugar = (txt) => (INFO.incidente.lugar ? txt.replace(/\[lugar\]/g, INFO.incidente.lugar) : txt);
  const marcarCorchetes = (txt) => esc(txt).replace(/\[([^\]]+)\]/g, '<mark>[$1]</mark>');
  function planFilasHTML(c, v) {
    if (!v.items.length) return "";
    return v.items.map((it, i) => SOLO_LECTURA
      ? `<div class="plan-fila"><span class="plan-num">${i + 1}</span><div class="plan-texto-lectura">${esc(it.texto)}</div></div>`
      : `<div class="plan-fila"><span class="plan-num">${i + 1}</span>
          <textarea rows="${filasDe(it.texto)}" data-plan-texto="${esc(c.id)}" data-pid="${esc(it.id)}">${esc(it.texto)}</textarea>
          <button type="button" class="plan-quitar" data-plan-quitar="${esc(c.id)}" data-pid="${esc(it.id)}" aria-label="Quitar">&times;</button>
        </div>`).join("") + (!SOLO_LECTURA && v.items.some((it) => /\[[^\]]+\]/.test(it.texto)) ? `<div class="ayuda plan-aviso">Completa lo que está entre corchetes [ ].</div>` : "");
  }
  // [singular, plural, femenino]
  const NOMBRE_NIVEL = { objetivo: ["objetivo", "objetivos", false], estrategia: ["estrategia", "estrategias", true], tactica: ["táctica", "tácticas", true] };
  const cuantos = (n, nivel) => { const [uno, varios, fem] = NOMBRE_NIVEL[nivel]; return `${n} ${n === 1 ? uno : varios} ${fem ? (n === 1 ? "elegida" : "elegidas") : (n === 1 ? "elegido" : "elegidos")}`; };
  const filasDe = (txt) => Math.max(2, Math.ceil(String(txt || "").length / 34));
  function planHTML(c, ancho) {
    const v = valorPlan(c);
    const grupos = gruposPlan(c);
    const [uno, varios, fem] = NOMBRE_NIVEL[c.nivel];
    const sel = new Set(v.items.map((x) => x.id));
    const previo = c.depende ? campoDe(c.depende) : null;
    const vacio = !grupos.length
      ? `<div class="plan-vacio">Primero elige ${c.nivel === "estrategia" ? "los objetivos (punto 5)" : "las estrategias (punto 6)"}.</div>` : "";
    const cuerpo = grupos.map((g) => {
      const cuenta = g.opciones.filter((o) => sel.has(o.id)).length;
      return `<div class="lista-grupo" data-lista-grupo>
        ${grupos.length === 1 ? "" : `<button type="button" class="lista-grupo-t" data-grupo-abrir="1" aria-expanded="false"><span>${esc(g.titulo)}</span><span class="lista-cuenta ${cuenta ? "" : "oculto"}">${cuenta}</span><b class="lista-flecha" aria-hidden="true"></b></button>`}
        <div class="lista-grupo-ops ${grupos.length === 1 ? "" : "oculto"}">${g.opciones.map((o) => `<label class="lista-op ${sel.has(o.id) ? "marcada" : ""}"><input type="checkbox" data-plan-op="${esc(c.id)}" value="${esc(o.id)}" ${sel.has(o.id) ? "checked" : ""}><span>${marcarCorchetes(o.texto)}</span></label>`).join("")}</div>
      </div>`;
    }).join("");
    const resumen = v.items.length ? `${cuantos(v.items.length, c.nivel)}${SOLO_LECTURA ? "" : " · tocar para cambiar"}`
      : SOLO_LECTURA ? "Sin selección" : `Toca para elegir ${varios}`;
    return `<div class="campo ${ancho} lista-campo plan-campo" style="margin-bottom:14px" data-lista="${esc(c.id)}">
      <span class="campo-titulo">${esc(c.etiqueta)}</span>
      ${SOLO_LECTURA ? "" : `<button type="button" class="lista-cuadro" data-lista-abrir="${esc(c.id)}" aria-expanded="false">
        <span class="lista-resumen"><span class="${v.items.length ? "plan-resumen" : "lista-vacia"}">${esc(resumen)}</span></span><b class="lista-flecha" aria-hidden="true"></b>
      </button>
      <div class="lista-panel oculto" data-lista-panel="${esc(c.id)}">
        ${c.ayuda ? `<div class="ayuda lista-ayuda">${esc(c.ayuda)}</div>` : ""}
        ${vacio}<div class="lista-opciones">${cuerpo}</div>
        <button type="button" class="btn btn-oscuro btn-chico lista-listo" data-lista-cerrar="${esc(c.id)}">Listo</button>
      </div>`}
      <div class="plan-filas" data-plan-filas="${esc(c.id)}">${planFilasHTML(c, v)}</div>
      ${SOLO_LECTURA ? (v.otro ? `<div class="plan-texto-lectura">${esc(v.otro)}</div>` : v.items.length ? "" : `<div class="ayuda">Sin registro</div>`)
        : otroHTML(`<label class="campo plan-otro"><span>${fem ? "Otra" : "Otro"} ${uno} (escribe si no está en la lista)</span><textarea rows="2" data-ruta="${esc(c.id)}.otro">${esc(v.otro)}</textarea></label>`, v.otro, `+ Escribir ${fem ? "otra" : "otro"} ${uno}`)}
    </div>`;
  }
  // Quita lo que ya no corresponde cuando cambian los objetivos o las estrategias
  function depurarDependientes(c) {
    for (const hijo of F.campos.filter((x) => x.tipo === "plan" && x.depende === c.id)) {
      const v = valorPlan(hijo);
      const validos = new Set(gruposPlan(hijo).flatMap((g) => g.opciones.map((o) => o.id)));
      const antes = v.items.length;
      v.items = v.items.filter((it) => validos.has(it.id));
      const n = antes - v.items.length;
      if (n) SCI.aviso(n === 1 ? `Se quitó 1 ${NOMBRE_NIVEL[hijo.nivel][0]} que ya no corresponde.` : `Se quitaron ${n} ${NOMBRE_NIVEL[hijo.nivel][1]} que ya no corresponden.`);
      repintarCampo(hijo.id);
      depurarDependientes(hijo);
    }
  }
  function cambiarPlan(c, id, poner) {
    const v = valorPlan(c);
    if (poner && !v.items.some((x) => x.id === id)) {
      const op = gruposPlan(c).flatMap((g) => g.opciones).find((o) => o.id === id);
      if (op) v.items.push({ id, texto: conLugar(op.texto) });
    } else if (!poner) v.items = v.items.filter((x) => x.id !== id);
    repintarCampo(c.id);
    depurarDependientes(c);
    cambio();
  }

  // ------------------------------------------------------------------ SCI-214: lista de personal desde el padrón de Cruz Roja
  let PADRON = null;
  const lineaPersona = (p) => `• ${p.nombre}${p.nivel ? " (" + p.nivel + ")" : ""}`;
  const nombreDeLinea = (l) => l.replace(/^\s*[•\-]\s*/, "").replace(/\s*\(.*\)\s*$/, "").trim().toLowerCase();
  function personalHTML(c, ancho) {
    const v = String(DATOS[c.id] || "");
    return `<div class="campo ${ancho}" style="margin-bottom:14px" data-personal="${esc(c.id)}"><span class="campo-titulo">${esc(c.etiqueta)}</span>
      <textarea rows="${Math.max(3, v.split("\n").length + 1)}" data-ruta="${esc(c.id)}" ${SOLO_LECTURA ? "disabled" : ""} placeholder="Un nombre por renglón">${esc(v)}</textarea>
      ${SOLO_LECTURA ? "" : `<button type="button" class="btn btn-borde btn-chico" style="margin-top:6px" data-personal-abrir="${esc(c.id)}">Elegir del personal de Cruz Roja</button>
      <div class="per-picker oculto" data-personal-caja="${esc(c.id)}">
        <input type="search" placeholder="Buscar por nombre, nivel o curso (ej. SCI, triage)" data-personal-buscar="${esc(c.id)}" autocomplete="off">
        <div class="per-lista" data-personal-lista="${esc(c.id)}"><p class="ayuda">Cargando personal…</p></div>
        <button type="button" class="btn btn-oscuro btn-chico" style="margin-top:8px;width:100%" data-personal-abrir="${esc(c.id)}">Listo</button>
      </div>`}
    </div>`;
  }
  function pintarPadron(id) {
    const caja = document.querySelector(`[data-personal-lista="${CSS.escape(id)}"]`);
    if (!caja) return;
    if (!PADRON || !PADRON.length) { caja.innerHTML = `<p class="ayuda">Todavía no hay padrón cargado. La administración lo sube en el menú «Personal». Puedes escribir los nombres arriba.</p>`; return; }
    const q = (document.querySelector(`[data-personal-buscar="${CSS.escape(id)}"]`)?.value || "").trim().toLowerCase();
    const elegidos = new Set(String(DATOS[id] || "").split("\n").map(nombreDeLinea).filter(Boolean));
    let grupo = "", html = "";
    PADRON.forEach((p, i) => {
      if (q && ![p.nombre, p.nivel, p.cursos.join(" ")].join(" ").toLowerCase().includes(q)) return;
      if (p.delegacion !== grupo) { grupo = p.delegacion; html += `<div class="per-grupo">${esc(grupo || "Sin delegación")}${grupo === INFO.incidente.delegacion ? " (delegación del reporte)" : ""}</div>`; }
      html += `<label class="per-op"><input type="checkbox" data-personal-op="${esc(id)}" data-i="${i}" ${elegidos.has(p.nombre.toLowerCase()) ? "checked" : ""}><span>${esc(p.nombre)}<small>${esc([p.nivel, p.cursos.filter((x) => /SCI|Triage|peligrosos|Radio|EDAN|PHTLS/.test(x)).join(", ")].filter(Boolean).join(" · "))}</small></span></label>`;
    });
    caja.innerHTML = html || `<p class="ayuda">Nadie coincide con la búsqueda.</p>`;
  }
  async function abrirPadron(id) {
    const caja = document.querySelector(`[data-personal-caja="${CSS.escape(id)}"]`);
    caja.classList.toggle("oculto");
    if (caja.classList.contains("oculto")) return;
    if (!PADRON) { try { PADRON = await api(`/api/llenar/${encodeURIComponent(TOKEN)}/personal`); } catch { PADRON = []; } }
    pintarPadron(id);
  }
  function marcarPersonal(cb) {
    const id = cb.dataset.personalOp, p = PADRON[Number(cb.dataset.i)];
    let lineas = String(DATOS[id] || "").split("\n").filter((l) => l.trim());
    lineas = lineas.filter((l) => nombreDeLinea(l) !== p.nombre.toLowerCase());
    if (cb.checked) lineas.push(lineaPersona(p));
    DATOS[id] = lineas.join("\n");
    const t = document.querySelector(`[data-personal="${CSS.escape(id)}"] textarea`);
    if (t) { t.value = DATOS[id]; t.rows = Math.max(3, lineas.length + 1); }
    cambio();
  }

  // ------------------------------------------------------------------ persona del organigrama (ej. SCI-211 ¿quién solicitó?)
  function controlPersona(valor, ruta) {
    const gente = (INFO.organigrama || []).filter((e) => e.nombre).map((e) => `${e.nombre} (${e.puesto}${e.etiqueta ? " — " + e.etiqueta : ""})`);
    const enLista = gente.includes(valor);
    const dis = SOLO_LECTURA ? "disabled" : "";
    return `<select data-persona="${esc(ruta)}" ${dis}><option value="">— Elegir del organigrama —</option>
        ${gente.map((g) => `<option ${g === valor ? "selected" : ""}>${esc(g)}</option>`).join("")}
        <option value="__otro" ${valor && !enLista ? "selected" : ""}>Otra persona (escribir)</option></select>
      <input type="text" class="${valor && !enLista ? "" : "oculto"}" style="margin-top:6px" placeholder="Nombre y puesto" data-ruta="${esc(ruta)}" value="${esc(enLista ? "" : valor)}" ${dis} autocomplete="off">`;
  }
  function elegirPersona(sel) {
    const ruta = sel.dataset.persona;
    const input = sel.nextElementSibling;
    const otro = sel.value === "__otro";
    asignarRuta(ruta, otro ? "" : sel.value);
    input.value = "";
    input.classList.toggle("oculto", !otro);
    if (otro) input.focus();
    cambio();
  }

  // ------------------------------------------------------------------ SCI-206: hospitales de la zona
  // Se elige el nombre y se llenan solos ubicación, responsable, servicios y observaciones.
  function controlHospital(c, valor, ruta) {
    const lista = c.hospitales || [];
    const mun = INFO.incidente.delegacion;
    const orden = [mun, ...((c.vecinos || {})[mun] || [])];
    const enCatalogo = lista.some((h) => h.nombre === valor);
    const grupo = (titulo, hs) => hs.length ? `<optgroup label="${esc(titulo)}">${hs.map((h) => `<option value="${esc(h.id)}" ${h.nombre === valor ? "selected" : ""}>${esc(h.nombre)}</option>`).join("")}</optgroup>` : "";
    // Reporte "Estatal": se muestran todos los hospitales, agrupados por municipio
    if (!lista.some((h) => h.municipio === mun)) {
      const muns = [...new Set(lista.map((h) => h.municipio))];
      const dis = SOLO_LECTURA ? "disabled" : "";
      return `<select data-hospital="${esc(ruta)}" ${dis}><option value="">— Elegir hospital —</option>
          ${muns.map((m) => grupo(m, lista.filter((h) => h.municipio === m))).join("")}
          <option value="__otro" ${valor && !enCatalogo ? "selected" : ""}>Otro (escribir nombre)</option></select>
        <input type="text" class="${valor && !enCatalogo ? "" : "oculto"}" style="margin-top:6px" placeholder="Nombre del hospital" data-ruta="${esc(ruta)}" value="${esc(enCatalogo ? "" : valor)}" ${dis} autocomplete="off">`;
    }
    const otros = lista.filter((h) => !orden.includes(h.municipio));
    const dis = SOLO_LECTURA ? "disabled" : "";
    return `<select data-hospital="${esc(ruta)}" ${dis}>
        <option value="">— Elegir hospital —</option>
        ${orden.map((m, i) => grupo(i === 0 ? `${m} (municipio del reporte)` : m, lista.filter((h) => h.municipio === m))).join("")}
        ${grupo("Otros municipios", otros)}
        <option value="__otro" ${valor && !enCatalogo ? "selected" : ""}>Otro (escribir nombre)</option>
      </select>
      <input type="text" class="${valor && !enCatalogo ? "" : "oculto"}" style="margin-top:6px" placeholder="Nombre del hospital" data-ruta="${esc(ruta)}" value="${esc(enCatalogo ? "" : valor)}" ${dis} autocomplete="off">`;
  }
  async function elegirHospital(sel) {
    const ruta = sel.dataset.hospital;            // ej. hospitales.0.nombre
    const base = ruta.split(".").slice(0, 2).join(".");
    const c = defDeRuta(ruta);
    const input = sel.nextElementSibling;
    if (sel.value === "__otro" || !sel.value) {
      asignarRuta(ruta, "");
      input.value = "";
      input.classList.toggle("oculto", sel.value !== "__otro");
      if (sel.value === "__otro") input.focus();
      cambio();
      return;
    }
    const h = (c.hospitales || []).find((x) => x.id === sel.value);
    if (!h) return;
    asignarRuta(ruta, h.nombre);
    asignarRuta(base + ".ubicacion", { texto: h.direccion });
    asignarRuta(base + ".responsable", `Dirección del hospital / Jefatura de Urgencias · Tel. ${h.telefono || "por confirmar"}`);
    asignarRuta(base + ".servicio", h.servicios);
    asignarRuta(base + ".observaciones", h.obs);
    pintarConservandoScroll();
    cambio();
    // Punto en el mapa a partir del nombre o la dirección (OpenStreetMap; sin coordenadas inventadas)
    const punto = await ubicarHospital(h);
    if (leerRuta(ruta) !== h.nombre) return;
    if (punto) fijarPunto(base + ".ubicacion", { lat: punto.lat, lng: punto.lng, origen: "busqueda" }, false, true, h.direccion);
    else SCI.aviso("No se encontró el punto en el mapa. Toca «Buscar lugar» o toca el mapa para ponerlo.", 5000);
  }

  // Se intenta con varias búsquedas (de la más exacta a la más general) dentro de Baja California
  async function ubicarHospital(h) {
    if (Number.isFinite(h.lat) && Number.isFinite(h.lng)) return { lat: h.lat, lng: h.lng };
    const ciudad = h.municipio;
    const calle = h.direccion.split(",")[0].replace(/\(.*?\)/g, "").replace(/\bS\/N\b/gi, "").replace(/\bNo\.\s*/gi, "").trim();
    const colonia = (h.direccion.match(/(Col\.|Fracc\.|Zona)[^,]*/i) || [""])[0].replace(/^(Col\.|Fracc\.)\s*/i, "");
    const consultas = [
      `q=${encodeURIComponent(h.nombre + ", " + ciudad + ", Baja California")}`,
      `q=${encodeURIComponent(h.nombre.replace(/\s+(No\.|—).*$/, "") + " " + ciudad)}`,
      /confirmar/i.test(calle) ? "" : `street=${encodeURIComponent(calle)}&city=${encodeURIComponent(ciudad)}&state=Baja%20California`,
      colonia ? `q=${encodeURIComponent(colonia + ", " + ciudad + ", Baja California")}` : "",
    ].filter(Boolean);
    for (const c of consultas) {
      try {
        const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=mx&accept-language=es&viewbox=-118.6,33.0,-112.5,27.9&bounded=1&${c}`);
        const res = r.ok ? await r.json() : [];
        if (res.length) return { lat: Number(res[0].lat), lng: Number(res[0].lon) };
      } catch { return null; } // sin internet
    }
    return null;
  }

  // ------------------------------------------------------------------ SCI-202 punto 11: sale del SCI-201
  function desde201HTML(c, ancho) {
    const v = DATOS[c.id] && typeof DATOS[c.id] === "object" ? DATOS[c.id] : { extra: typeof DATOS[c.id] === "string" ? DATOS[c.id] : "" };
    DATOS[c.id] = v;
    const base = INFO.desde201?.seguridad || "";
    return `<div class="campo ${ancho}" style="margin-bottom:14px"><span class="campo-titulo">${esc(c.etiqueta)}</span>
      <div class="desde201">${base ? esc(base) : `<span class="ayuda">El SCI-201 todavía no tiene amenazas ni mensaje de seguridad. Aparecerán aquí solos cuando el Comandante los llene.</span>`}</div>
      <small class="ayuda">Viene del SCI-201 (amenazas presentes y mensaje general de seguridad). Se actualiza solo.</small>
      ${SOLO_LECTURA ? (v.extra ? `<div class="desde201" style="margin-top:6px">${esc(v.extra)}</div>` : "")
        : otroHTML(`<label class="campo" style="margin-top:8px"><span>Mensaje adicional para este periodo</span><textarea rows="2" data-ruta="${esc(c.id)}.extra">${esc(v.extra || "")}</textarea></label>`, v.extra, "+ Agregar un mensaje para este periodo")}
    </div>`;
  }

  // ------------------------------------------------------------------ SCI-202 punto 12: clima automático (Open-Meteo, sin llave)
  const CLIMA_WMO = { 0: "Despejado", 1: "Mayormente despejado", 2: "Parcialmente nublado", 3: "Nublado", 45: "Niebla", 48: "Niebla con escarcha", 51: "Llovizna ligera", 53: "Llovizna", 55: "Llovizna intensa", 56: "Llovizna helada", 57: "Llovizna helada intensa", 61: "Lluvia ligera", 63: "Lluvia", 65: "Lluvia intensa", 66: "Lluvia helada", 67: "Lluvia helada intensa", 71: "Nevada ligera", 73: "Nevada", 75: "Nevada intensa", 77: "Granizo fino", 80: "Chubascos ligeros", 81: "Chubascos", 82: "Chubascos fuertes", 85: "Chubascos de nieve", 86: "Chubascos de nieve fuertes", 95: "Tormenta eléctrica", 96: "Tormenta con granizo", 99: "Tormenta fuerte con granizo" };
  const rumbo = (g) => ["N", "NE", "E", "SE", "S", "SO", "O", "NO"][Math.round((((g % 360) + 360) % 360) / 45) % 8];
  function climaHTML(c, ancho) {
    const v = typeof DATOS[c.id] === "string" ? DATOS[c.id] : "";
    return `<div class="campo ${ancho}" style="margin-bottom:14px" data-clima="${esc(c.id)}"><span class="campo-titulo">${esc(c.etiqueta)}</span>
      <textarea rows="6" data-ruta="${esc(c.id)}" ${SOLO_LECTURA ? "disabled" : ""} placeholder="Consultando el clima…">${esc(v)}</textarea>
      ${SOLO_LECTURA ? "" : `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px">
        <button type="button" class="btn btn-borde btn-chico" data-clima-actualizar="${esc(c.id)}">Actualizar clima ahora</button>
        <button type="button" class="btn btn-borde btn-chico" data-clima-gps="${esc(c.id)}">Usar mi ubicación</button>
        <small class="ayuda" data-clima-estado="${esc(c.id)}">Se consulta solo al abrir el formulario, con la ubicación del incidente.</small></div>`}
    </div>`;
  }
  function puntoClima() {
    const co = INFO.desde201?.coordenadas;
    if (co && Number.isFinite(co.lat)) return { lat: co.lat, lng: co.lng, origen: co.origen };
    const centro = CENTROS[INFO.incidente.delegacion];
    return centro ? { lat: centro[0], lng: centro[1], origen: "Centro de " + INFO.incidente.delegacion } : null;
  }
  async function consultarClima(id, punto) {
    const estado = document.querySelector(`[data-clima-estado="${CSS.escape(id)}"]`);
    const caja = document.querySelector(`[data-clima="${CSS.escape(id)}"] textarea`);
    punto = punto || puntoClima();
    if (!punto) { if (estado) estado.textContent = "No hay ubicación: toca «Usar mi ubicación»."; return; }
    if (estado) estado.textContent = "Consultando clima…";
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${punto.lat.toFixed(4)}&longitude=${punto.lng.toFixed(4)}`
        + "&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m"
        + "&hourly=precipitation_probability&daily=temperature_2m_max,temperature_2m_min,uv_index_max&timezone=America%2FTijuana&forecast_days=2";
      const r = await fetch(url);
      if (!r.ok) throw new Error("sin respuesta");
      const d = await r.json();
      const a = d.current;
      const ahora = Date.now();
      const prox = (d.hourly.time || []).map((t, i) => ({ t: new Date(t).getTime(), p: d.hourly.precipitation_probability[i] })).filter((x) => x.t >= ahora - 3600e3 && x.t <= ahora + 12 * 3600e3);
      const lluvia = prox.length ? Math.max(...prox.map((x) => x.p ?? 0)) : null;
      const texto = [
        `Consultado el ${SCI.fecha(new Date())} · ${punto.origen} (${punto.lat.toFixed(4)}, ${punto.lng.toFixed(4)}).`,
        `Ahora: ${CLIMA_WMO[a.weather_code] || "—"}, ${Math.round(a.temperature_2m)} °C (sensación ${Math.round(a.apparent_temperature)} °C), humedad ${a.relative_humidity_2m} %, viento ${Math.round(a.wind_speed_10m)} km/h del ${rumbo(a.wind_direction_10m)}${a.wind_gusts_10m ? `, ráfagas ${Math.round(a.wind_gusts_10m)} km/h` : ""}.`,
        `Próximas 12 h: probabilidad de lluvia de hasta ${lluvia ?? "—"} %. Hoy: máx. ${Math.round(d.daily.temperature_2m_max[0])} °C / mín. ${Math.round(d.daily.temperature_2m_min[0])} °C, índice UV máx. ${Math.round(d.daily.uv_index_max[0] ?? 0)}.`,
        "Fuente: Open-Meteo.",
      ].join("\n");
      DATOS[id] = texto;
      if (caja) caja.value = texto;
      if (estado) estado.textContent = "Clima actualizado.";
      cambio();
    } catch {
      if (estado) estado.textContent = "No se pudo consultar el clima (sin internet). Puedes escribirlo a mano.";
    }
  }
  function climaAlAbrir() {
    if (SOLO_LECTURA) return;
    for (const c of F.campos.filter((x) => x.tipo === "clima")) if (!String(DATOS[c.id] || "").trim()) consultarClima(c.id);
  }

  // El campo "Otro" queda escondido tras un botón (se ve solo si ya tiene algo)
  function otroHTML(html, valor, textoBoton) {
    if (String(valor || "").trim()) return html;
    return `<button type="button" class="otro-boton" data-otro-mostrar="1">${esc(textoBoton)}</button><div class="oculto">${html}</div>`;
  }

  // ------------------------------------------------------------------ bloques plegables
  // Cada formulario se divide en partes cortas; solo una abierta a la vez.
  function campoLleno(c, v) {
    if (c.tipo === "tabla") return Array.isArray(v) && v.some((f) => Object.values(f || {}).some((x) => (x && typeof x === "object" ? (x.texto || Number.isFinite(x.lat)) : String(x || "").trim())));
    if (c.tipo === "casillas") return Array.isArray(v) && v.length > 0;
    if (c.tipo === "firma") return !!(v && (v.nombre || v.trazo));
    if (c.tipo === "ubicacion") return !!(v && typeof v === "object" ? (String(v.texto || "").trim() || Number.isFinite(v.lat)) : String(v || "").trim());
    if (c.tipo === "lista") return !!(v && typeof v === "object" ? ((v.sel || []).length || String(v.otro || "").trim() || String(v.detalle || "").trim()) : String(v || "").trim());
    if (c.tipo === "plan") return !!(v && typeof v === "object" ? ((v.items || []).length || String(v.otro || "").trim()) : String(v || "").trim());
    if (c.tipo === "imagen" && c.id === "organigrama" && INFO.organigramaImagen) return true;
    if (c.tipo === "desde201") return !!(INFO.desde201?.seguridad || (v && String(v.extra || "").trim()));
    return v !== undefined && v !== null && String(v).trim() !== "";
  }
  function estadoBloque(b) {
    const campos = b.campos.map(campoDe).filter((c) => c && c.tipo !== "aviso" && !c.auto && !c.autoApertura && !c.autoSistema);
    const llenos = campos.filter((c) => campoLleno(c, DATOS[c.id])).length;
    return { total: campos.length, llenos, completo: llenos === campos.length };
  }
  function estadoHTML(e) {
    return e.completo ? `<span class="bloque-estado completo" aria-label="Completo">&#10003;</span>`
      : `<span class="bloque-estado ${e.llenos ? "parcial" : ""}">${e.llenos}/${e.total}</span>`;
  }
  function bloquesHTML() {
    const bloques = F.bloques && F.bloques.length ? F.bloques : [{ titulo: "Formulario", campos: F.campos.map((c) => c.id) }];
    if (BLOQUE_ABIERTO === null) {
      const i = bloques.findIndex((b) => !estadoBloque(b).completo);
      BLOQUE_ABIERTO = i < 0 ? 0 : i;
    }
    return bloques.map((b, i) => {
      const abierto = i === BLOQUE_ABIERTO;
      const siguiente = bloques[i + 1];
      return `<section class="bloque ${abierto ? "abierto" : ""}" data-bloque="${i}">
        <button type="button" class="bloque-cab" data-bloque-abrir="${i}" aria-expanded="${abierto}">
          ${estadoHTML(estadoBloque(b))}<span class="bloque-titulo">${esc(b.titulo)}</span><b class="lista-flecha" aria-hidden="true"></b>
        </button>
        <div class="bloque-cuerpo ${abierto ? "" : "oculto"}">
          ${b.campos.map(campoDe).filter(Boolean).map(campoHTML).join("")}
          ${siguiente ? `<button type="button" class="btn btn-borde bloque-sig" data-bloque-abrir="${i + 1}">Continuar: ${esc(siguiente.titulo)}</button>` : ""}
        </div>
      </section>`;
    }).join("");
  }
  function refrescarEstadoBloques() {
    (F.bloques || []).forEach((b, i) => {
      const el = document.querySelector(`[data-bloque="${i}"] .bloque-estado`);
      if (el) el.outerHTML = estadoHTML(estadoBloque(b));
    });
  }
  function abrirBloque(i) {
    BLOQUE_ABIERTO = BLOQUE_ABIERTO === i ? -1 : i;
    document.querySelectorAll("[data-bloque]").forEach((sec) => {
      const esta = Number(sec.dataset.bloque) === BLOQUE_ABIERTO;
      sec.classList.toggle("abierto", esta);
      sec.querySelector(".bloque-cuerpo").classList.toggle("oculto", !esta);
      sec.querySelector(".bloque-cab").setAttribute("aria-expanded", String(esta));
    });
    const sec = document.querySelector(`[data-bloque="${BLOQUE_ABIERTO}"]`);
    if (sec) {
      // Los mapas que ya existían necesitan recalcular su tamaño al mostrarse
      setTimeout(() => { for (const m of Object.values(MAPAS)) if (m && m.mapa && sec.contains(m.mapa.getContainer())) m.mapa.invalidateSize(); }, 50);
      sec.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function filaHTML(c, fila, n) {
    return `<div class="fila-tarjeta">
      <div class="num">Renglón ${n + 1}</div>
      ${SOLO_LECTURA ? "" : `<button type="button" class="btn btn-peligro btn-chico quitar" data-fila-quitar="${esc(c.id)}" data-n="${n}">Quitar</button>`}
      <div class="rejilla-fila">${(c.columnas || []).map((col) => `<label class="campo"><span>${esc(col.etiqueta)}</span>${controlSimple(col, fila?.[col.id] ?? "", `${c.id}.${n}.${col.id}`)}</label>`).join("")}</div>
    </div>`;
  }

  function pintar() {
    const a = INFO.asignacion;
    const i = INFO.incidente;
    destruirMapas();
    $("cuerpo").innerHTML = `
      ${SOLO_LECTURA ? `<div class="cinta-lectura">${i.estado !== "activo" ? "Este reporte ya fue cerrado. Solo puedes consultarlo." : "Ya marcaste esta sección como terminada. Si necesitas corregir algo, pide a la administración que la reabra."}</div>` : ""}
      <div class="form-titulo">
        <div class="codigo">FORMULARIO ${esc(F.codigo)}</div>
        <h2>${esc(F.titulo)}${a.etiqueta ? ` — ${esc(a.etiqueta)}` : ""}</h2>
        <div class="ayuda">${esc(i.delegacion)} · ${esc(i.lugar || "")}<br>Responsable: <b>${esc(a.responsable?.nombre || "—")}</b> · ${esc(F.responsableSugerido)}</div>
      </div>
      <form class="form-bloques" id="formSCI" onsubmit="return false">${bloquesHTML()}</form>
      <datalist id="dl-hospitales"></datalist><datalist id="dl-unidades"></datalist><datalist id="dl-personal"></datalist><datalist id="dl-canales"></datalist>`;
    activarFirmas();
    iniciarMapas();
  }

  // ------------------------------------------------------------------ edición
  // Escribe un valor en DATOS siguiendo una ruta tipo "tabla.0.columna.texto"
  function asignarRuta(ruta, valor) {
    const partes = ruta.split(".");
    let obj = DATOS;
    for (let i = 0; i < partes.length - 1; i++) {
      const k = partes[i];
      const siguienteEsIndice = /^\d+$/.test(partes[i + 1]);
      if (obj[k] === undefined || obj[k] === null || typeof obj[k] !== "object") obj[k] = siguienteEsIndice ? [] : {};
      obj = obj[k];
    }
    obj[partes[partes.length - 1]] = valor;
  }
  function leerRuta(ruta) {
    return ruta.split(".").reduce((o, k) => (o == null ? undefined : o[k]), DATOS);
  }
  function cambio() {
    refrescarEstadoBloques();
    sucio = true;
    marcar("Cambios sin guardar…");
    guardarLocal();
    programarGuardado(2500);
  }
  function programarGuardado(ms) {
    clearTimeout(temporizador);
    temporizador = setTimeout(() => guardar(false), ms);
  }

  document.addEventListener("input", (e) => {
    const el = e.target;
    if (SOLO_LECTURA) return;
    if (el.dataset.personalBuscar) { pintarPadron(el.dataset.personalBuscar); return; }
    if (el.dataset.planTexto) {
      const it = valorPlan(campoDe(el.dataset.planTexto)).items.find((x) => x.id === el.dataset.pid);
      if (it) { it.texto = el.value; cambio(); }
      return;
    }
    if (el.dataset.ruta) {
      asignarRuta(el.dataset.ruta, el.dataset.tipo === "fechahora" ? desdeLocalInput(el.value) : el.value);
      cambio();
      refrescarChips(el.dataset.ruta);
      if (el.dataset.ruta.endsWith(".texto")) TEXTO_AUTOMATICO.delete(el.dataset.ruta.slice(0, -6)); // ya lo escribió la persona
      if (el.dataset.catalogo && el.value.length >= 2) sugerir(el.dataset.catalogo, el.value);
      if (el.dataset.ruta.endsWith(".otro") && campoDe(el.dataset.ruta.split(".")[0])?.tipo === "lista") refrescarLista(el.dataset.ruta.split(".")[0]);
    }
  });
  document.addEventListener("change", async (e) => {
    const el = e.target;
    if (SOLO_LECTURA) return;
    if (el.dataset.listaOp) { marcarOpcionLista(el); return; }
    if (el.dataset.hospital) { elegirHospital(el); return; }
    if (el.dataset.persona) { elegirPersona(el); return; }
    if (el.dataset.personalOp) { marcarPersonal(el); return; }
    if (el.dataset.planOp) { cambiarPlan(campoDe(el.dataset.planOp), el.value, el.checked); return; }
    if (el.dataset.casilla) {
      const id = el.dataset.casilla;
      DATOS[id] = [...document.querySelectorAll(`[data-casilla="${CSS.escape(id)}"]:checked`)].map((x) => x.value);
      cambio();
    }
    if (el.dataset.ruta && el.tagName === "SELECT") {
      asignarRuta(el.dataset.ruta, el.value);
      // Si otra columna depende de esta (Tipo según Clase), se limpia y se vuelve a dibujar
      const p = el.dataset.ruta.split(".");
      const tabla = p.length === 3 ? F.campos.find((x) => x.id === p[0]) : null;
      const dependientes = tabla ? (tabla.columnas || []).filter((col) => col.opcionesSegun && col.opcionesSegun.columna === p[2]) : [];
      if (dependientes.length) { for (const col of dependientes) asignarRuta(`${p[0]}.${p[1]}.${col.id}`, ""); pintarConservandoScroll(); }
      cambio();
    }
    if (el.dataset.imagen) await subirImagen(el.dataset.imagen, el.files[0]);
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b && b.dataset.bloqueAbrir !== undefined) { abrirBloque(Number(b.dataset.bloqueAbrir)); return; } // también en solo lectura
    if (!b || SOLO_LECTURA) return;
    if (b.dataset.ubicGps) { usarGPS(b.dataset.ubicGps, b); return; }
    if (b.dataset.ubicAbrir) {
      const caja = document.querySelector(`[data-ubic-caja="${CSS.escape(b.dataset.ubicAbrir)}"]`);
      caja.classList.toggle("oculto");
      caja.querySelector("input")?.focus();
      return;
    }
    if (b.dataset.ubicBuscar) { buscarLugar(b.dataset.ubicBuscar); return; }
    if (b.dataset.ubicQuitar) { quitarPunto(b.dataset.ubicQuitar); return; }
    if (b.dataset.chip) { tocarChip(b); return; }
    if (b.dataset.otroMostrar) { const caja = b.nextElementSibling; caja.classList.remove("oculto"); b.remove(); caja.querySelector("input,textarea")?.focus(); return; }
    if (b.dataset.listaAbrir) { abrirLista(b.dataset.listaAbrir); return; }
    if (b.dataset.personalAbrir) { abrirPadron(b.dataset.personalAbrir); return; }
    if (b.dataset.climaActualizar) { consultarClima(b.dataset.climaActualizar); return; }
    if (b.dataset.climaGps) {
      const id = b.dataset.climaGps;
      if (!navigator.geolocation) { SCI.aviso("Este teléfono no permite usar la ubicación."); return; }
      navigator.geolocation.getCurrentPosition((p) => consultarClima(id, { lat: p.coords.latitude, lng: p.coords.longitude, origen: "Ubicación del teléfono" }), () => SCI.aviso("No se pudo obtener tu ubicación."), { enableHighAccuracy: true, timeout: 15000 });
      return;
    }
    if (b.dataset.planQuitar) { cambiarPlan(campoDe(b.dataset.planQuitar), b.dataset.pid, false); return; }
    if (b.dataset.grupoAbrir) {
      // Un grupo abierto a la vez, para que el cuadro quede pequeño
      const grupo = b.closest("[data-lista-grupo]");
      const abrir = b.getAttribute("aria-expanded") !== "true";
      grupo.parentElement.querySelectorAll("[data-lista-grupo]").forEach((g) => {
        const esta = g === grupo && abrir;
        g.querySelector(".lista-grupo-ops").classList.toggle("oculto", !esta);
        g.querySelector("[data-grupo-abrir]")?.setAttribute("aria-expanded", String(esta));
        g.classList.toggle("abierto", esta);
      });
      return;
    }
    if (b.dataset.listaCerrar) { abrirLista(b.dataset.listaCerrar, false); return; }
    if (b.dataset.ahora) {
      asignarRuta(b.dataset.ahora, new Date().toISOString());
      b.previousElementSibling.value = aLocalInput(new Date());
      cambio();
    }
    if (b.dataset.filaAgregar) {
      const id = b.dataset.filaAgregar;
      // Columnas que se llenan con la hora actual al agregar el renglón
      const nueva = {};
      for (const col of campoDe(id)?.columnas || []) if (col.ahoraAlAgregar) nueva[col.id] = new Date().toISOString();
      DATOS[id] = [...(Array.isArray(DATOS[id]) ? DATOS[id] : []), nueva];
      pintarConservandoScroll();
      cambio();
      const cont = document.querySelector(`[data-tabla="${CSS.escape(id)}"]`);
      cont?.lastElementChild?.querySelector("input,textarea,select")?.focus();
    }
    if (b.dataset.filaQuitar) {
      if (!confirm("¿Quitar este renglón?")) return;
      DATOS[b.dataset.filaQuitar].splice(Number(b.dataset.n), 1);
      pintarConservandoScroll();
      cambio();
    }
    if (b.dataset.imagenQuitar) { DATOS[b.dataset.imagenQuitar] = ""; pintarConservandoScroll(); cambio(); }
    if (b.dataset.firmaBorrar) { DATOS[b.dataset.firmaBorrar] = { ...(DATOS[b.dataset.firmaBorrar] || {}), trazo: "", fecha: "" }; pintarConservandoScroll(); cambio(); }
    if (b.dataset.firmaLimpiar) { const cv = document.querySelector(`canvas[data-firma="${CSS.escape(b.dataset.firmaLimpiar)}"]`); cv?.getContext("2d").clearRect(0, 0, cv.width, cv.height); cv && (cv.dataset.trazos = "0"); }
    if (b.dataset.firmaOk) {
      const id = b.dataset.firmaOk;
      const cv = document.querySelector(`canvas[data-firma="${CSS.escape(id)}"]`);
      if (!cv || cv.dataset.trazos === "0" || !cv.dataset.trazos) { SCI.aviso("Primero firma en el recuadro."); return; }
      DATOS[id] = { ...(DATOS[id] || {}), trazo: cv.toDataURL("image/png"), fecha: new Date().toISOString() };
      pintarConservandoScroll();
      cambio();
    }
  });

  document.addEventListener("click", (e) => {
    const li = e.target.closest("li[data-ubic-elegir]");
    if (!li || SOLO_LECTURA) return;
    const x = (UBIC_RESULTADOS[li.dataset.ubicElegir] || [])[Number(li.dataset.i)];
    if (x) {
      const ruta = li.dataset.ubicElegir;
      crearMapaSiFalta(ruta);
      fijarPunto(ruta, { lat: Number(x.lat), lng: Number(x.lon), origen: "busqueda" }, false, true, x.display_name.split(",").slice(0, 3).join(","));
      li.closest("ul").innerHTML = "";
      document.querySelector(`[data-ubic-caja="${CSS.escape(ruta)}"]`)?.classList.add("oculto");
    }
  });
  // Tocar fuera de una lista abierta la cierra
  document.addEventListener("click", (e) => {
    const abierta = document.querySelector("[data-lista].abierta");
    if (abierta && !abierta.contains(e.target)) abrirLista("", false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.dataset && e.target.dataset.ubicQ) { e.preventDefault(); buscarLugar(e.target.dataset.ubicQ); }
  });

  function pintarConservandoScroll() { const y = window.scrollY; pintar(); window.scrollTo(0, y); }

  // ------------------------------------------------------------------ firmas (dedo / mouse)
  function activarFirmas() {
    document.querySelectorAll("canvas[data-firma]").forEach((cv) => {
      const r = cv.getBoundingClientRect();
      cv.width = Math.max(300, Math.round(r.width));
      cv.height = 150;
      const ctx = cv.getContext("2d");
      ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.strokeStyle = "#0d1b3e";
      let dibujando = false;
      const pos = (e) => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) * (cv.width / b.width), (e.clientY - b.top) * (cv.height / b.height)]; };
      cv.addEventListener("pointerdown", (e) => { dibujando = true; cv.setPointerCapture(e.pointerId); const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y); cv.dataset.trazos = String(Number(cv.dataset.trazos || 0) + 1); });
      cv.addEventListener("pointermove", (e) => { if (!dibujando) return; const [x, y] = pos(e); ctx.lineTo(x, y); ctx.stroke(); });
      ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => cv.addEventListener(ev, () => { dibujando = false; }));
    });
  }

  // ------------------------------------------------------------------ imágenes
  async function reducirImagen(archivo) {
    // Fotos del celular pesan mucho: se reducen a 1600 px antes de subir
    try {
      const bmp = await createImageBitmap(archivo);
      const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const cv = document.createElement("canvas");
      cv.width = Math.round(bmp.width * escala); cv.height = Math.round(bmp.height * escala);
      cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
      return await new Promise((ok) => cv.toBlob((b) => ok(b || archivo), "image/jpeg", 0.82));
    } catch { return archivo; }
  }
  async function subirImagen(id, archivo) {
    if (!archivo) return;
    marcar("Subiendo imagen…");
    try {
      const fd = new FormData();
      fd.append("imagen", await reducirImagen(archivo), "foto.jpg");
      const r = await fetch(`/api/llenar/${encodeURIComponent(TOKEN)}/imagen`, { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "No se pudo subir");
      DATOS[id] = d.url;
      pintarConservandoScroll();
      cambio();
    } catch (e) { SCI.aviso(e.message); marcar("Error al subir la imagen"); }
  }

  // ------------------------------------------------------------------ catálogos (SQL Server)
  const cacheSug = {};
  let tSug;
  function sugerir(tipo, q) {
    clearTimeout(tSug);
    tSug = setTimeout(async () => {
      const k = tipo + "|" + q.toLowerCase();
      try {
        const lista = cacheSug[k] || (cacheSug[k] = await api(`/api/llenar/${encodeURIComponent(TOKEN)}/catalogo/${tipo}?q=${encodeURIComponent(q)}`));
        const dl = document.getElementById("dl-" + tipo);
        if (dl) dl.innerHTML = lista.map((x) => `<option value="${esc(x.texto)}">`).join("");
      } catch {}
    }, 250);
  }

  // ------------------------------------------------------------------ guardar
  async function guardar(terminar) {
    if (SOLO_LECTURA || guardando) { if (guardando) programarGuardado(1500); return false; }
    if (!sucio && !terminar) return true;
    guardando = true;
    clearTimeout(temporizador);
    marcar("Guardando…");
    const enviado = JSON.stringify(DATOS);
    try {
      const r = await api(`/api/llenar/${encodeURIComponent(TOKEN)}`, { method: "PUT", body: JSON.stringify({ datos: DATOS, version: VERSION, terminar }) });
      VERSION = r.version;
      if (JSON.stringify(DATOS) === enviado) { sucio = false; borrarLocal(); } else guardarLocal();
      marcar(`Guardado ${new Date().toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })} · ${r.avance}%`);
      if (terminar) {
        SOLO_LECTURA = true;
        INFO.asignacion.estado = "terminado";
        $("barraGuardar").classList.add("oculto");
        pintar();
        window.scrollTo(0, 0);
        SCI.aviso("¡Listo! Tu sección quedó entregada. Gracias.", 5000);
      }
      return true;
    } catch (e) {
      if (e.status === 409) {
        SCI.aviso(e.message, 5000);
        VERSION = e.datos.version; DATOS = e.datos.datos || {}; sucio = false; borrarLocal();
        pintarConservandoScroll();
        marcar("Se cargó la versión más reciente");
      } else if (e.status === 423) {
        SCI.aviso(e.message, 5000);
        SOLO_LECTURA = true; $("barraGuardar").classList.add("oculto"); pintar();
      } else {
        marcar("Sin conexión — guardado en este teléfono, se reintentará");
        programarGuardado(8000);
      }
      return false;
    } finally { guardando = false; }
  }

  $("btnGuardar").addEventListener("click", () => { sucio = true; guardar(false); });
  $("btnTerminar").addEventListener("click", async () => {
    if (!confirm("¿Terminar y entregar esta sección? Ya no podrás editarla (la administración puede reabrirla).")) return;
    sucio = true;
    await guardar(true);
  });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && sucio) guardar(false); });
  window.addEventListener("online", () => { if (sucio) guardar(false); });
  window.addEventListener("beforeunload", (e) => { if (sucio && !SOLO_LECTURA) { guardarLocal(); e.preventDefault(); e.returnValue = ""; } });

  // Si el triage manda víctimas nuevas mientras el formulario está abierto
  setInterval(async () => {
    if (!F?.recibeTriage || document.visibilityState !== "visible") return;
    try {
      const r = await api(`/api/llenar/${encodeURIComponent(TOKEN)}${SUFIJO_VISTA}`);
      if ((r.victimas || []).length !== (INFO.victimas || []).length) {
        INFO.victimas = r.victimas;
        if (!document.activeElement || document.activeElement === document.body) pintarConservandoScroll();
        SCI.aviso("Llegaron víctimas nuevas desde la app de triage.");
      }
    } catch {}
  }, 20000);

  cargar();
})();
