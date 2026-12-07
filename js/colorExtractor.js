/**
 * RIFAMATIC — Extractor nativo de paleta desde logotipo + utilidades de color (Fase 10)
 * 100% client-side sin librerías externas.
 */

export async function extractPaletteFromImage(source) {
  const img = await resolveDrawableImage(source);
  if (!img) throw new Error('No se pudo leer la imagen del logotipo.');

  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(img, 0, 0, size, size);

  const { data } = ctx.getImageData(0, 0, size, size);
  const buckets = new Map();
  const fallbackBuckets = new Map();

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];

    // Ignorar píxeles transparentes o semitransparentes de borde
    if (a < 128) continue;

    const { s, l } = rgbToHsl(r, g, b);

    // Cuantización en pasos de 24 para agrupar tonos cercanos
    const qr = Math.min(255, Math.round(r / 24) * 24);
    const qg = Math.min(255, Math.round(g / 24) * 24);
    const qb = Math.min(255, Math.round(b / 24) * 24);
    const key = `${qr},${qg},${qb}`;

    // Guardar también un respaldo por si el logo es 100% monocromático/oscuro
    if (l < 0.92) {
      accumulateBucket(fallbackBuckets, key, r, g, b, s);
    }

    // Descartar casi blancos y casi negros puros
    if (l > 0.90 || l < 0.08) continue;
    if (r > 240 && g > 240 && b > 240) continue;
    if (r < 18 && g < 18 && b < 18) continue;

    accumulateBucket(buckets, key, r, g, b, s);
  }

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

  // Ponderar frecuencia junto con saturación para priorizar colores reales de marca
  const ranked = Array.from(activeMap.values())
    .map((entry) => {
      const r = Math.round(entry.rSum / entry.count);
      const g = Math.round(entry.gSum / entry.count);
      const b = Math.round(entry.bSum / entry.count);
      const avgSat = entry.sSum / entry.count;
      return {
        r,
        g,
        b,
        hex: rgbToHex(r, g, b),
        sat: avgSat,
        lum: getRelativeLuminanceRgb(r, g, b),
        score: entry.count * (0.45 + avgSat * 1.55)
      };
    })
    .sort((a, b) => b.score - a.score);

  // Seleccionar hasta 3 dominantes visualmente distintos
  const dominants = [];
  for (const candidate of ranked) {
    const isDistinct = dominants.every((d) => colorDistance(d, candidate) >= 58);
    if (isDistinct) dominants.push(candidate);
    if (dominants.length === 3) break;
  }

  if (dominants.length === 0) dominants.push(ranked[0]);

  return buildHarmonicPalette(dominants);
}

function accumulateBucket(map, key, r, g, b, s) {
  let bucket = map.get(key);
  if (!bucket) {
    bucket = { count: 0, rSum: 0, gSum: 0, bSum: 0, sSum: 0 };
    map.set(key, bucket);
  }
  bucket.count++;
  bucket.rSum += r;
  bucket.gSum += g;
  bucket.bSum += b;
  bucket.sSum += s;
}

/**
 * Construye una paleta de 5 colores garantizando legibilidad:
 * - primary: tono de marca oscuro/rico con buen contraste frente a texto blanco y frente al fondo.
 * - bg: tono luminoso o vibrante de la marca para destacar el premio y sostener texto en primary.
 * - secondary: tono de acompañamiento (ideal para degradado radial-bicolor).
 * - accent: color más saturado para acentos y medallas.
 * - text: texto óptimo sobre las franjas primary (#FFFFFF o #0F172A).
 */
function buildHarmonicPalette(dominants) {
  const byLum = [...dominants].sort((a, b) => a.lum - b.lum);
  const bySat = [...dominants].sort((a, b) => b.sat - a.sat);

  // 1. Primario: el dominante más oscuro, oscurecido suavemente si le falta contraste contra blanco
  let primary = byLum[0].hex;
  let guard = 0;
  while (getContrastRatio(primary, '#FFFFFF') < 4.5 && guard < 8) {
    primary = darkenHex(primary, 12);
    guard++;
  }

  // 2. Fondo (bg): si hay un dominante más claro/vibrante que contraste con primary, usarlo;
  // si no, derivar un fondo armónico claro/vibrante a partir del segundo color o del principal.
  let bg = dominants.length > 1 ? byLum[byLum.length - 1].hex : lightenHex(dominants[0].hex, 42);

  if (getContrastRatio(bg, primary) < 4.2) {
    // Probar aclarando el candidato de fondo para lograr un afiche limpio y legible
    let lighter = bg;
    let steps = 0;
    while (getContrastRatio(lighter, primary) < 4.5 && steps < 8) {
      lighter = lightenHex(lighter, 14);
      steps++;
    }
    bg = lighter;
  }

  // 3. Secundario: tono complementario o versión más profunda del fondo (para radial-bicolor)
  let secondary = dominants.length >= 3
    ? dominants[1].hex
    : darkenHex(bg, 28);

  if (colorDistance(hexToRgb(bg), hexToRgb(secondary)) < 32) {
    secondary = darkenHex(bg, 30);
  }

  // 4. Acento: el color más vibrante detectado
  const accent = bySat[0].hex;

  // 5. Texto sobre franjas primary
  const text = getContrastRatio(primary, '#FFFFFF') >= getContrastRatio(primary, '#0F172A')
    ? '#FFFFFF'
    : '#0F172A';

  return { bg, primary, secondary, accent, text };
}

/* ============================================================================
 * UTILIDADES DE COLOR EXPORTADAS (usadas también por canvasEngine.js)
 * ========================================================================== */

export function lightenHex(hex, percent = 18) {
  const { r, g, b } = hexToRgb(hex);
  const f = Math.max(0, Math.min(100, percent)) / 100;
  const nr = Math.round(r + (255 - r) * f);
  const ng = Math.round(g + (255 - g) * f);
  const nb = Math.round(b + (255 - b) * f);
  return rgbToHex(nr, ng, nb);
}

export function darkenHex(hex, percent = 22) {
  const { r, g, b } = hexToRgb(hex);
  const f = 1 - Math.max(0, Math.min(100, percent)) / 100;
  const nr = Math.round(r * f);
  const ng = Math.round(g * f);
  const nb = Math.round(b * f);
  return rgbToHex(nr, ng, nb);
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