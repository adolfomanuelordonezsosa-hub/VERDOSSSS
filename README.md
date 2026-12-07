# Monitor de Riesgo por Lluvias · Baja California

Dashboard en vivo para quienes toman decisiones ante lluvias (Cruz Roja, Bomberos, Protección Civil, gobierno).
Lee directamente las dos hojas de Google ("Reportes de Riesgo – Servicios/Dependencias" y "– Ciudadanía"),
se actualiza solo cada 2 minutos y agrega el pronóstico de lluvia en milímetros (Open-Meteo, gratis, sin clave).

**No necesita instalar paquetes**: solo Node.js 18 o superior. Leaflet ya viene incluido en `public/vendor`.

## Estructura

```
monitor-lluvias-bc/
├── package.json
├── server.js            ← servidor: lee Google Sheets + lluvia, entrega /api/datos
├── lib/catalogo.js      ← tipos de incidente, grupos, Protocolo de Londres, acciones, mensajes
└── public/
    ├── index.html
    ├── styles.css
    ├── app.js           ← mapa de calor + 4 módulos
    └── vendor/          ← Leaflet 1.9.4 y leaflet-heat (no tocar)
```

## 1. Preparar las hojas de Google (una sola vez)

1. Abre cada hoja → **Compartir** → Acceso general: **"Cualquier persona con el enlace" – Lector**.
2. La pestaña **"Reporte de Incidencias"** debe ser la **primera** pestaña de cada archivo.
   (Si no puedes moverla, pon en Railway la variable `SHEET_GID` con el número que aparece en la URL
   después de `#gid=` cuando abres esa pestaña).
3. No cambies los nombres de las columnas (Latitud, Longitud, Tipo(s) de incidente, Mes/año del incidente, etc.).
   Si agregan columnas nuevas no pasa nada.

> Privacidad: el servidor **nunca** envía al navegador nombres, teléfonos ni correos de quien reporta.
> Pero cualquiera con el enlace de la hoja sí puede verlos; compártanlo solo con quien deba.

## 2. Subir a Railway

1. Sube esta carpeta a un repositorio nuevo de GitHub (puede ser privado).
2. En Railway: **New Project → Deploy from GitHub repo** → elige el repositorio.
3. Railway detecta Node solo y ejecuta `npm start`. No hay que configurar build.
4. En el servicio → **Settings → Networking → Generate Domain** para obtener la URL pública.
5. Listo. Abre la URL: verás "En vivo · N reportes" arriba a la derecha.

Comprobación rápida: `https://TU-DOMINIO/api/salud` debe mostrar `"ok": true` y las dos fuentes con su número de filas.

## 3. Variables opcionales (Railway → Variables)

| Variable | Para qué | Valor por defecto |
|---|---|---|
| `SHEET_IDS` | IDs de las dos hojas, separados por coma | las dos hojas actuales |
| `SHEET_GID` | gid de la pestaña "Reporte de Incidencias" | `0` |
| `REFRESH_SECONDS` | cada cuánto relee las hojas (15 a 60 s) | `30` |
| `LLUVIA_REFRESH_MIN` | cada cuánto consulta el pronóstico | `30` |
| `UMBRAL_VIGILANCIA_MM` | mm en 24 h para "Vigilancia" | `10` |
| `UMBRAL_ALERTA_MM` | mm en 24 h para "Alerta" | `25` |
| `UMBRAL_EMERGENCIA_MM` | mm en 24 h para "Emergencia" | `50` |
| `DATE_ORDER` | si las fechas de la hoja están en mes/día usa `MDY` | `DMY` |
| `SHEET_IDS_ACTUAL` | ID de la hoja "Reportes de Riesgo BC ACTUAL (Incidencias)" | la hoja creada en Drive |
| `PLUVIO_SHEET_ID` | ID de la hoja "Lluvia mm ACTUAL (Pluviometros)" | la hoja creada en Drive |
| `PLUVIO_HORA_DEFECTO` | hora que se usa si una lectura no trae hora | `08:00` |

Los umbrales son una propuesta inicial: ajústenlos con Protección Civil según la experiencia local
(en Tijuana se han visto inundaciones con 15–20 mm).

## Histórico de lluvia: guardarlo con un Volumen (importante)

El histórico de lluvia (reanálisis ERA5 de Open-Meteo, desde 2023, 67 zonas) se descarga poco a poco
(~2 horas, por los límites del servicio gratuito) y se guarda en disco. **Sin volumen, cada deploy lo borra**
y se vuelve a descargar. Para que sobreviva:

Railway → tu servicio → **Settings → Volumes → Add Volume** (cualquier ruta, por ejemplo `/data`).
El servidor detecta el volumen solo (`RAILWAY_VOLUME_MOUNT_PATH`); no hay que configurar nada más.
La primera vez se descarga completo una última vez; después cada deploy arranca con el histórico listo.

## Modo Histórico / Actual

Arriba a la izquierda del mapa hay un interruptor **Histórico ↔ Actual**. Cambia todo a la vez: mapa de calor,
muertes y rescates, lluvia y los tres reportes. La capa (Incidentes, Muertes y rescates, Lluvia) se sigue eligiendo igual.

- **Histórico** (naranja): las dos hojas de Rosarito de siempre. Arriba a la derecha dice "Histórico · N reportes".
- **Actual** (verde): lo que capturan los alumnos. Arriba a la derecha dice "En vivo · N reportes".
  - Incidentes: hoja **Reportes de Riesgo BC ACTUAL (Incidencias)**. Misma lógica que el histórico; la fecha es exacta (día y hora),
    tiene columnas propias de **Fallecidos** y **Personas rescatadas**, y **Tipo de persona** decide si cuenta como Dependencia o Ciudadanía.
  - Lluvia: hoja **Lluvia mm ACTUAL (Pluviometros)**. Cada pluviómetro se da de alta una vez (pestaña "Pluviómetros") y cada lectura es
    una fila. El mapa interpola los milímetros de los pluviómetros a menos de 12 km de cada colonia (últimas 24 h, 7 días o temporada).

Las dos hojas actuales también deben compartirse como **"Cualquier persona con el enlace" – Lector**.

## 4. Probar en tu computadora (opcional)

```
node server.js
```
y abre http://localhost:3000

## Si algo falla

- Arriba a la derecha sale **"Error en 1 hoja: La hoja no es pública"** → revisa el paso 1.
- **"La primera pestaña no es Reporte de Incidencias"** → mueve la pestaña o usa `SHEET_GID`.
- **"Pronóstico no disponible"** → Open-Meteo no respondió; se reintenta solo cada 30 min. El resto del dashboard sigue funcionando.
- Si una hoja falla momentáneamente, el dashboard conserva los últimos datos buenos de esa hoja.
