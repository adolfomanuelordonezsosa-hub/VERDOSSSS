// =====================================================================
//  DEFINICIÓN DE LOS FORMULARIOS SCI (NOM-010 / Socorros)
// ---------------------------------------------------------------------
//  Todo el sistema (pantallas de llenado, Word final, progreso) se arma
//  a partir de esta lista. Para agregar un campo o un formulario nuevo
//  basta con editar este archivo: no hay que tocar las pantallas.
//
//  Tipos de campo disponibles:
//    texto      -> una línea
//    area       -> varias líneas
//    numero     -> número
//    fechahora  -> fecha y hora
//    seleccion  -> una opción de "opciones"
//    casillas   -> varias opciones marcables de "opciones"
//    tabla      -> filas con "columnas" (cada columna tiene tipo propio)
//    imagen     -> foto / croquis subido desde el celular
//    firma      -> nombre + firma dibujada con el dedo
//    ubicacion  -> descripción + punto en el mapa (GPS del celular o búsqueda)
//    lista      -> recuadro que despliega una lista de opciones por grupos
//                  (ver config/evaluacionInicial.js), con "Otro"
//    desde201   -> texto que sale solo del SCI-201 (más un agregado opcional)
//    clima      -> pronóstico del tiempo consultado al abrir (Open-Meteo)
//    plan       -> objetivos → estrategias → tácticas encadenados
//                  (ver config/planOperativo.js)
//
//  "auto": "incidente.nombre" (u otro dato) rellena el campo solo con la
//  información del incidente y lo deja bloqueado.
//  "catalogo": "hospitales" sugiere valores que vienen de SQL Server.
//  "ancho": "medio" pone dos campos lado a lado.
//  "firmaDe" / "sugerirDe": el nombre se llena solo con quien ocupa ese
//  puesto en el organigrama del incidente (ej. "CI", "JSO") o con el
//  responsable de la sección ("responsable", "responsable.posicion").
// =====================================================================

const EVAL = require("./evaluacionInicial");
const PLAN = require("./planOperativo");
const HOSP = require("./hospitalesBC");

const NOMBRE = { id: "nombreIncidente", etiqueta: "Nombre del Incidente", tipo: "texto", auto: "incidente.nombre", ancho: "medio" };
// La fecha/hora de preparación se registra SOLA la primera vez que el
// responsable abre su QR (cada sección tiene la suya) y no se puede editar.
const FECHA_PREP = (n) => ({ id: "fechaPrep", etiqueta: n ? `${n}. Fecha y hora de preparación` : "Fecha y hora de preparación", tipo: "fechahora", autoApertura: true, ancho: "medio" });
// Periodo operacional: el número lo pone el sistema (1, y sube cuando la
// administración inicia un nuevo periodo); el inicio es la misma fecha y hora
// de preparación; el fin lo eligen o se pone solo al terminar el formulario.
const PERIODO = (a, b, c) => [
  { id: "periodo", etiqueta: `${a}. Periodo Operacional No.`, tipo: "numero", ancho: "tercio", autoSistema: "periodo" },
  { id: "periodoInicio", etiqueta: `${b}. Fecha/Hora inicio del periodo`, tipo: "fechahora", ancho: "tercio", autoSistema: "inicioPeriodo" },
  { id: "periodoFin", etiqueta: `${c}. Fecha/Hora fin del periodo`, tipo: "fechahora", ancho: "tercio", finPeriodo: true },
];

// Instituciones que suelen participar en incidentes en Baja California
const INSTITUCIONES = [
  "Cruz Roja Mexicana", "Bomberos", "Protección Civil Municipal", "Protección Civil Estatal",
  "Policía Municipal", "Policía Estatal", "Guardia Nacional", "SEDENA", "SEMAR",
  "IMSS-Bienestar / Secretaría de Salud", "IMSS", "ISSSTE", "Ambulancias privadas",
  "Grupo voluntario de rescate", "Otra",
];
// SCI-211: clase de recurso y, según la clase, su tipo
const CLASES_211 = {
  "Ambulancia": ["Urgencias básicas", "Urgencias avanzadas", "Terapia intensiva", "Traslado", "Otro"],
  "Unidad de rescate": ["Rescate urbano", "Rescate acuático", "Rescate en montaña / alturas", "Materiales peligrosos", "Otro"],
  "Personal": ["Recurso simple", "Equipo de intervención", "Fuerza de tarea", "Otro"],
  "Vehículo de apoyo": ["Pick-up", "Camión de carga", "Unidad de mando / comunicaciones", "Vehículo todo terreno", "Otro"],
  "Equipo de comunicaciones": ["Radio portátil", "Radio base", "Repetidor", "Teléfono satelital", "Otro"],
  "Equipo e insumos médicos": ["Botiquín / kit de trauma", "Oxígeno", "Camillas", "Insumos de triage", "Otro"],
  "Agua, víveres y abrigo": ["Agua", "Víveres", "Cobijas", "Kits de higiene", "Otro"],
  "Otro": ["Otro"],
};
// SCI-214: eventos más comunes (se tocan para agregarlos)
const EVENTOS_214 = [
  "Llegada al incidente", "Reporte de situación al Puesto de Comando", "Reunión de planificación / briefing",
  "Asignación de tareas al personal", "Inicio de triage", "Instalación del ACV", "Paciente trasladado a hospital",
  "Solicitud de recursos adicionales", "Llegada de recursos solicitados", "Cambio de turno / relevo",
  "Lesión o incidente del personal", "Cambio en las condiciones de seguridad", "Comunicación con Centro Regulador / C5",
  "Desmovilización de recursos", "Retiro del incidente",
];

const FORMULARIOS = [
  {
    codigo: "SCI-201",
    titulo: "Resumen del Incidente",
    responsableSugerido: "Comandante del Incidente",
    seccion: "Mando",
    campos: [
      { ...NOMBRE, etiqueta: "1. Nombre del Incidente" },
      FECHA_PREP(2),
      { id: "lugar", etiqueta: "3. Lugar del Incidente", tipo: "texto", auto: "incidente.lugar" },
      EVAL.NATURALEZA,
      EVAL.AMENAZAS,
      EVAL.AREAS_AFECTADAS,
      EVAL.AISLAMIENTO,
      PLAN.OBJETIVOS_CAMPO,
      PLAN.ESTRATEGIAS_CAMPO,
      PLAN.TACTICAS_CAMPO,
      { id: "ubicacionPC", etiqueta: "8. Ubicación del Puesto de Comando (PC)", tipo: "ubicacion", ancho: "medio" },
      { id: "ubicacionAE", etiqueta: "9. Ubicación del Área de Espera (AE)", tipo: "ubicacion", ancho: "medio" },
      { id: "rutaIngreso", etiqueta: "10. Ruta de ingreso", tipo: "ubicacion", ancho: "medio" },
      { id: "rutaEgreso", etiqueta: "11. Ruta de egreso", tipo: "ubicacion", ancho: "medio" },
      PLAN.MENSAJE_CAMPO,
      { id: "canales", etiqueta: "13. Distribución de canales de comunicación", tipo: "area", ancho: "medio" },
      { id: "croquis", etiqueta: "15. Mapa situacional o croquis del incidente", tipo: "imagen" },
      { id: "organigrama", etiqueta: "18. Organigrama actual de la estructura", tipo: "imagen" },
      { id: "firmaCI", etiqueta: "14. Comandante del Incidente (nombre, apellidos y firma)", tipo: "firma", firmaDe: "CI" },
    ],
  },
  {
    codigo: "SCI-202",
    titulo: "Plan de Acción del Incidente (PAI)",
    responsableSugerido: "Jefe de la Sección de Planificación",
    seccion: "Planificación",
    campos: [
      { ...NOMBRE, etiqueta: "1. Nombre del Incidente" },
      FECHA_PREP(2),
      ...PERIODO(3, 4, 5),
      {
        id: "plan", etiqueta: "6–10. Objetivos, estrategias, tácticas y recursos requeridos", tipo: "tabla",
        columnas: [
          { id: "objetivo", etiqueta: "6. Objetivo(s)", tipo: "area" },
          { id: "estrategia", etiqueta: "7. Estrategia(s)", tipo: "area" },
          { id: "tactica", etiqueta: "8. Táctica(s)", tipo: "area" },
          { id: "recursos", etiqueta: "9. Cantidad de recursos (en sitio / por solicitar)", tipo: "texto" },
          { id: "asignacion", etiqueta: "10. Asignación / Ubicación", tipo: "texto" },
        ],
      },
      // Sale solo del SCI-201 (amenazas + mensaje de seguridad); se puede agregar algo para este periodo
      { id: "mensajeSeguridad", etiqueta: "11. Mensaje general de seguridad de acuerdo a las amenazas identificadas", tipo: "desde201" },
      // Se consulta solo al abrir el formulario, con la ubicación del incidente
      { id: "pronostico", etiqueta: "12. Pronóstico del tiempo", tipo: "clima" },
      { id: "firmaPrepara", etiqueta: "13. Preparado por Jefe de Planificación (nombre y firma)", tipo: "firma", ancho: "medio", firmaDe: "JSP" },
      { id: "firmaAprueba", etiqueta: "14. Aprobado por Comandante del Incidente (firma)", tipo: "firma", ancho: "medio", firmaDe: "CI" },
    ],
  },
  {
    codigo: "SCI-204",
    titulo: "Asignaciones Tácticas",
    responsableSugerido: "Jefe de la Sección de Operaciones / Supervisores",
    seccion: "Operaciones",
    multiple: true, // se pueden crear varias (una por división / grupo)
    campos: [
      { ...NOMBRE, etiqueta: "1. Nombre del Incidente" },
      FECHA_PREP(2),
      ...PERIODO(3, 4, 5),
      {
        id: "posicion", etiqueta: "6. Posición en la Sección de Operaciones", tipo: "seleccion",
        opciones: ["Jefe Sección", "Coord. Rama", "Sup. División", "Sup. Grupo", "Líder Fuerza Tarea", "Líder Eq. Intervención", "Líder Recurso Simple", "Encargado"],
        ancho: "medio",
      },
      { id: "puestoEspecifico", etiqueta: "6. Nombre específico del puesto / área", tipo: "texto", ancho: "medio" },
      {
        id: "recursos", etiqueta: "7. Recursos asignados y tácticas", tipo: "tabla",
        columnas: [
          { id: "responsable", etiqueta: "Nombre del responsable bajo su cargo", tipo: "texto", catalogo: "personal" },
          { id: "posicion", etiqueta: "Posición a desempeñar", tipo: "texto" },
          { id: "asignacion", etiqueta: "Asignación táctica", tipo: "texto" },
          { id: "ubicacion", etiqueta: "Ubicación", tipo: "ubicacion" },
          { id: "personas", etiqueta: "No. personas a cargo", tipo: "numero" },
          { id: "observaciones", etiqueta: "Observaciones", tipo: "texto" },
        ],
      },
      { id: "firmaPrepara", etiqueta: "8. Preparado por (nombre y firma)", tipo: "firma", ancho: "medio", firmaDe: "responsable" },
      { id: "firmaAprueba", etiqueta: "9. Aprobado por Jefe Sección de Operaciones (firma)", tipo: "firma", ancho: "medio", firmaDe: "JSO" },
    ],
  },
  {
    codigo: "SCI-205",
    titulo: "Plan de Comunicaciones",
    responsableSugerido: "Líder de la Unidad de Comunicaciones (LUCO)",
    seccion: "Logística",
    campos: [
      { ...NOMBRE, etiqueta: "1. Nombre del Incidente" },
      FECHA_PREP(2),
      ...PERIODO(3, 4, 5),
      {
        id: "canales", etiqueta: "Distribución de canales de comunicación", tipo: "tabla",
        columnas: [
          { id: "sistema", etiqueta: "6. Sistema / Equipo", tipo: "texto" },
          { id: "canal", etiqueta: "7. Canal", tipo: "texto", catalogo: "canales" },
          { id: "asignadoA", etiqueta: "8. Asignado a", tipo: "texto", catalogo: "personal" },
          { id: "ubicacion", etiqueta: "9. Ubicación", tipo: "ubicacion" },
          { id: "observaciones", etiqueta: "10. Observaciones", tipo: "texto" },
        ],
      },
      { id: "firmaLUCO", etiqueta: "11. Preparado por el LUCO (nombre, apellidos y firma)", tipo: "firma", firmaDe: "U-COM" },
    ],
  },
  {
    codigo: "SCI-206",
    titulo: "Plan Médico",
    responsableSugerido: "Líder de la Unidad Médica",
    seccion: "Logística",
    campos: [
      { ...NOMBRE, etiqueta: "1. Nombre del Incidente" },
      FECHA_PREP(2),
      { id: "preparaNombre", etiqueta: "3. Nombre y posición de quien prepara", tipo: "texto", sugerirDe: "responsable+posicion" },
      ...PERIODO(4, 5, 6),
      {
        id: "instalaciones", etiqueta: "A. Instalaciones de asistencia médica en el incidente (UM)", tipo: "tabla",
        columnas: [
          { id: "nombre", etiqueta: "7. Nombre", tipo: "texto" },
          { id: "ubicacion", etiqueta: "8. Ubicación geográfica", tipo: "ubicacion" },
          { id: "responsable", etiqueta: "9. Responsable y contacto", tipo: "texto" },
          { id: "servicio", etiqueta: "10. Tipo de servicio que presta", tipo: "texto" },
          { id: "observaciones", etiqueta: "11. Observaciones", tipo: "texto" },
        ],
      },
      {
        id: "hospitales", etiqueta: "C. Hospitales de potencial derivación de víctimas", tipo: "tabla",
        columnas: [
          // Se elige el hospital (los del municipio del reporte primero) y lo demás se llena solo
          { id: "nombre", etiqueta: "17. Nombre hospital", tipo: "hospital", hospitales: HOSP.HOSPITALES, vecinos: HOSP.VECINOS },
          { id: "ubicacion", etiqueta: "18. Ubicación geográfica", tipo: "ubicacion" },
          { id: "responsable", etiqueta: "19. Responsable y contacto", tipo: "texto" },
          { id: "servicio", etiqueta: "20. Tipo de servicio disponible", tipo: "texto" },
          { id: "observaciones", etiqueta: "21. Observaciones", tipo: "area", sugeridas: HOSP.OBS_HOSPITAL },
        ],
      },
      { id: "notas", etiqueta: "22. Notas adicionales", tipo: "area" },
      { id: "firmaUM", etiqueta: "23. Firma del Líder de la Unidad Médica", tipo: "firma", firmaDe: "U-MED" },
    ],
  },
  {
    codigo: "SCI-207",
    titulo: "Registro de Víctimas",
    responsableSugerido: "Encargado del ACV / Líder de la Unidad Médica",
    seccion: "Operaciones",
    recibeTriage: true, // las víctimas que manda la app de triage aparecen aquí solas
    campos: [
      { ...NOMBRE, etiqueta: "1. Nombre del Incidente" },
      { id: "lugarRegistro", etiqueta: "2. Lugar de registro", tipo: "seleccion", opciones: ["ACV", "Unidad Médica", "Otro"], ancho: "medio" },
      { id: "lugarOtro", etiqueta: "2. Otro (especifique)", tipo: "texto", ancho: "medio" },
      { id: "responsablePosicion", etiqueta: "3. Nombre del responsable de la posición", tipo: "texto", sugerirDe: "ACV" },
      {
        id: "pacientes", etiqueta: "Registro de pacientes y clasificación triage", tipo: "tabla",
        columnas: [
          { id: "nombre", etiqueta: "4. Nombre del paciente", tipo: "texto" },
          { id: "sexo", etiqueta: "5. Sexo", tipo: "seleccion", opciones: ["M", "F", "No determinado"] },
          { id: "edad", etiqueta: "6. Edad", tipo: "texto" },
          { id: "triage", etiqueta: "7. Clasificación (triage)", tipo: "seleccion", opciones: ["Rojo", "Amarillo", "Verde", "Negro"] },
          { id: "lugarTraslado", etiqueta: "8. Lugar de traslado / atendido en sitio", tipo: "texto", catalogo: "hospitales" },
          { id: "trasladadoPor", etiqueta: "9. Trasladado por / no req.", tipo: "texto", catalogo: "unidades" },
          { id: "fechaHora", etiqueta: "10. Fecha y hora", tipo: "fechahora" },
        ],
      },
      { id: "firmaElaboro", etiqueta: "Nombre y firma de quien lo elaboró (Encargado del ACV y/o Líder de la Unidad Médica)", tipo: "firma", firmaDe: "ACV" },
    ],
  },
  {
    codigo: "SCI-211",
    titulo: "Registro y Control de Recursos",
    responsableSugerido: "Líder de la Unidad de Recursos / Registrador",
    seccion: "Planificación",
    campos: [
      { ...NOMBRE },
      FECHA_PREP(null),
      { id: "lugarRegistro", etiqueta: "Lugar de registro", tipo: "seleccion", opciones: ["Área de Espera (AE)", "Puesto de Comando (PC)", "Otro"], ancho: "medio" },
      { id: "lugarOtro", etiqueta: "Otro (especifique)", tipo: "texto", ancho: "medio" },
      {
        id: "recursos", etiqueta: "Control de recursos (personal y equipamiento)", tipo: "tabla",
        columnas: [
          { id: "solicito", etiqueta: "1. Solic. ¿por quién?", tipo: "persona" },
          { id: "fechaSol", etiqueta: "2. Fecha/Hora sol.", tipo: "fechahora", ahoraAlAgregar: true },
          { id: "clase", etiqueta: "3. Clase", tipo: "seleccion", opciones: Object.keys(CLASES_211) },
          { id: "tipo", etiqueta: "4. Tipo", tipo: "seleccion", opcionesSegun: { columna: "clase", mapa: CLASES_211 } },
          { id: "arribo", etiqueta: "5. Arribo real", tipo: "fechahora" },
          { id: "institucion", etiqueta: "6. Institución", tipo: "seleccion", opciones: INSTITUCIONES },
          { id: "matricula", etiqueta: "7. Matrícula / No. económico", tipo: "texto", catalogo: "unidades" },
          { id: "personal", etiqueta: "8. No. pers.", tipo: "numero" },
          { id: "estado", etiqueta: "Estado", tipo: "seleccion", opciones: ["Disponible", "Asignado", "No disponible"] },
          { id: "desmovilizado", etiqueta: "Desmovilizado (¿por quién? / fecha-hora)", tipo: "texto" },
        ],
      },
      { id: "firmaElaboro", etiqueta: "Nombre y firma de quien lo elaboró (Líder de la Unidad de Recursos y/o Registrador)", tipo: "firma", firmaDe: "U-REC" },
    ],
  },
  {
    codigo: "SCI-214",
    titulo: "Registro de Actividades (Bitácora)",
    responsableSugerido: "Cualquier posición activa",
    seccion: "Todas",
    multiple: true, // cada unidad / posición lleva su propia bitácora
    campos: [
      { ...NOMBRE, etiqueta: "1. Nombre del Incidente" },
      FECHA_PREP(2),
      ...PERIODO(3, 4, 5),
      { id: "personaCargo", etiqueta: "6. Nombre de persona a cargo", tipo: "texto", ancho: "tercio", sugerirDe: "responsable" },
      { id: "posicion", etiqueta: "7. Posición", tipo: "texto", ancho: "tercio", sugerirDe: "responsable.posicion" },
      { id: "institucion", etiqueta: "Institución a la que pertenece", tipo: "seleccion", opciones: INSTITUCIONES, ancho: "tercio", porDefecto: "Cruz Roja Mexicana" },
      // Se elige del padrón de Cruz Roja (menú Personal del panel); también se puede escribir
      { id: "personalAsignado", etiqueta: "8. Lista de personal asignado", tipo: "area", selectorPersonal: true },
      {
        id: "eventos", etiqueta: "9. Registro cronológico de actividades / eventos principales", tipo: "tabla",
        columnas: [
          { id: "hora", etiqueta: "Hora", tipo: "fechahora", ahoraAlAgregar: true },
          { id: "evento", etiqueta: "Eventos principales / decisiones / acciones tomadas", tipo: "area", sugeridas: EVENTOS_214 },
        ],
      },
      { id: "firmaPrepara", etiqueta: "10. Preparado por (nombres, apellidos, firma y posición)", tipo: "firma", firmaDe: "responsable" },
    ],
  },
  {
    codigo: "SCI-221",
    titulo: "Verificación de Desmovilización",
    responsableSugerido: "Jefe de la Sección de Planificación",
    seccion: "Planificación",
    campos: [
      { ...NOMBRE, etiqueta: "1. Nombre del Incidente" },
      FECHA_PREP(2),
      { id: "periodo", etiqueta: "3. Periodo Operacional No.", tipo: "numero", ancho: "medio", autoSistema: "periodo" },
      { id: "conclusion", etiqueta: "4. Tiempo estimado de conclusión", tipo: "fechahora", ancho: "medio" },
      { id: "avisoAbandono", tipo: "aviso", etiqueta: "¡NINGÚN RECURSO ABANDONA LA ESCENA SIN AUTORIZACIÓN!" },
      {
        id: "checkPlanificacion", etiqueta: "5. Lista de verificación — Sección de Planificación", tipo: "casillas",
        opciones: ["Completar actividades PAI", "Entregar formularios a Doc.", "SCI-202", "SCI-211", "SCI-214", "Reunión de evaluación de sección", "Devolver recursos asignados"],
      },
      { id: "firmaJSP", etiqueta: "Firma JSP", tipo: "firma", ancho: "medio", firmaDe: "JSP" },
      {
        id: "checkOperaciones", etiqueta: "6. Lista de verificación — Sección de Operaciones", tipo: "casillas",
        opciones: ["Completar actividades PAI", "Recoger, clasificar y reabastecer HEAS", "Reportar deficiencias o daños HEAS", "Disponer residuos", "Entregar SCI-204, SCI-207 y SCI-214", "Cierre contable preliminar"],
      },
      { id: "firmaJSO", etiqueta: "Firma JSO", tipo: "firma", ancho: "medio", firmaDe: "JSO" },
      {
        id: "checkLogistica", etiqueta: "7. Lista de verificación — Sección de Logística", tipo: "casillas",
        opciones: ["Devolver radios/celulares", "Limpiar y reabastecer vehículos", "Embalar insumos de alimentación no usados", "Limpiar/desmontar instalaciones", "Entregar SCI-205, SCI-206 y SCI-214"],
      },
      { id: "firmaJSL", etiqueta: "Firma JSL", tipo: "firma", ancho: "medio", firmaDe: "JSL" },
      {
        id: "checkFinanzas", etiqueta: "8. Lista de verificación — Sección de Administración y Finanzas", tipo: "casillas",
        opciones: ["Colectar documentos contables pendientes", "Cierres contables", "Informes tiempo horas/hombre", "Tramitar pagos pendientes", "Entregar SCI-214"],
      },
      { id: "firmaJSAF", etiqueta: "Firma JSAF", tipo: "firma", ancho: "medio", firmaDe: "JSAF" },
      { id: "preparoNombre", etiqueta: "9. Preparado por (nombre)", tipo: "texto", ancho: "medio", sugerirDe: "responsable" },
      { id: "preparoPosicion", etiqueta: "10. Posición", tipo: "texto", ancho: "medio", sugerirDe: "responsable.posicion" },
    ],
  },
];

// "Estatal" es para incidentes que coordina directamente el estado (Administración)
const DELEGACIONES = ["Tijuana", "Mexicali", "Ensenada", "Tecate", "Playas de Rosarito", "San Quintín", "San Felipe", "Estatal"];

const TIPOS_INCIDENTE = [
  "Accidente vial múltiple", "Incendio", "Inundación / lluvias", "Sismo", "Materiales peligrosos",
  "Colapso de estructura", "Evento masivo", "Incidente con múltiples víctimas", "Otro",
];

// Bloques plegables de la pantalla de llenado: cada formulario se divide
// en partes cortas (solo cambia cómo se ve; el Word y los datos son iguales).
// Un campo que no esté en ningún bloque se muestra en "Otros datos".
const GENERALES = ["nombreIncidente", "fechaPrep", "periodo", "periodoInicio", "periodoFin"];
const BLOQUES = {
  "SCI-201": [
    ["Datos del incidente", ["nombreIncidente", "fechaPrep", "lugar"]],
    ["Evaluación inicial", ["naturaleza", "amenazas", "areasAfectadas", "aislamiento"]],
    ["Objetivos, estrategias y tácticas", ["objetivos", "estrategias", "tacticas"]],
    ["Ubicaciones y rutas", ["ubicacionPC", "ubicacionAE", "rutaIngreso", "rutaEgreso"]],
    ["Seguridad y comunicaciones", ["mensajeSeguridad", "canales"]],
    ["Croquis y organigrama", ["croquis", "organigrama"]],
    ["Firma del Comandante", ["firmaCI"]],
  ],
  "SCI-202": [
    ["Datos generales", GENERALES],
    ["Objetivos, estrategias y tácticas", ["plan"]],
    ["Seguridad y pronóstico", ["mensajeSeguridad", "pronostico"]],
    ["Firmas", ["firmaPrepara", "firmaAprueba"]],
  ],
  "SCI-204": [
    ["Datos generales", GENERALES],
    ["Posición", ["posicion", "puestoEspecifico"]],
    ["Recursos asignados", ["recursos"]],
    ["Firmas", ["firmaPrepara", "firmaAprueba"]],
  ],
  "SCI-205": [
    ["Datos generales", GENERALES],
    ["Canales de comunicación", ["canales"]],
    ["Firma", ["firmaLUCO"]],
  ],
  "SCI-206": [
    ["Datos generales", [...GENERALES, "preparaNombre"]],
    ["Instalaciones médicas", ["instalaciones"]],
    ["Hospitales", ["hospitales"]],
    ["Notas y firma", ["notas", "firmaUM"]],
  ],
  "SCI-207": [
    ["Datos generales", ["nombreIncidente", "lugarRegistro", "lugarOtro", "responsablePosicion"]],
    ["Registro de víctimas", ["pacientes"]],
    ["Firma", ["firmaElaboro"]],
  ],
  "SCI-211": [
    ["Datos generales", ["nombreIncidente", "fechaPrep", "lugarRegistro", "lugarOtro"]],
    ["Recursos", ["recursos"]],
    ["Firma", ["firmaElaboro"]],
  ],
  "SCI-214": [
    ["Datos generales", GENERALES],
    ["Responsable", ["personaCargo", "posicion", "institucion", "personalAsignado"]],
    ["Registro de eventos", ["eventos"]],
    ["Firma", ["firmaPrepara"]],
  ],
  "SCI-221": [
    ["Datos generales", ["nombreIncidente", "fechaPrep", "periodo", "conclusion", "avisoAbandono"]],
    ["Planificación", ["checkPlanificacion", "firmaJSP"]],
    ["Operaciones", ["checkOperaciones", "firmaJSO"]],
    ["Logística", ["checkLogistica", "firmaJSL"]],
    ["Administración y Finanzas", ["checkFinanzas", "firmaJSAF"]],
    ["Preparó", ["preparoNombre", "preparoPosicion"]],
  ],
};
for (const f of FORMULARIOS) {
  const ids = new Set(f.campos.map((c) => c.id));
  const bloques = (BLOQUES[f.codigo] || []).map(([titulo, campos]) => ({ titulo, campos: campos.filter((id) => ids.has(id)) })).filter((b) => b.campos.length);
  const usados = new Set(bloques.flatMap((b) => b.campos));
  const sueltos = f.campos.map((c) => c.id).filter((id) => !usados.has(id));
  if (sueltos.length) bloques.push({ titulo: "Otros datos", campos: sueltos });
  f.bloques = bloques;
}

function obtenerFormulario(codigo) {
  return FORMULARIOS.find((f) => f.codigo === codigo) || null;
}

// Cuenta cuántos campos "llenables" tiene un formulario y cuántos ya tienen
// algo escrito. Sirve para la barra de progreso del panel.
function ubicacionLlena(v) {
  return !!(v && typeof v === "object" && (String(v.texto || "").trim() || Number.isFinite(v.lat)));
}

function calcularAvance(codigo, datos = {}) {
  const f = obtenerFormulario(codigo);
  if (!f) return 0;
  const campos = f.campos.filter((c) => c.tipo !== "aviso" && c.tipo !== "desde201" && !c.auto && !c.autoApertura && !c.autoSistema);
  if (!campos.length) return 100;
  let llenos = 0;
  for (const c of campos) {
    const v = datos[c.id];
    if (c.tipo === "tabla") { if (Array.isArray(v) && v.some((fila) => Object.values(fila || {}).some((x) => (x && typeof x === "object" ? ubicacionLlena(x) : String(x || "").trim())))) llenos++; }
    else if (c.tipo === "casillas") { if (Array.isArray(v) && v.length) llenos++; }
    else if (c.tipo === "firma") { if (v && (v.nombre || v.trazo)) llenos++; }
    else if (c.tipo === "ubicacion") { if (ubicacionLlena(v)) llenos++; }
    else if (c.tipo === "lista") { if (EVAL.listaLlena(v)) llenos++; }
    else if (c.tipo === "plan") { if (PLAN.planLleno(v)) llenos++; }
    else if (v !== undefined && v !== null && String(v).trim() !== "") llenos++;
  }
  return Math.round((llenos / campos.length) * 100);
}

// Formularios que se repiten en cada periodo operacional
const esPeriodico = (codigo) => !!obtenerFormulario(codigo)?.campos.some((c) => c.id === "periodoFin");

module.exports = { FORMULARIOS, DELEGACIONES, TIPOS_INCIDENTE, obtenerFormulario, calcularAvance, esPeriodico, textoLista: EVAL.textoLista };

// Preguntas a las que la administración les puede configurar opciones:
// todos los campos de texto (y las columnas de texto de las tablas).
function camposConfigurables() {
  const lista = [];
  for (const f of FORMULARIOS) {
    for (const c of f.campos) {
      if (c.auto || c.autoApertura) continue;
      if (c.tipo === "texto" || c.tipo === "area") {
        lista.push({ clave: `${f.codigo}.${c.id}`, formulario: f.codigo, tituloFormulario: f.titulo, etiqueta: c.etiqueta, tipo: c.tipo });
      }
      if (c.tipo === "tabla") {
        for (const col of c.columnas || []) {
          if (col.tipo === "texto" || col.tipo === "area") {
            lista.push({ clave: `${f.codigo}.${c.id}.${col.id}`, formulario: f.codigo, tituloFormulario: f.titulo, etiqueta: `${c.etiqueta} → ${col.etiqueta}`, tipo: col.tipo, enTabla: true });
          }
        }
      }
    }
  }
  return lista;
}
module.exports.camposConfigurables = camposConfigurables;
