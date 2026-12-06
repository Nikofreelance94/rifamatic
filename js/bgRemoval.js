let removeBackgroundFn = null;

/**
 * Remueve el fondo de una foto de producto directamente en el navegador del usuario.
 * Utiliza import() dinámico para no penalizar la carga inicial (LCP/TBT).
 */
export async function processPrizeImage(file, onProgress = () => {}) {
  if (!removeBackgroundFn) {
    onProgress(5, 'Cargando motor de IA (solo la primera vez)...');
    const mod = await import('https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.5.5/+esm');
    removeBackgroundFn = mod.removeBackground;
  }

  onProgress(15, 'Optimizando resolución de la foto...');
  const resizedBlob = await resizeImageIfNeeded(file, 1000);

  const resultBlob = await removeBackgroundFn(resizedBlob, {
    output: { format: 'image/png', quality: 0.9 },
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

/**
 * Redimensiona la imagen a un máximo de maxSize px para ahorrar memoria móvil y Storage.
 */
export async function resizeImageIfNeeded(file, maxSize = 1000) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));

  if (scale === 1 && file.type === 'image/png') {
    bitmap.close();
    return file;
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 0.92));
}