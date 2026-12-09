/**
 * RIFAMATIC — Paleta de 3 colores con contraste automático + Extractor de Marco Canva (Fase 13)
 */

/**
 * A partir de los 3 colores elegidos (bg, primary, accent), deriva automáticamente:
 * - secondary: versión armonizada/oscurecida de bg para degradados radiales
 * - text: #FFFFFF o #0F172A con contraste óptimo sobre primary
 * - accent_text: #FFFFFF o #0F172A con contraste óptimo sobre accent (insignia del precio)
 */
export function deriveFullPalette(bg, primary, accent) {
  const safeBg = normalizeHex(bg, '#E2C530');
  const safePrimary = normalizeHex(primary, '#003C38');
  const safeAccent = normalizeHex(accent, '#10B981');

  const secondary = darkenHex(safeBg, 24);
  const text = getBestTextOnBg(safePrimary);
  const accent_text = getBestTextOnBg(safeAccent);

  return {
    bg: safeBg,
    primary: safePrimary,
    secondary,
    accent: safeAccent,
    text,
    accent_text
  };
}

export async function extractPaletteFromImage(source) {
  return extractPaletteFromImages([source]);
}

/**
 * Extrae 3 colores principales + derivados combinando Logo y/o Foto del Premio.
 */
export async function extractPaletteFromImages(sourcesArray = []) {
  const validSources = (Array.isArray(sourcesArray) ? sourcesArray : [sourcesArray]).filter(Boolean);
  if (validSources.length === 0) {
    throw new Error('Sube un logotipo o la foto del premio para extraer la paleta.');
  }

  const images = (await Promise.all(validSources.map((src) => resolveDrawableImage(src)))).filter(Boolean);
  if (images.length === 0) {
    throw new Error('No se pudieron leer las imágenes para extraer colores.');
  }

  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const buckets = new Map();
  const fallbackBuckets = new Map();

  images.forEach((img, idx) => {
    const weight = images.length > 1 ? (idx === 0 ? 1.25 : 1.0) : 1.0;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);
    sampleImageDataIntoBuckets(ctx.getImageData(0, 0, size, size), buckets, fallbackBuckets, weight);
  });

  return finalizeThreeColorPalette(buckets, fallbackBuckets);
}

/**
 * Analiza un diseño vertical 9:16 de Canva IGNORANDO todos los píxeles dentro de excludeRect
 * (coordenadas en lienzo 1080x1920) para que la tabla blanca no contamine los 3 colores del arte.
 */
export async function extractPaletteFromFrame(source, excludeRect = null) {
  const img = await resolveDrawableImage(source);
  if (!img) {
    throw new Error('No se pudo leer la imagen de Canva para extraer su paleta.');
  }

  const sampleW = 108;
  const sampleH = 192;
  const canvas = document.createElement('canvas');
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  // Cover exacto 9:16 para que las coordenadas coincidan con 1080x1920
  const scale = Math.max(sampleW / img.width, sampleH / img.height);
  const drawW = img.width * scale;
  const drawH = img.height * scale;
  ctx.drawImage(img, (sampleW - drawW) / 2, (sampleH - drawH) / 2, drawW, drawH);

  const imgData = ctx.getImageData(0, 0, sampleW, sampleH);
  const buckets = new Map();
  const fallbackBuckets = new Map();

  let ex0 = -1;
  let ey0 = -1;
  let ex1 = -1;
  let ey1 = -1;
  if (excludeRect && Number.isFinite(excludeRect.w) && Number.isFinite(excludeRect.h)) {
    // Expande ligeramente 12 px para excluir también el marco blanco inmediato alrededor de la grilla
    ex0 = Math.floor(((excludeRect.x - 12) / 1080) * sampleW);
    ey0 = Math.floor(((excludeRect.y - 12) / 1920) * sampleH);
    ex1 = Math.ceil(((excludeRect.x + excludeRect.w + 12) / 1080) * sampleW);
    ey1 = Math.ceil(((excludeRect.y + excludeRect.h + 12) / 1920) * sampleH);
  }

  sampleImageDataIntoBuckets(imgData, buckets, fallbackBuckets, 1.0, (x, y) => {
    return x >= ex0 && x <= ex1 && y >= ey0 && y <= ey1;
  });

  return finalizeThreeColorPalette(buckets, fallbackBuckets);
}

function sampleImageDataIntoBuckets(imgData, buckets, fallbackBuckets, weight, skipPredicate = null) {
  const { data, width, height } = imgData;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (skipPredicate && skipPredicate(x, y)) continue;

      const i = (y * width + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];

      if (a < 128) continue;

      const { s, l } = rgbToHsl(r, g, b);
      const qr = Math.min(255, Math.round(r / 24) * 24);
      const qg = Math.min(255, Math.round(g / 24) * 24);
      const qb = Math.min(255, Math.round(b / 24) * 24);
      const key = `${qr},${qg},${qb}`;

      if (l < 0.92) {
        accumulateBucket(fallbackBuckets, key, r, g, b, s, weight);
      }

      if (l > 0.90 || l < 0.08) continue;
      if (r > 240 && g > 240 && b > 240) continue;
      if (r < 18 && g < 18 && b < 18) continue;

      accumulateBucket(buckets, key, r, g, b, s, weight);
    }
  }
}

function finalizeThreeColorPalette(buckets, fallbackBuckets) {
  const activeMap = buckets.size > 0 ? buckets : fallbackBuckets;
  if (activeMap.size === 0) {
    return deriveFullPalette('#E2C530', '#003C38', '#10B981');
  }

  const ranked = Array.from(activeMap.values())
    .map((entry) => {
      const r = Math.round(entry.rSum / entry.weightSum);
      const g = Math.round(entry.gSum / entry.weightSum);
      const b = Math.round(entry.bSum / entry.weightSum);
      const avgSat = entry.sSum / entry.weightSum;
      return {
        r,
        g,
        b,
        hex: rgbToHex(r, g, b),
        sat: avgSat,
        lum: getRelativeLuminanceRgb(r, g, b),
        score: entry.weightSum * (0.45 + avgSat * 1.55)
      };
    })
    .sort((a, b) => b.score - a.score);

  const dominants = [];
  for (const candidate of ranked) {
    const isDistinct = dominants.every((d) => colorDistance(d, candidate) >= 54);
    if (isDistinct) dominants.push(candidate);
    if (dominants.length === 4) break;
  }
  if (dominants.length === 0) dominants.push(ranked[0]);

  const byLum = [...dominants].sort((a, b) => a.lum - b.lum);
  const bySat = [...dominants].sort((a, b) => b.sat - a.sat);

  // 1. Principal (oscuro y legible sobre blanco y sobre el fondo)
  let primary = byLum[0].hex;
  let guard = 0;
  while (getContrastRatio(primary, '#FFFFFF') < 4.5 && guard < 8) {
    primary = darkenHex(primary, 12);
    guard++;
  }

  // 2. Fondo (claro o medio-vibrante que contraste con primary)
  let bg = dominants.length > 1 ? byLum[byLum.length - 1].hex : lightenHex(dominants[0].hex, 42);
  if (getContrastRatio(bg, primary) < 4.2) {
    let lighter = bg;
    let steps = 0;
    while (getContrastRatio(lighter, primary) < 4.5 && steps < 8) {
      lighter = lightenHex(lighter, 14);
      steps++;
    }
    bg = lighter;
  }

  // 3. Acento (el más vibrante distinto del fondo para que la insignia del precio destaque)
  let accent = bySat.find((c) => colorDistance(c, hexToRgb(bg)) >= 58)?.hex || bySat[0].hex;
  if (getContrastRatio(accent, bg) < 2.2) {
    accent = getRelativeLuminance(bg) > 0.45 ? darkenHex(accent, 34) : lightenHex(accent, 34);
  }

  return deriveFullPalette(bg, primary, accent);
}

function accumulateBucket(map, key, r, g, b, s, weight = 1) {
  let bucket = map.get(key);
  if (!bucket) {
    bucket = { weightSum: 0, rSum: 0, gSum: 0, bSum: 0, sSum: 0 };
    map.set(key, bucket);
  }
  bucket.weightSum += weight;
  bucket.rSum += r * weight;
  bucket.gSum += g * weight;
  bucket.bSum += b * weight;
  bucket.sSum += s * weight;
}

export function getBestTextOnBg(bgHex) {
  return getContrastRatio(bgHex, '#FFFFFF') >= getContrastRatio(bgHex, '#0F172A')
    ? '#FFFFFF'
    : '#0F172A';
}

export function lightenHex(hex, percent = 18) {
  const { r, g, b } = hexToRgb(hex);
  const f = Math.max(0, Math.min(100, percent)) / 100;
  return rgbToHex(
    Math.round(r + (255 - r) * f),
    Math.round(g + (255 - g) * f),
    Math.round(b + (255 - b) * f)
  );
}

export function darkenHex(hex, percent = 22) {
  const { r, g, b } = hexToRgb(hex);
  const f = 1 - Math.max(0, Math.min(100, percent)) / 100;
  return rgbToHex(Math.round(r * f), Math.round(g * f), Math.round(b * f));
}

export function getRelativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  return getRelativeLuminanceRgb(r, g, b);
}

export function getContrastRatio(hex1, hex2) {
  const l1 = getRelativeLuminance(hex1);
  const l2 = getRelativeLuminance(hex2);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

function normalizeHex(hex, fallback) {
  const clean = String(hex || '').trim();
  return /^#[0-9A-Fa-f]{6}$/.test(clean) ? clean.toUpperCase() : fallback;
}

function getRelativeLuminanceRgb(r, g, b) {
  const [rs, gs, bs] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16)
    };
  }
  if (clean.length !== 6) return { r: 226, g: 197, b: 48 };
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16)
  };
}

function rgbToHex(r, g, b) {
  const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  }
  return { s, l };
}

function colorDistance(a, b) {
  return Math.sqrt(
    Math.pow(a.r - b.r, 2) +
    Math.pow(a.g - b.g, 2) +
    Math.pow(a.b - b.b, 2)
  );
}

function resolveDrawableImage(source) {
  if (!source) return Promise.resolve(null);

  if (source instanceof Blob) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(source);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });
  }

  if (typeof source === 'string') {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      const sep = source.includes('?') ? '&' : '?';
      img.src = source.startsWith('blob:') ? source : `${source}${sep}cors=1`;
    });
  }

  return Promise.resolve(source);
}
