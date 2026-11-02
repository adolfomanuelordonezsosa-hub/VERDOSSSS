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
| `REFRESH_SECONDS` | cada cuánto relee las hojas | `120` |
| `LLUVIA_REFRESH_MIN` | cada cuánto consulta el pronóstico | `30` |
| `UMBRAL_VIGILANCIA_MM` | mm en 24 h para "Vigilancia" | `10` |
| `UMBRAL_ALERTA_MM` | mm en 24 h para "Alerta" | `25` |
| `UMBRAL_EMERGENCIA_MM` | mm en 24 h para "Emergencia" | `50` |
| `DATE_ORDER` | si las fechas de la hoja están en mes/día usa `MDY` | `DMY` |

Los umbrales son una propuesta inicial: ajústenlos con Protección Civil según la experiencia local
(en Tijuana se han visto inundaciones con 15–20 mm).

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
