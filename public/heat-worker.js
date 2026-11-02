/* =====================================================================
   WORKER DEL MAPA DE CALOR HD
   Todo el cálculo pesado (densidad por kernel, clases, contornos) corre
   en un hilo aparte para que el mapa nunca se congele.
   Basado en el prototipo "mapa-calor-hd", adaptado a datos reales:
   - acepta peso por punto (p. ej. fallecimientos pesan más)
   - devuelve el índice de cada punto visible para dibujarlo y abrir su ficha
   ===================================================================== */
const KY = 111320;
let PX = null, LL = null, WT = null, NP = 0, EXT = null, KX = 111320 * Math.cos(32.5 * Math.PI / 180);
let refCache = {};
let pending = null, scheduled = false;

onmessage = e => {
  const m = e.data;
  if (m.type === 'init') {
    PX = m.px; LL = m.ll; WT = m.w; NP = PX.length / 2; refCache = {};
    EXT = { s: 90, n: -90, w: 180, e: -180 };
    for (let i = 0; i < NP; i++) {
      const la = LL[2 * i], ln = LL[2 * i + 1];
      if (la < EXT.s) EXT.s = la; if (la > EXT.n) EXT.n = la;
      if (ln < EXT.w) EXT.w = ln; if (ln > EXT.e) EXT.e = ln;
    }
    if (NP) KX = 111320 * Math.cos(((EXT.s + EXT.n) / 2) * Math.PI / 180);
    return;
  }
  pending = m;                                   // solo importa el trabajo más reciente
  if (!scheduled) { scheduled = true; setTimeout(run, 0); }
};

function run() {
  scheduled = false;
  const job = pending; pending = null; if (!job) return;
  // Solo la versión HD: mientras se calcula, la imagen anterior se sigue viendo
  // escalada y alineada con el mapa, sin el "salto" de una vista previa borrosa.
  send(render(job, job.dpr, 'HD'));
}
function send(o) { postMessage(o, [o.img, o.cls, o.g, o.vis]); }

// Densidad de referencia sobre todos los datos (colores estables al mover el mapa)
function refMax(h) {
  const key = Math.round(h); if (refCache[key]) return refCache[key];
  if (!NP) return (refCache[key] = 1);
  const cell = Math.max(h / 3, 15);
  const gw = Math.ceil((EXT.e - EXT.w) * KX / cell) + 8, gh = Math.ceil((EXT.n - EXT.s) * KY / cell) + 8;
  if (gw * gh > 2.5e7) return (refCache[key] = refMaxMuestra(h));
  const g = new Float32Array(gw * gh), rc = h / cell, rc2 = rc * rc;
  for (let i = 0; i < NP; i++) {
    const gx = (LL[2 * i + 1] - EXT.w) * KX / cell + 4, gy = (EXT.n - LL[2 * i]) * KY / cell + 4, w = WT[i];
    const x0 = Math.max(0, Math.ceil(gx - rc)), x1 = Math.min(gw - 1, Math.floor(gx + rc));
    const y0 = Math.max(0, Math.ceil(gy - rc)), y1 = Math.min(gh - 1, Math.floor(gy + rc));
    for (let y = y0; y <= y1; y++) {
      const dy = (y - gy) * (y - gy), row = y * gw;
      for (let x = x0; x <= x1; x++) {
        const d2 = ((x - gx) * (x - gx) + dy) / rc2; if (d2 < 1) { const q = 1 - d2; g[row + x] += w * q * q; }
      }
    }
  }
  let n = 0; for (let i = 0; i < g.length; i++) if (g[i] > 0) n++;
  const nz = new Float32Array(n); n = 0; for (let i = 0; i < g.length; i++) if (g[i] > 0) nz[n++] = g[i];
  nz.sort();
  const q = nz.length ? nz[Math.floor(nz.length * 0.995)] : 1;
  return (refCache[key] = Math.max(q, 1e-6) * 3 / (Math.PI * (h / 1000) ** 2));
}
// Para extensiones muy grandes (todo BC con radio chico): densidad máxima evaluada en los propios puntos
function refMaxMuestra(h) {
  const h2 = h * h, vals = [];
  for (let i = 0; i < NP; i += Math.max(1, Math.floor(NP / 600))) {
    let s = 0;
    for (let j = 0; j < NP; j++) {
      const dx = (LL[2 * j + 1] - LL[2 * i + 1]) * KX, dy = (LL[2 * j] - LL[2 * i]) * KY, d2 = (dx * dx + dy * dy) / h2;
      if (d2 < 1) { const q = 1 - d2; s += WT[j] * q * q; }
    }
    vals.push(s);
  }
  vals.sort((a, b) => a - b);
  return Math.max(vals[Math.floor(vals.length * 0.97)] || 1, 1e-6) * 3 / (Math.PI * (h / 1000) ** 2);
}

// Modo lluvia: interpolación suavizada de milímetros (promedio ponderado por distancia),
// no densidad. Cada punto aporta su valor y el resultado son mm, no eventos/km².
function renderInterp(job, dpr, stage) {
  const t0 = performance.now();
  const { W, H, pad, scale, ox, oy, h, mpp, N, P, E, edges, rango } = job;
  const CW = W + 2 * pad, CH = H + 2 * pad;
  const DW = Math.round(CW * dpr), DH = Math.round(CH * dpr);
  const r = h / mpp, cell = Math.max(2, Math.min(6, r / 10));
  const gw = Math.ceil(CW / cell) + 3, gh = Math.ceil(CH / cell) + 3;
  const num = new Float32Array(gw * gh), den = new Float32Array(gw * gh), rc = r / cell, rc2 = rc * rc;
  for (let i = 0; i < NP; i++) {
    const x = PX[2 * i] * scale - ox + pad, y = PX[2 * i + 1] * scale - oy + pad, v = WT[i];
    const gx = x / cell + 1, gy = y / cell + 1;
    if (gx < -rc || gy < -rc || gx > gw + rc || gy > gh + rc) continue;
    const x0 = Math.max(0, Math.ceil(gx - rc)), x1 = Math.min(gw - 1, Math.floor(gx + rc));
    const y0 = Math.max(0, Math.ceil(gy - rc)), y1 = Math.min(gh - 1, Math.floor(gy + rc));
    for (let yy = y0; yy <= y1; yy++) {
      const dy = (yy - gy) * (yy - gy), row = yy * gw;
      for (let xx = x0; xx <= x1; xx++) {
        const d2 = ((xx - gx) * (xx - gx) + dy) / rc2;
        if (d2 < 1) { const q = (1 - d2) * (1 - d2) + 1e-4; num[row + xx] += q * v; den[row + xx] += q; }
      }
    }
  }
  const g = new Float32Array(gw * gh);
  for (let i = 0; i < g.length; i++) g[i] = den[i] > 1e-6 ? num[i] / den[i] : -1;
  const vmin = rango[0], vmax = Math.max(rango[1], vmin + 0.1);
  const colI = new Int32Array(DW), colT = new Float32Array(DW);
  for (let x = 0; x < DW; x++) { const f = ((x + .5) / dpr) / cell + 1; colI[x] = f | 0; colT[x] = f - colI[x]; }
  const cls = new Int8Array(DW * DH);
  for (let y = 0; y < DH; y++) {
    const f = ((y + .5) / dpr) / cell + 1, j = f | 0, ty = f - j, r0 = j * gw, r1 = r0 + gw, o = y * DW;
    for (let x = 0; x < DW; x++) {
      const i = colI[x], tx = colT[x];
      const a0 = g[r0 + i], a1 = g[r0 + i + 1], b0 = g[r1 + i], b1 = g[r1 + i + 1];
      if (a0 < 0 || a1 < 0 || b0 < 0 || b1 < 0) { cls[o + x] = -1; continue; }
      const a = a0 + (a1 - a0) * tx, b = b0 + (b1 - b0) * tx, v = a + (b - a) * ty;
      cls[o + x] = Math.max(0, Math.min(N - 1, Math.floor((v - vmin) / (vmax - vmin) * N)));
    }
  }
  const img = new Uint32Array(DW * DH);
  for (let y = 0; y < DH; y++) {
    const o = y * DW;
    for (let x = 0; x < DW; x++) {
      const i = o + x, k = cls[i]; if (k < 0) continue;
      img[i] = (edges && ((x > 0 && cls[i - 1] !== k) || (y > 0 && cls[i - DW] !== k))) ? E[k] : P[k];
    }
  }
  return { id: job.id, stage, dpr, DW, DH, gw, cell, norm: 1, vmin, vmax, interp: true,
    ms: performance.now() - t0, img: img.buffer, cls: cls.buffer, g: g.buffer, vis: new Float32Array(0).buffer };
}

function render(job, dpr, stage) {
  if (job.interp) return renderInterp(job, dpr, stage);
  const t0 = performance.now();
  const { W, H, pad, scale, ox, oy, h, mpp, N, floor, P, E, edges } = job;
  const CW = W + 2 * pad, CH = H + 2 * pad;
  const DW = Math.round(CW * dpr), DH = Math.round(CH * dpr);
  const r = h / mpp, cell = Math.max(1.5, Math.min(4, r / 8));
  const gw = Math.ceil(CW / cell) + 3, gh = Math.ceil(CH / cell) + 3;
  const g = new Float32Array(gw * gh), rc = r / cell, rc2 = rc * rc;
  const norm = 3 / (Math.PI * (h / 1000) ** 2);

  // --- Kernel cuártico (igual que QGIS), con peso por punto
  const visTmp = [];
  for (let i = 0; i < NP; i++) {
    const x = PX[2 * i] * scale - ox + pad, y = PX[2 * i + 1] * scale - oy + pad, w = WT[i];
    const gx = x / cell + 1, gy = y / cell + 1;
    if (gx < -rc || gy < -rc || gx > gw + rc || gy > gh + rc) continue;
    if (x >= pad - 4 && y >= pad - 4 && x <= pad + W + 4 && y <= pad + H + 4) visTmp.push(x, y, i);
    const x0 = Math.max(0, Math.ceil(gx - rc)), x1 = Math.min(gw - 1, Math.floor(gx + rc));
    const y0 = Math.max(0, Math.ceil(gy - rc)), y1 = Math.min(gh - 1, Math.floor(gy + rc));
    for (let yy = y0; yy <= y1; yy++) {
      const dy = (yy - gy) * (yy - gy), row = yy * gw;
      for (let xx = x0; xx <= x1; xx++) {
        const d2 = ((xx - gx) * (xx - gx) + dy) / rc2; if (d2 < 1) { const q = 1 - d2; g[row + xx] += w * q * q; }
      }
    }
  }

  // --- Umbrales logarítmicos
  const vmax = refMax(h), vmin = vmax * floor / 100, lmin = Math.log(vmin), lmax = Math.log(vmax);
  const th = new Float32Array(N + 1);
  for (let k = 0; k <= N; k++) th[k] = Math.exp(lmin + (lmax - lmin) * k / N) / norm;
  th[N] = Infinity;

  // --- Interpolación a cada píxel físico + clasificación
  const colI = new Int32Array(DW), colT = new Float32Array(DW);
  for (let x = 0; x < DW; x++) { const f = ((x + .5) / dpr) / cell + 1; colI[x] = f | 0; colT[x] = f - colI[x]; }
  const cls = new Int8Array(DW * DH), t0th = th[0];
  for (let y = 0; y < DH; y++) {
    const f = ((y + .5) / dpr) / cell + 1, j = f | 0, ty = f - j, r0 = j * gw, r1 = r0 + gw, o = y * DW;
    for (let x = 0; x < DW; x++) {
      const i = colI[x], tx = colT[x];
      const a = g[r0 + i] + (g[r0 + i + 1] - g[r0 + i]) * tx, b = g[r1 + i] + (g[r1 + i + 1] - g[r1 + i]) * tx;
      const v = a + (b - a) * ty;
      if (!(v >= t0th)) { cls[o + x] = -1; continue; }
      let k = 0; while (v >= th[k + 1]) k++;
      cls[o + x] = k;
    }
  }

  // --- Pintado con contornos de 1 px físico
  const img = new Uint32Array(DW * DH);
  for (let y = 0; y < DH; y++) {
    const o = y * DW;
    for (let x = 0; x < DW; x++) {
      const i = o + x, k = cls[i];
      if (k < 0) continue;
      img[i] = (edges && ((x > 0 && cls[i - 1] !== k) || (y > 0 && cls[i - DW] !== k))) ? E[k] : P[k];
    }
  }
  const vis = new Float32Array(visTmp);
  return {
    id: job.id, stage, dpr, DW, DH, gw, cell, norm, vmin, vmax,
    ms: performance.now() - t0,
    img: img.buffer, cls: cls.buffer, g: g.buffer, vis: vis.buffer,
  };
}
