let removeBackgroundFn = null;

/**
 * Remueve el fondo usando IA en el navegador (@imgly/background-removal, carga diferida).
 * Ideal para fotos de premios o logotipos complejos sobre fotografías.
 */
export async function removeImageBackground(fileOrBlob, onProgress = () => {}, maxSize = 1000) {
  if (!removeBackgroundFn) {
    onProgress(5, 'Cargando motor de IA (solo la primera vez)...');
    const mod = await import('https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.5.5/+esm');
    removeBackgroundFn = mod.removeBackground;
  }

  onProgress(15, 'Optimizando resolución...');
  const resizedBlob = await resizeImageIfNeeded(fileOrBlob, maxSize);

  const resultBlob = await removeBackgroundFn(resizedBlob, {
    output: { format: 'image/png', quality: 0.92 },
    progress: (key, current, total) => {
      if (total > 0) {
        const pct = Math.min(99, Math.max(15, Math.round((current / total) * 100)));
        const label = key.includes('fetch') ? 'Descargando modelo IA...' : 'Recortando fondo...';
        onProgress(pct, label);
      }
    }
  });

  onProgress(100, '¡Fondo eliminado!');
  return resultBlob;
}

export const processPrizeImage = removeImageBackground;

/**
 * Detección estricta de transparencia real:
 * Evalúa ÚNICAMENTE el perímetro exterior (borde de 4 px en los 4 lados).
 * Devuelve true solo si >= 25% de los píxeles del perímetro tienen alpha < 200.
 */
export async function hasBorderTransparency(fileOrBlob) {
  const bitmap = await createImageBitmap(fileOrBlob);
  const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(8, Math.round(bitmap.width * scale));
  const h = Math.max(8, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const { data } = ctx.getImageData(0, 0, w, h);
  const border = 4;
  let totalPerimeter = 0;
  let transparentPerimeter = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const isPerimeter = x < border || x >= w - border || y < border || y >= h - border;
      if (!isPerimeter) continue;

      totalPerimeter++;
      const alpha = data[(y * w + x) * 4 + 3];
      if (alpha < 200) transparentPerimeter++;
    }
  }

  return totalPerimeter > 0 && (transparentPerimeter / totalPerimeter) >= 0.25;
}

/**
 * Varita Mágica instantánea en Canvas 2D para logotipos con cualquier fondo sólido:
 * 1. Muestrea 4x4 px en las 4 esquinas para encontrar el color dominante de fondo.
 * 2. Flood-Fill iterativo (BFS con cola) desde todo el perímetro exterior (tolerancia = 42),
 *    protegiendo automáticamente interiores cerrados de letras y figuras.
 * 3. Suavizado (feathering = 24) sobre la frontera para evitar bordes dentados.
 * 4. Auto-trim del margen transparente sobrante dejando 8 px de respiro.
 */
export async function removeCornerBackground(fileOrBlob, tolerance = 42) {
  const resized = await resizeImageIfNeeded(fileOrBlob, 640);
  const bitmap = await createImageBitmap(resized);
  const w = bitmap.width;
  const h = bitmap.height;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // 1. Muestreo 4x4 en las 4 esquinas
  const patch = Math.min(4, w, h);
  const cornerCoords = [
    [0, 0],
    [w - patch, 0],
    [0, h - patch],
    [w - patch, h - patch]
  ];

  const corners = cornerCoords.map(([cx, cy]) => samplePatchAvg(data, w, cx, cy, patch));
  const bg = pickDominantCornerColor(corners);

  const totalPixels = w * h;
  const visited = new Uint8Array(totalPixels);
  const isBg = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let head = 0;
  let tail = 0;

  const tolSq = tolerance * tolerance;
  const matchesBg = (idx) => {
    const o = idx * 4;
    if (data[o + 3] < 20) return true;
    const dr = data[o] - bg.r;
    const dg = data[o + 1] - bg.g;
    const db = data[o + 2] - bg.b;
    return (dr * dr + dg * dg + db * db) <= tolSq;
  };

  // Sembrar desde los 4 bordes exteriores
  const enqueueIfBg = (x, y) => {
    const idx = y * w + x;
    if (visited[idx]) return;
    visited[idx] = 1;
    if (matchesBg(idx)) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    enqueueIfBg(x, 0);
    enqueueIfBg(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    enqueueIfBg(0, y);
    enqueueIfBg(w - 1, y);
  }

  // 2. Flood-Fill iterativo BFS (4-conectado)
  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;

    if (x > 0) enqueueIfBg(x - 1, y);
    if (x < w - 1) enqueueIfBg(x + 1, y);
    if (y > 0) enqueueIfBg(x, y - 1);
    if (y < h - 1) enqueueIfBg(x, y + 1);
  }

  // Aplicar transparencia al fondo conectado
  for (let idx = 0; idx < totalPixels; idx++) {
    if (isBg[idx]) {
      data[idx * 4 + 3] = 0;
    }
  }

  // 3. Feathering ligero (24) en píxeles de frontera adyacentes al fondo eliminado
  const feather = 24;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (isBg[idx]) continue;

      const touchesBg =
        isBg[idx - 1] || isBg[idx + 1] || isBg[idx - w] || isBg[idx + w] ||
        isBg[idx - w - 1] || isBg[idx - w + 1] || isBg[idx + w - 1] || isBg[idx + w + 1];
      if (!touchesBg) continue;

      const o = idx * 4;
      const dist = Math.sqrt(
        Math.pow(data[o] - bg.r, 2) +
        Math.pow(data[o + 1] - bg.g, 2) +
        Math.pow(data[o + 2] - bg.b, 2)
      );

      if (dist < tolerance + feather) {
        const ratio = Math.max(0, Math.min(1, (dist - tolerance * 0.7) / (feather + tolerance * 0.3)));
        data[o + 3] = Math.round(data[o + 3] * ratio);
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // 4. Auto-trim con 8 px de respiro
  return autoTrimTransparentCanvas(canvas, 8, resized);
}

function samplePatchAvg(data, width, startX, startY, patch) {
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;

  for (let dy = 0; dy < patch; dy++) {
    for (let dx = 0; dx < patch; dx++) {
      const o = ((startY + dy) * width + (startX + dx)) * 4;
      r += data[o];
      g += data[o + 1];
      b += data[o + 2];
      count++;
    }
  }
  return { r: r / count, g: g / count, b: b / count };
}

function pickDominantCornerColor(corners) {
  let bestCluster = [corners[0]];

  for (let i = 0; i < corners.length; i++) {
    const cluster = [corners[i]];
    for (let j = 0; j < corners.length; j++) {
      if (i === j) continue;
      const dist = Math.sqrt(
        Math.pow(corners[i].r - corners[j].r, 2) +
        Math.pow(corners[i].g - corners[j].g, 2) +
        Math.pow(corners[i].b - corners[j].b, 2)
      );
      if (dist <= 38) cluster.push(corners[j]);
    }
    if (cluster.length > bestCluster.length) bestCluster = cluster;
  }

  const len = bestCluster.length;
  return {
    r: Math.round(bestCluster.reduce((acc, c) => acc + c.r, 0) / len),
    g: Math.round(bestCluster.reduce((acc, c) => acc + c.g, 0) / len),
    b: Math.round(bestCluster.reduce((acc, c) => acc + c.b, 0) / len)
  };
}

function autoTrimTransparentCanvas(sourceCanvas, padding = 8, fallbackBlob = null) {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const ctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  const { data } = ctx.getImageData(0, 0, w, h);

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 18) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // Salvaguarda si la imagen quedó completamente vacía
  if (maxX < minX || maxY < minY) {
    return fallbackBlob || new Promise((resolve) => sourceCanvas.toBlob(resolve, 'image/png', 0.95));
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const out = document.createElement('canvas');
  out.width = cropW + padding * 2;
  out.height = cropH + padding * 2;
  const outCtx = out.getContext('2d');
  outCtx.drawImage(sourceCanvas, minX, minY, cropW, cropH, padding, padding, cropW, cropH);

  return new Promise((resolve) => out.toBlob(resolve, 'image/png', 0.95));
}

export async function resizeImageIfNeeded(fileOrBlob, maxSize = 1000) {
  const bitmap = await createImageBitmap(fileOrBlob);
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));

  if (scale === 1 && fileOrBlob.type === 'image/png') {
    bitmap.close();
    return fileOrBlob;
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 0.92));
}
