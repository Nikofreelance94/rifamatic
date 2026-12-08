/**
 * RIFAMATIC — Extractor nativo de paleta combinada (Logo + Premio) + contraste (Fase 12)
 */

export async function extractPaletteFromImage(source) {
  return extractPaletteFromImages([source]);
}

/**
 * Analiza una o más imágenes (ej. [logoSource, prizeSource]) en canvas temporales 64x64,
 * fusiona sus píxeles dominantes ignorando transparencia y neutros puros,
 * y construye una paleta armónica de 5 colores con contraste garantizado.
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

  // Pondera ligeramente el logo (índice 0 cuando hay 2 imágenes) para preservar identidad de marca
  images.forEach((img, idx) => {
    const weight = images.length > 1 ? (idx === 0 ? 1.25 : 1.0) : 1.0;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);

    const { data } = ctx.getImageData(0, 0, size, size);

    for (let i = 0; i < data.length; i += 4) {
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
  });

  const activeMap = buckets.size > 0 ? buckets : fallbackBuckets;
  if (activeMap.size === 0) {
    return {
      bg: '#E2C530',
      primary: '#003C38',
      secondary: '#C7A91E',
      accent: '#10B981',
      text: '#FFFFFF'
    };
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
    const isDistinct = dominants.every((d) => colorDistance(d, candidate) >= 56);
    if (isDistinct) dominants.push(candidate);
    if (dominants.length === 4) break;
  }

  if (dominants.length === 0) dominants.push(ranked[0]);

  return buildHarmonicPalette(dominants);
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

function buildHarmonicPalette(dominants) {
  const byLum = [...dominants].sort((a, b) => a.lum - b.lum);
  const bySat = [...dominants].sort((a, b) => b.sat - a.sat);

  let primary = byLum[0].hex;
  let guard = 0;
  while (getContrastRatio(primary, '#FFFFFF') < 4.5 && guard < 8) {
    primary = darkenHex(primary, 12);
    guard++;
  }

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

  let secondary = dominants.length >= 3 ? dominants[1].hex : darkenHex(bg, 28);
  if (colorDistance(hexToRgb(bg), hexToRgb(secondary)) < 32) {
    secondary = darkenHex(bg, 30);
  }

  const accent = bySat[0].hex;
  const text = getContrastRatio(primary, '#FFFFFF') >= getContrastRatio(primary, '#0F172A')
    ? '#FFFFFF'
    : '#0F172A';

  return { bg, primary, secondary, accent, text };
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
