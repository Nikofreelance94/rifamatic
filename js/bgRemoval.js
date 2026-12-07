let removeBackgroundFn = null;

/**
 * Remueve el fondo de cualquier imagen (premio o logotipo) usando IA en el navegador.
 * Carga diferida: no impacta el tiempo de carga inicial ni PageSpeed en móviles.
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

// Alias retrocompatible
export const processPrizeImage = removeImageBackground;

/**
 * Detecta en un canvas oculto si la imagen ya posee píxeles transparentes (alpha < 250).
 */
export async function hasTransparency(fileOrBlob) {
  const bitmap = await createImageBitmap(fileOrBlob);
  const sampleSize = 128;
  const scale = Math.min(1, sampleSize / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const { data } = ctx.getImageData(0, 0, w, h);
  let transparentCount = 0;

  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 250) {
      transparentCount++;
      // Con al menos 15 píxeles transparentes ya es un PNG con canal alfa real
      if (transparentCount >= 15) return true;
    }
  }
  return false;
}

/**
 * Filtro instantáneo en Canvas 2D para logos planos o tipográficos sobre fondo blanco.
 * Aplica suavizado progresivo en el borde para evitar halos dentados.
 */
export async function removeWhiteBackground(fileOrBlob, tolerance = 42) {
  const resized = await resizeImageIfNeeded(fileOrBlob, 800);
  const bitmap = await createImageBitmap(resized);

  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imageData.data;
  const feather = 28;

  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const a = d[i + 3];
    if (a === 0) continue;

    // Distancia euclidiana al blanco puro (255, 255, 255)
    const dist = Math.sqrt(
      Math.pow(255 - r, 2) +
      Math.pow(255 - g, 2) +
      Math.pow(255 - b, 2)
    );

    if (dist <= tolerance) {
      d[i + 3] = 0;
    } else if (dist < tolerance + feather) {
      const ratio = (dist - tolerance) / feather;
      d[i + 3] = Math.round(a * ratio);
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 0.95));
}

/**
 * Redimensiona la imagen a un máximo de maxSize px para ahorrar memoria móvil y Storage.
 */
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