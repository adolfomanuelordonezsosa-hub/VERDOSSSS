// =====================================================================
//  CATÁLOGO DEL MONITOR DE RIESGO POR LLUVIAS – BAJA CALIFORNIA
//  - Término técnico (dependencias) <-> término sencillo (ciudadanía)
//    tomado de la hoja "Agrupacion de datos".
//  - Grupo operativo, severidad, factores del Protocolo de Londres,
//    barreras, acciones correctivas/preventivas y mensajes públicos.
//  Si agregan nuevos tipos de incidente al formulario, agréguenlos aquí.
// =====================================================================

// [técnico, sencillo, categoría (1-4), grupo, severidad 1-10]
const TIPOS = [
  ['Accidente vial asociado a lluvia', 'Un choque de carros por la lluvia', 1, 'movilidad', 5],
  ['Ahogamiento fatal', 'Alguien se ahogó y murió', 1, 'personas', 10],
  ['Ahogamiento no fatal', 'Alguien casi se ahoga pero se salvó', 1, 'personas', 7],
  ['Brotes de enfermedades asociadas al fenómeno', 'Mucha gente se enfermó', 1, 'personas', 5],
  ['Fallecimiento asociado al fenómeno', 'Alguien murió por la lluvia', 1, 'personas', 10],
  ['Lesión por caída de objeto/árbol', 'Algo le cayó encima a alguien y se lastimó', 1, 'personas', 6],
  ['Lesión por rayo', 'A alguien le cayó un rayo', 1, 'personas', 7],
  ['Ocupantes atrapados en vehículo', 'Personas atrapadas dentro de un carro', 1, 'personas', 7],
  ['Persona aislada', 'Alguien quedó atrapado sin poder salir', 1, 'personas', 6],
  ['Persona arrastrada por corriente', 'El agua se llevó a una persona', 1, 'personas', 9],
  ['Persona arrastrada por oleaje', 'Una ola se llevó a una persona', 1, 'personas', 9],
  ['Persona atrapada por derrumbe o deslizamiento de tierra', 'Se le cayó tierra encima a alguien', 1, 'personas', 9],
  ['Persona atrapada por inundación', 'Alguien quedó atrapado por el agua', 1, 'personas', 7],
  ['Persona desaparecida', 'Una persona no aparece', 1, 'personas', 9],
  ['Rescate de ocupantes de vehículo', 'Rescataron a alguien de un carro', 1, 'personas', 7],
  ['Trastornos de estrés postraumático/ansiedad/depresión', 'Alguien quedó muy asustado o triste después', 1, 'personas', 3],
  ['Vehículo volcado/desplazado por viento', 'El viento volteó o movió un carro', 1, 'movilidad', 5],
  ['Aislamiento de comunidad', 'Un barrio se quedó incomunicado (nadie puede entrar o salir)', 2, 'movilidad', 5],
  ['Anuncio/espectacular caído', 'Se cayó un anuncio grande', 2, 'servicios', 4],
  ['Árbol caído', 'Se cayó un árbol', 2, 'servicios', 3],
  ['Cable caído', 'Se cayó un cable', 2, 'servicios', 4],
  ['Cable energizado en vía pública', 'Hay un cable con electricidad en la calle (peligro)', 2, 'servicios', 6],
  ['Cierre de emergencia de vialidad', 'Cerraron una calle de emergencia', 2, 'movilidad', 3],
  ['Cierre preventivo de vialidad', 'Cerraron una calle por precaución', 2, 'movilidad', 1],
  ['Colapso/saturación/falla del drenaje', 'El drenaje se tapó o se rompió', 2, 'inundacion', 3],
  ['Daño a infraestructura crítica', 'Se dañó algo muy importante para el pueblo', 2, 'servicios', 5],
  ['Daño a infraestructura hidráulica', 'Se dañaron las tuberías de agua', 2, 'servicios', 4],
  ['Daño a transformador', 'Se dañó un transformador de luz', 2, 'servicios', 3],
  ['Daño carretero', 'Se dañó la carretera', 2, 'servicios', 4],
  ['Daño de puente', 'Se dañó un puente', 2, 'servicios', 5],
  ['Declaración de zona insegura/restringida', 'Dijeron que un lugar es peligroso y no se puede pasar', 2, 'movilidad', 3],
  ['Derrumbe/deslizamiento de tierra', 'Se cayó un cerro o tierra', 2, 'laderas', 5],
  ['Desbordamiento de drenaje/alcantarillado', 'El drenaje se salió y tiró agua sucia', 2, 'inundacion', 3],
  ['Desbordamiento de río/arroyo/canal', 'Un río o arroyo se salió de su cauce', 2, 'inundacion', 5],
  ['Encharcamiento de vía pública', 'Se hizo un charco muy grande en la calle', 2, 'inundacion', 1],
  ['Evacuación de emergencia', 'Sacaron a la gente de emergencia por peligro', 2, 'vivienda', 6],
  ['Evacuación preventiva', 'Sacaron a la gente antes de que pasara algo', 2, 'vivienda', 3],
  ['Interrupción de agua potable', 'Se fue el agua de las casas', 2, 'servicios', 3],
  ['Interrupción de servicios de emergencia', 'No pudieron llegar bomberos o ambulancias', 2, 'servicios', 6],
  ['Interrupción de servicios hospitalarios', 'Un hospital dejó de funcionar bien', 2, 'servicios', 6],
  ['Interrupción de telecomunicaciones', 'Se fue el teléfono o internet', 2, 'servicios', 2],
  ['Interrupción eléctrica', 'Se fue la luz', 2, 'servicios', 2],
  ['Inundación de edificio público', 'Se inundó una escuela u oficina de gobierno', 2, 'inundacion', 4],
  ['Inundación de instalación crítica', 'Se inundó un lugar muy importante', 2, 'inundacion', 5],
  ['Inundación de paso a desnivel', 'Se inundó un paso a desnivel (puente bajo)', 2, 'inundacion', 4],
  ['Inundación de vía pública', 'Se inundó la calle', 2, 'inundacion', 2],
  ['Obstrucción de vialidad', 'Algo bloqueó la calle y no se puede pasar', 2, 'movilidad', 2],
  ['Pérdida temporal de vivienda', 'Una familia se quedó sin casa por un tiempo', 2, 'vivienda', 6],
  ['Pérdida permanente de vivienda', 'Una familia perdió su casa para siempre', 2, 'vivienda', 8],
  ['Poste caído', 'Se cayó un poste de luz', 2, 'servicios', 4],
  ['Socavación', 'El agua hizo un hoyo debajo de la calle o piso', 2, 'laderas', 4],
  ['Colapso parcial de estructura privada', 'Parte de una casa o edificio se cayó', 3, 'laderas', 6],
  ['Colapso total de estructura privada', 'Una casa o edificio se cayó completo', 3, 'laderas', 8],
  ['Desprendimiento de techo', 'Se voló o se cayó un techo', 3, 'vivienda', 4],
  ['Destrucción de inventarios, maquinaria y equipo', 'Se dañaron cosas de un negocio (máquinas, mercancía)', 3, 'vivienda', 3],
  ['Destrucción de muebles, ropa y objetos personales', 'Se dañaron muebles y cosas personales', 3, 'vivienda', 3],
  ['Interrupción de operaciones', 'Un negocio tuvo que cerrar', 3, 'vivienda', 2],
  ['Inundación de comercio', 'Se inundó una tienda', 3, 'inundacion', 3],
  ['Inundación de estacionamiento particular', 'Se inundó un estacionamiento', 3, 'inundacion', 2],
  ['Inundación de vivienda', 'Se inundó mi casa', 3, 'inundacion', 4],
  ['Pérdida de cultivos, ganados, sistemas de irrigación', 'Se perdieron siembras o animales de granja', 3, 'vivienda', 3],
  ['Vehículo arrastrado por corriente', 'El agua se llevó un carro', 3, 'movilidad', 6],
  ['Vehículo total/parcialmente sumergido', 'Un carro quedó debajo del agua', 3, 'movilidad', 5],
  ['Vehículo varado en agua', 'Un carro se quedó atascado en el agua', 3, 'movilidad', 3],
  ['Desplazamiento de especies', 'Los animales se fueron de su lugar', 4, 'ambiental', 1],
  ['Destrucción de hábitats naturales', 'Se dañó el hogar de animales y plantas', 4, 'ambiental', 2],
  ['Erosión severa', 'La tierra se desgastó mucho', 4, 'laderas', 3],
  ['Mezcla de aguas pluviales con aguas negras, basura y químicos', 'El agua de lluvia se mezcló con agua sucia y basura', 4, 'ambiental', 3],
  ['Muerte de fauna silvestre', 'Murieron animales silvestres', 4, 'ambiental', 2],
];

const CATEGORIAS = {
  1: 'Afectaciones a personas',
  2: 'Bienes públicos',
  3: 'Bienes privados',
  4: 'Ecología',
  0: 'Sin clasificar',
};

const TIPOS_FATALES = ['Ahogamiento fatal', 'Fallecimiento asociado al fenómeno'];

// Factores contributivos – Protocolo de Londres adaptado a riesgo hidrometeorológico
const FACTORES = [
  { id: 'entorno', nombre: 'Entorno y clima', londres: 'Ambiente', desc: 'Lluvia intensa, pendientes, cauces de arroyo, suelos inestables.' },
  { id: 'infra', nombre: 'Infraestructura', londres: 'Tarea y tecnología', desc: 'Drenaje pluvial insuficiente, pasos a desnivel, vialidades y puentes.' },
  { id: 'org', nombre: 'Organización y mantenimiento', londres: 'Organización y gestión', desc: 'Desazolve, limpieza de bocas de tormenta, mantenimiento pre-temporada.' },
  { id: 'coord', nombre: 'Coordinación y alertamiento', londres: 'Equipo de trabajo', desc: 'Alerta temprana, cierres oportunos, coordinación entre dependencias.' },
  { id: 'conducta', nombre: 'Conducta de la población', londres: 'Individuo / paciente', desc: 'Cruce de corrientes, basura en calles, baja percepción del riesgo.' },
  { id: 'orden', nombre: 'Ordenamiento y normativa', londres: 'Contexto institucional', desc: 'Asentamientos en zonas de riesgo, permisos de construcción, atlas de riesgo.' },
];

const GRUPOS = {
  personas: {
    nombre: 'Personas en riesgo',
    corto: 'Personas',
    factores: { entorno: 2, infra: 2, org: 1, coord: 3, conducta: 3, orden: 1 },
    barreras: [
      'Señalización y barreras físicas en vados y cruces de arroyo',
      'Cierre preventivo oportuno de vialidades con corriente',
      'Alerta temprana a la población antes del pico de lluvia',
      'Unidades de rescate acuático prepositadas en puntos críticos',
    ],
    correctiva: 'Prepositar unidades de rescate (Bomberos / Cruz Roja) y cerrar con vigilancia los vados y cruces de arroyo de las zonas prioritarias durante cada evento.',
    preventiva: 'Instalar señalización permanente "No cruzar con corriente", barreras físicas en vados y campaña comunitaria en colonias con antecedentes.',
    responsable: 'Bomberos · Cruz Roja · Protección Civil',
    mensaje: 'No cruces calles, vados ni arroyos con corriente: 15 cm de agua en movimiento pueden derribar a una persona y 30 cm pueden arrastrar un auto.',
  },
  inundacion: {
    nombre: 'Inundación urbana',
    corto: 'Inundación',
    factores: { entorno: 3, infra: 3, org: 3, coord: 1, conducta: 1, orden: 2 },
    barreras: [
      'Bocas de tormenta, canales y arroyos desazolvados',
      'Capacidad suficiente del drenaje pluvial',
      'Cierre de pasos a desnivel al superar umbral de lluvia',
      'Programa de mantenimiento pre-temporada',
    ],
    correctiva: 'Desazolve y limpieza de bocas de tormenta, canales y cauces en las colonias prioritarias antes del próximo evento de lluvia.',
    preventiva: 'Programa anual de mantenimiento pre-temporada y proyecto de obras de drenaje pluvial en los puntos recurrentes del mapa.',
    responsable: 'Servicios Públicos · Obras Públicas · CESPT',
    mensaje: 'Evita circular por pasos a desnivel y calles inundadas. No tires basura en la calle: tapa el drenaje y provoca inundaciones.',
  },
  laderas: {
    nombre: 'Laderas y suelo',
    corto: 'Laderas',
    factores: { entorno: 3, infra: 2, org: 1, coord: 1, conducta: 1, orden: 3 },
    barreras: [
      'Restricción de construcción en laderas y cauces',
      'Obras de contención y estabilización de taludes',
      'Monitoreo de grietas y humedad del terreno',
      'Evacuación preventiva de viviendas expuestas',
    ],
    correctiva: 'Evaluación estructural y evacuación preventiva de viviendas en ladera de las zonas señaladas; acordonar socavones.',
    preventiva: 'Obras de contención de taludes, restricción de permisos de construcción en zonas del atlas de riesgo y monitoreo de grietas.',
    responsable: 'Protección Civil · Desarrollo Urbano · Obras Públicas',
    mensaje: 'Si vives en ladera y ves grietas, postes inclinados o escurrimientos de lodo, sal de tu casa y llama al 911.',
  },
  servicios: {
    nombre: 'Servicios e infraestructura',
    corto: 'Servicios',
    factores: { entorno: 2, infra: 3, org: 3, coord: 2, conducta: 0, orden: 1 },
    barreras: [
      'Poda preventiva y revisión de postes y cables',
      'Protocolo de atención conjunta con CFE y CESPT',
      'Respaldo de energía en instalaciones críticas',
    ],
    correctiva: 'Coordinar con CFE / CESPT el restablecimiento y el retiro inmediato de cables, postes y árboles caídos en vía pública.',
    preventiva: 'Poda y revisión de postes antes de la temporada; respaldo eléctrico en hospitales, refugios y bombeo.',
    responsable: 'CFE · CESPT · Servicios Públicos',
    mensaje: 'Aléjate de postes y cables caídos y repórtalos al 911 o a CFE (071).',
  },
  movilidad: {
    nombre: 'Movilidad y vehículos',
    corto: 'Movilidad',
    factores: { entorno: 2, infra: 3, org: 1, coord: 3, conducta: 3, orden: 0 },
    barreras: [
      'Protocolo de cierre vial por umbral de lluvia',
      'Señalización de calles y pasos inundables',
      'Información vial en tiempo real a conductores',
    ],
    correctiva: 'Cierres viales preventivos con desvíos y presencia policial en pasos a desnivel y vialidades señaladas mientras dure la lluvia.',
    preventiva: 'Protocolo de cierre automático por umbral de lluvia, señalización de calles inundables y difusión de rutas alternas.',
    responsable: 'Seguridad Pública / Tránsito · Protección Civil',
    mensaje: 'Reduce la velocidad y respeta los cierres. Si tu auto queda en agua con corriente, abandónalo y busca un punto alto.',
  },
  vivienda: {
    nombre: 'Vivienda y patrimonio',
    corto: 'Vivienda',
    factores: { entorno: 2, infra: 2, org: 1, coord: 2, conducta: 1, orden: 3 },
    barreras: [
      'Atlas de riesgo aplicado a permisos de vivienda',
      'Refugios temporales habilitados y difundidos',
      'Censo de viviendas en zona de riesgo',
    ],
    correctiva: 'Habilitar refugios temporales y levantar censo de daños en las colonias afectadas.',
    preventiva: 'Programa de reubicación o mejora de vivienda en zonas de riesgo y actualización del atlas de riesgo.',
    responsable: 'Protección Civil · Bienestar · Desarrollo Urbano',
    mensaje: 'Ten lista una mochila de emergencia y ubica el refugio temporal más cercano a tu casa.',
  },
  ambiental: {
    nombre: 'Daño ambiental y sanitario',
    corto: 'Ambiental',
    factores: { entorno: 2, infra: 2, org: 3, coord: 0, conducta: 2, orden: 2 },
    barreras: [
      'Separación de drenaje pluvial y sanitario',
      'Limpieza de basura y escombro en cauces',
      'Control de descargas irregulares',
    ],
    correctiva: 'Saneamiento de zonas con mezcla de aguas negras y aviso sanitario a la población.',
    preventiva: 'Separar drenaje pluvial y sanitario, limpieza periódica de cauces y control de descargas.',
    responsable: 'CESPT · Ecología · Salud',
    mensaje: 'Evita el contacto con agua de inundación: puede estar mezclada con aguas negras.',
  },
  otros: {
    nombre: 'Otros',
    corto: 'Otros',
    factores: { entorno: 1, infra: 1, org: 1, coord: 1, conducta: 1, orden: 1 },
    barreras: [],
    correctiva: 'Revisar y clasificar el reporte.',
    preventiva: 'Agregar el tipo de incidente al catálogo.',
    responsable: 'Coordinación del sistema',
    mensaje: '',
  },
};

// Propuestas ciudadanas ("¿Qué hubiera hecho?") -> factor
const DEMANDAS = [
  { id: 'infra', nombre: 'Obras de infraestructura', re: /(mejor|constru|ampli|nuev|obra|puente|pavim|muro|canal|bordo|tub|asfalt|banquet|alcantar)/i },
  { id: 'org', nombre: 'Limpieza y desazolve', re: /(drenaj|desazolv|limpi|basura|cañer|caner|mantenim|azolv)/i },
  { id: 'coord', nombre: 'Señalización, cierres y avisos', re: /(señal|senal|cerr|aviso|alert|precauc|preven|evacu|inform|patrull|vigil)/i },
  { id: 'orden', nombre: 'Regulación de construcción', re: /(permis|reubic|asentam|regul|zona de riesgo|autoriz|invasi)/i },
  { id: 'conducta', nombre: 'Cultura de prevención', re: /(cultura|concien|educa|respet|no cruz|no pasar)/i },
];

const MUNICIPIOS = [
  { nombre: 'Tijuana', lat: 32.5149, lng: -117.0382 },
  { nombre: 'Playas de Rosarito', lat: 32.3614, lng: -117.0553 },
  { nombre: 'Tecate', lat: 32.5672, lng: -116.6251 },
  { nombre: 'Ensenada', lat: 31.8667, lng: -116.5964 },
  { nombre: 'Mexicali', lat: 32.6245, lng: -115.4523 },
  { nombre: 'San Quintín', lat: 30.5606, lng: -115.9389 },
  { nombre: 'San Felipe', lat: 31.0275, lng: -114.8353 },
];

// Zonas de Tijuana para el pronóstico de lluvia por zona (aprox.)
const ZONAS_LLUVIA = [
  { nombre: 'TJ Centro', municipio: 'Tijuana', lat: 32.532, lng: -117.037 },
  { nombre: 'Playas de Tijuana', municipio: 'Tijuana', lat: 32.522, lng: -117.115 },
  { nombre: 'Otay', municipio: 'Tijuana', lat: 32.535, lng: -116.965 },
  { nombre: 'La Mesa', municipio: 'Tijuana', lat: 32.505, lng: -116.995 },
  { nombre: 'Sánchez Taboada', municipio: 'Tijuana', lat: 32.49, lng: -117.05 },
  { nombre: 'Cerro Colorado', municipio: 'Tijuana', lat: 32.495, lng: -116.93 },
  { nombre: 'La Presa', municipio: 'Tijuana', lat: 32.455, lng: -116.915 },
  { nombre: 'Santa Fe', municipio: 'Tijuana', lat: 32.455, lng: -117.065 },
  { nombre: 'El Florido', municipio: 'Tijuana', lat: 32.45, lng: -116.84 },
  { nombre: 'Valle San Pedro', municipio: 'Tijuana', lat: 32.41, lng: -116.9 },
];

// Polígono aproximado de BC (solo para la malla de lluvia)
const BC_POLY = [
  [32.53, -117.13], [32.72, -114.72], [32.0, -114.8], [31.3, -114.85], [30.6, -114.6],
  [29.9, -114.35], [29.2, -113.55], [28.0, -112.85], [28.0, -114.15], [28.7, -114.25],
  [29.6, -115.7], [30.4, -116.05], [31.1, -116.45], [31.8, -116.75], [32.53, -117.13],
];

function normalizar(s) {
  return String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

const INDICE = new Map();
for (const [tec, sen, cat, grupo, sev] of TIPOS) {
  const info = { tecnico: tec, sencillo: sen, categoria: cat, grupo, severidad: sev };
  INDICE.set(normalizar(tec), info);
  INDICE.set(normalizar(sen), info);
}

function clasificarTipo(texto) {
  const k = normalizar(texto);
  if (!k) return null;
  if (INDICE.has(k)) return INDICE.get(k);
  for (const [key, info] of INDICE) if (k.length > 6 && (key.startsWith(k) || k.startsWith(key))) return info;
  return { tecnico: String(texto).trim(), sencillo: String(texto).trim(), categoria: 0, grupo: 'otros', severidad: 2 };
}

module.exports = {
  TIPOS, CATEGORIAS, TIPOS_FATALES, FACTORES, GRUPOS, DEMANDAS, MUNICIPIOS,
  ZONAS_LLUVIA, BC_POLY, normalizar, clasificarTipo,
};
