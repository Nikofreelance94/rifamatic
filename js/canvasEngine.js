import { formatCurrency, formatDrawDate } from './supabaseClient.js';
import { resolveRaffleDesign, loadFontPreset, normalizeGridRect } from './templates.js';
import { lightenHex, darkenHex, getRelativeLuminance, getContrastRatio, getBestTextOnBg } from './colorExtractor.js';

const imageCache = new Map();
const pathCache = new Map();

export function loadImageCORS(url) {
  if (!url) return Promise.resolve(null);
  if (imageCache.has(url)) return Promise.resolve(imageCache.get(url));

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!url.startsWith('blob:')) imageCache.set(url, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    const sep = url.includes('?') ? '&' : '?';
    img.src = url.startsWith('blob:') ? url : `${url}${sep}cors=1`;
  });
}

export async function renderPost(mode, canvas, raffle, ticketsMap) {
  const { template, palette, fontPreset } = resolveRaffleDesign(raffle);
  const ctx = canvas.getContext('2d');
  canvas.width = template.width;
  canvas.height = template.height;

  // MODO CANVA
  if (palette.design_mode === 'canva-custom') {
    const [, canvaBgImg] = await Promise.all([
      loadFontPreset(fontPreset.id),
      loadImageCORS(palette.custom_bg_url)
    ]);
    renderCanvaCustomPost(ctx, mode, template, raffle, palette, fontPreset, ticketsMap, canvaBgImg);
    return;
  }

  // MODO DISEÑO EDITORIAL AUTOMÁTICO
  const [, prizeImg, logoImg] = await Promise.all([
    loadFontPreset(fontPreset.id),
    loadImageCORS(raffle.prize_image_url),
    loadImageCORS(raffle.logo_url)
  ]);

  const assets = { prizeImg, logoImg };

  // CAPA 1: 01_Fondo (5 Atmósferas Canvas 2D)
  drawEditorialBackground(ctx, template, palette);

  // CAPA 2: 02_Nucleo_1000x1000 (Venta / Cobro / Ganador)
  drawLayerCore(ctx, mode, template, raffle, palette, fontPreset, ticketsMap);

  // CAPA 3: 03_Marco_Fijo (ENCIMA del núcleo)
  drawLayerFixedFrame(ctx, template, raffle, palette, fontPreset, assets);

  // CAPA 4: Trazos originales de Illustrator únicamente en atmósfera 'editorial-clean'
  if (palette.bg_style === 'editorial-clean') {
    drawIllustratorOverlay(ctx, template, palette);
  }
}

export async function renderCanvaCalibrationPreview(canvas, bgUrl, gridRect, transparentFree) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const scaleX = w / 1080;
  const scaleY = h / 1920;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, h);

  const img = await loadImageCORS(bgUrl);
  if (img) {
    drawImageCover(ctx, img, 0, 0, w, h);
  } else {
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Sube tu diseño Canva 9:16', w / 2, h / 2);
  }

  const r = normalizeGridRect(gridRect);
  const rx = r.x * scaleX;
  const ry = r.y * scaleY;
  const rw = r.w * scaleX;
  const rh = r.h * scaleY;

  ctx.save();
  ctx.fillStyle = transparentFree ? 'rgba(16, 185, 129, 0.14)' : 'rgba(255, 255, 255, 0.72)';
  ctx.fillRect(rx, ry, rw, rh);

  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 1;
  const cw = rw / 10;
  const ch = rh / 10;
  for (let i = 1; i < 10; i++) {
    ctx.beginPath();
    ctx.moveTo(rx + cw * i, ry);
    ctx.lineTo(rx + cw * i, ry + rh);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(rx, ry + ch * i);
    ctx.lineTo(rx + rw, ry + ch * i);
    ctx.stroke();
  }

  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(rx, ry, rw, rh);
  ctx.restore();
}

export function downloadCanvasPNG(canvas, filename) {
  const link = document.createElement('a');
  link.download = filename;
  link.href = canvas.toDataURL('image/png', 1.0);
  link.click();
}

/* ============================================================================
 * MODO "TRAE TU DISEÑO DE CANVA"
 * ========================================================================== */
function renderCanvaCustomPost(ctx, mode, template, raffle, palette, fontPreset, ticketsMap, canvaBgImg) {
  const { width, height } = template;
  const rect = normalizeGridRect(palette.grid_rect);

  if (canvaBgImg) {
    drawImageCover(ctx, canvaBgImg, 0, 0, width, height);
  } else {
    ctx.fillStyle = palette.bg || '#1E293B';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 36px ${fontPreset.bodyFamily}`;
    ctx.fillText('Sube tu diseño base de Canva (1080×1920)', width / 2, 260);
  }

  if (mode === 'collection') {
    drawSolidCard(ctx, rect.x, rect.y, rect.w, rect.h, 24);
    const pad = Math.round(Math.min(rect.w, rect.h) * 0.055);
    renderCollectionCore(ctx, { x: rect.x + pad, y: rect.y + pad, w: rect.w - pad * 2, h: rect.h - pad * 2 }, palette, fontPreset);
    return;
  }

  if (mode === 'winner') {
    drawSolidCard(ctx, rect.x, rect.y, rect.w, rect.h, 24);
    const pad = Math.round(Math.min(rect.w, rect.h) * 0.055);
    renderWinnerCore(ctx, { x: rect.x + pad, y: rect.y + pad, w: rect.w - pad * 2, h: rect.h - pad * 2 }, raffle, palette, fontPreset, ticketsMap);
    return;
  }

  const transparentFree = Boolean(palette.canva_transparent_free_cells);
  if (transparentFree) {
    renderSalesGrid00to99(ctx, rect, raffle, palette, fontPreset, ticketsMap, { transparentFree: true });
  } else {
    drawSolidCard(ctx, rect.x, rect.y, rect.w, rect.h, 24);
    const pad = Math.round(Math.min(rect.w, rect.h) * 0.04);
    renderSalesGrid00to99(ctx, { x: rect.x + pad, y: rect.y + pad, w: rect.w - pad * 2, h: rect.h - pad * 2 }, raffle, palette, fontPreset, ticketsMap, { transparentFree: false });
  }
}

/* ============================================================================
 * CAPA 1 — 5 ATMÓSFERAS EDITORIALES EN CANVAS 2D
 * ========================================================================== */
function drawEditorialBackground(ctx, template, palette) {
  const { width, height } = template;
  const style = palette.bg_style || 'spotlight-bokeh';
  const lightBg = lightenHex(palette.bg, 20);
  const deepBg = palette.secondary || darkenHex(palette.bg, 24);

  // Base radial atmosférica centrada detrás del premio (x: 540, y: 420)
  const baseGrad = ctx.createRadialGradient(540, 420, 40, 540, 420, 1580);
  if (style === 'solid-minimal') {
    baseGrad.addColorStop(0, lightenHex(palette.bg, 6));
    baseGrad.addColorStop(0.65, palette.bg);
    baseGrad.addColorStop(1, darkenHex(palette.bg, 14));
  } else {
    baseGrad.addColorStop(0, lightBg);
    baseGrad.addColorStop(0.46, palette.bg);
    baseGrad.addColorStop(1, deepBg);
  }
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, width, height);

  if (style === 'solid-minimal') return;

  if (style === 'spotlight-bokeh') {
    drawAtmosphereSpotlightBokeh(ctx, palette);
  } else if (style === 'sunburst-festivo') {
    drawAtmosphereSunburst(ctx, palette);
  } else if (style === 'editorial-clean') {
    drawAtmosphereEditorialClean(ctx, template, palette);
  } else if (style === 'confetti-dots') {
    drawAtmosphereConfettiDots(ctx, palette);
  }
}

function drawAtmosphereSpotlightBokeh(ctx, palette) {
  ctx.save();

  // Halo luminoso detrás del premio
  const glow = ctx.createRadialGradient(560, 355, 20, 560, 355, 420);
  glow.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1080, 760);

  // Círculos bokeh translúcidos SOLO en esquinas superiores e inferiores (nunca en núcleo)
  const bokehs = [
    [95, 78, 86, '#FFFFFF', 0.14],
    [185, 138, 42, palette.accent, 0.18],
    [972, 118, 94, '#FFFFFF', 0.14],
    [905, 245, 52, palette.accent, 0.16],
    [1018, 368, 70, '#FFFFFF', 0.12],
    [76, 446, 56, palette.accent, 0.14],
    [94, 1595, 78, '#FFFFFF', 0.10],
    [1010, 1575, 84, '#FFFFFF', 0.12],
    [964, 1758, 54, palette.accent, 0.14],
    [172, 1765, 46, '#FFFFFF', 0.09]
  ];

  bokehs.forEach(([x, y, r, color, alpha]) => {
    const g = ctx.createRadialGradient(x, y, r * 0.15, x, y, r);
    g.addColorStop(0, hexWithAlpha(color, alpha));
    g.addColorStop(0.75, hexWithAlpha(color, alpha * 0.45));
    g.addColorStop(1, hexWithAlpha(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  });

  // Destellos limpios de 4 puntas en márgenes superiores e inferiores
  const sparkles = [
    [142, 68, 22, '#FFFFFF', 0.72],
    [892, 92, 26, '#FFFFFF', 0.75],
    [986, 232, 18, palette.accent, 0.7],
    [946, 394, 24, '#FFFFFF', 0.65],
    [82, 396, 16, '#FFFFFF', 0.55],
    [606, 1576, 18, '#FFFFFF', 0.55],
    [1016, 1554, 20, '#FFFFFF', 0.65]
  ];

  sparkles.forEach(([x, y, size, color, alpha]) => {
    drawFourPointSparkle(ctx, x, y, size, hexWithAlpha(color, alpha));
  });

  ctx.restore();
}

function drawAtmosphereSunburst(ctx, palette) {
  ctx.save();
  const cx = 540;
  const cy = 365;
  const rays = 18;
  const maxR = 1750;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
  for (let i = 0; i < rays; i++) {
    const a1 = (i * 2 * Math.PI) / rays;
    const a2 = a1 + Math.PI / (rays * 1.9);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, maxR, a1, a2);
    ctx.closePath();
    ctx.fill();
  }

  // Confeti geométrico fino en bordes exteriores
  const pieces = [
    [82, 74, 24, 10, 0.4, palette.accent],
    [174, 106, 18, 8, -0.5, palette.primary],
    [930, 86, 26, 10, -0.35, palette.accent],
    [1015, 196, 20, 9, 0.6, '#FFFFFF'],
    [962, 336, 22, 9, -0.25, palette.primary],
    [76, 424, 18, 8, 0.55, '#FFFFFF'],
    [1018, 438, 22, 9, 0.3, palette.accent],
    [622, 1564, 18, 8, -0.45, palette.accent],
    [1028, 1568, 20, 9, 0.5, '#FFFFFF'],
    [994, 1764, 22, 9, -0.3, palette.primary]
  ];

  pieces.forEach(([x, y, w, h, rot, color]) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = hexWithAlpha(color, 0.55);
    roundRect(ctx, -w / 2, -h / 2, w, h, 4);
    ctx.fill();
    ctx.restore();
  });

  ctx.restore();
}

function drawAtmosphereEditorialClean(ctx, template, palette) {
  ctx.save();
  // Marco perimetral doble sutil
  ctx.strokeStyle = hexWithAlpha(palette.primary, 0.22);
  ctx.lineWidth = 3;
  roundRect(ctx, 20, 20, template.width - 40, template.height - 40, 26);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 2;
  roundRect(ctx, 30, 30, template.width - 60, template.height - 60, 20);
  ctx.stroke();
  ctx.restore();
}

function drawAtmosphereConfettiDots(ctx, palette) {
  ctx.save();
  const spacing = 34;

  // Trama halftone sutil en zona superior (y: 20..470) e inferior (y: 1535..1790)
  ctx.fillStyle = hexWithAlpha(palette.primary, 0.08);
  for (let y = 26; y < 470; y += spacing) {
    const rowShift = ((y / spacing) % 2) * (spacing / 2);
    for (let x = 22; x < 1060; x += spacing) {
      const distToCenter = Math.hypot(x - 540, y - 340);
      if (distToCenter < 260) continue;
      ctx.beginPath();
      ctx.arc(x + rowShift, y, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.fillStyle = hexWithAlpha(palette.primary, 0.06);
  for (let y = 1545; y < 1790; y += spacing) {
    const rowShift = ((y / spacing) % 2) * (spacing / 2);
    for (let x = 22; x < 1060; x += spacing) {
      ctx.beginPath();
      ctx.arc(x + rowShift, y, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Acentos circulares limpios en color accent
  const accents = [
    [98, 92, 16], [192, 62, 10], [954, 110, 18], [1004, 294, 13],
    [936, 424, 11], [76, 444, 12], [612, 1560, 11], [1018, 1756, 14]
  ];
  ctx.fillStyle = hexWithAlpha(palette.accent, 0.42);
  accents.forEach(([x, y, r]) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.restore();
}

function drawFourPointSparkle(ctx, cx, cy, r, fillStyle) {
  ctx.save();
  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx, cy, cx + r, cy);
  ctx.quadraticCurveTo(cx, cy, cx, cy + r);
  ctx.quadraticCurveTo(cx, cy, cx - r, cy);
  ctx.quadraticCurveTo(cx, cy, cx, cy - r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/* ============================================================================
 * CAPA 2 — 02_Nucleo_1000x1000 (Venta / Cobro / Ganador)
 * ========================================================================== */
function drawLayerCore(ctx, mode, template, raffle, palette, fontPreset, ticketsMap) {
  const { card, safe } = template.core;
  drawSolidCard(ctx, card.x, card.y, card.w, card.h, card.radius, card.fill);

  if (mode === 'collection') {
    renderCollectionCore(ctx, safe, palette, fontPreset);
  } else if (mode === 'winner') {
    renderWinnerCore(ctx, safe, raffle, palette, fontPreset, ticketsMap);
  } else {
    renderSalesGrid00to99(ctx, safe, raffle, palette, fontPreset, ticketsMap, { transparentFree: false });
  }
}

function drawSolidCard(ctx, x, y, w, h, radius = 28, fill = '#FFFFFF') {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.18)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = fill;
  roundRect(ctx, x, y, w, h, radius);
  ctx.fill();
  ctx.restore();
}

function renderSalesGrid00to99(ctx, bounds, raffle, palette, fontPreset, ticketsMap, { transparentFree = false } = {}) {
  const cols = 10;
  const rows = 10;
  const markMode = palette.mark_mode === 'tint-fill' ? 'tint-fill' : 'emoji';
  const inkColor = getReadableColorOnWhite(palette.primary);
  const tintColor = palette.accent || palette.primary;

  const cellW = bounds.w / cols;
  const cellH = bounds.h / rows;
  const minCell = Math.min(cellW, cellH);

  ctx.save();

  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const x = bounds.x + c * cellW;
    const y = bounds.y + r * cellH;
    const ticket = ticketsMap.get(i);
    const label = String(i).padStart(2, '0');
    const cx = x + cellW / 2;
    const cy = y + cellH / 2;

    if (transparentFree && !ticket) continue;

    if (!transparentFree) {
      ctx.fillStyle = ticket && markMode === 'tint-fill'
        ? hexWithAlpha(tintColor, 0.22)
        : '#FFFFFF';
      ctx.fillRect(x, y, cellW, cellH);

      ctx.strokeStyle = hexWithAlpha(inkColor, 0.16);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, cellW, cellH);
    } else if (ticket && markMode === 'tint-fill') {
      ctx.fillStyle = hexWithAlpha(tintColor, 0.42);
      roundRect(ctx, x + 3, y + 3, cellW - 6, cellH - 6, Math.max(6, Math.round(minCell * 0.14)));
      ctx.fill();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (ticket) {
      if (markMode === 'tint-fill') {
        if (!transparentFree) {
          const numSize = Math.round(minCell * 0.36);
          ctx.font = `${fontPreset.bodyWeight} ${numSize}px ${fontPreset.bodyFamily}`;
          ctx.fillStyle = hexWithAlpha(inkColor, 0.34);
          ctx.fillText(label, cx, cy + 1);
        }
        ctx.strokeStyle = hexWithAlpha(tintColor, transparentFree ? 0.8 : 0.65);
        ctx.lineWidth = Math.max(2.5, Math.round(minCell * 0.042));
        ctx.beginPath();
        ctx.moveTo(x + cellW * 0.22, y + cellH * 0.78);
        ctx.lineTo(x + cellW * 0.78, y + cellH * 0.22);
        ctx.stroke();
      } else {
        const emojiSize = Math.round(minCell * 0.58);
        ctx.font = `${emojiSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
        ctx.fillStyle = inkColor;
        ctx.fillText(raffle.cover_emoji || '🎟️', cx, cy + 2);
      }
    } else {
      const numSize = Math.round(minCell * 0.38);
      ctx.font = `${fontPreset.bodyWeight} ${numSize}px ${fontPreset.bodyFamily}`;
      ctx.fillStyle = inkColor;
      ctx.fillText(label, cx, cy + 2);
    }
  }

  if (!transparentFree) {
    ctx.strokeStyle = hexWithAlpha(inkColor, 0.38);
    ctx.lineWidth = 2.5;
    ctx.strokeRect(bounds.x, bounds.y, bounds.w, bounds.h);
  }

  ctx.restore();
}

/**
 * POST DE COBRO — Ícono vectorial nativo de advertencia + BOLETA SIN PAGAR NO PARTICIPA
 */
function renderCollectionCore(ctx, safe, palette, fontPreset) {
  const inkColor = getReadableColorOnWhite(palette.primary);
  const pillFill = palette.primary || '#003C38';
  const pillText = getBestTextOnBg(pillFill);
  const accentColor = palette.accent || pillFill;
  const accentContrastOk = getContrastRatio(accentColor, '#FFFFFF') >= 2.1;
  const iconFill = accentContrastOk ? accentColor : pillFill;

  const centerX = safe.x + safe.w / 2;
  const minSide = Math.min(safe.w, safe.h);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Marco interior punteado sutil
  ctx.strokeStyle = hexWithAlpha(inkColor, 0.16);
  ctx.lineWidth = Math.max(3, Math.round(minSide * 0.005));
  ctx.setLineDash([14, 10]);
  roundRect(ctx, safe.x + 14, safe.y + 14, safe.w - 28, safe.h - 28, 22);
  ctx.stroke();
  ctx.setLineDash([]);

  // Ícono vectorial nativo de advertencia (triángulo redondeado + signo "!")
  const triSize = Math.round(minSide * 0.17);
  const triCy = safe.y + Math.round(safe.h * 0.17);
  drawVectorWarningIcon(ctx, centerX, triCy, triSize, iconFill, getBestTextOnBg(iconFill));

  // Cintillo "AVISO IMPORTANTE"
  const pillW = Math.min(safe.w - 72, Math.round(safe.w * 0.62));
  const pillH = Math.max(48, Math.round(safe.h * 0.075));
  const pillY = triCy + Math.round(triSize * 0.72);

  ctx.fillStyle = pillFill;
  roundRect(ctx, centerX - pillW / 2, pillY, pillW, pillH, pillH / 2);
  ctx.fill();

  const badgeSize = fitFontSize(ctx, 'AVISO IMPORTANTE', pillW - 40, Math.round(pillH * 0.5), 18, fontPreset.bodyWeight, fontPreset.bodyFamily);
  ctx.font = `${fontPreset.bodyWeight} ${badgeSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = pillText;
  ctx.fillText('AVISO IMPORTANTE', centerX, pillY + pillH / 2 + 1);

  // Titular gigante balanceado
  const line1 = 'BOLETA SIN PAGAR';
  const line2 = 'NO PARTICIPA';
  const maxHeadlineW = safe.w - 72;
  const maxHeadlineSize = Math.round(minSide * 0.125);
  const headlineSize = Math.min(
    fitFontSize(ctx, line1, maxHeadlineW, maxHeadlineSize, 32, fontPreset.displayWeight, fontPreset.displayFamily),
    fitFontSize(ctx, line2, maxHeadlineW, Math.round(maxHeadlineSize * 1.12), 36, fontPreset.displayWeight, fontPreset.displayFamily)
  );

  const headBaseY = safe.y + Math.round(safe.h * 0.59);
  ctx.font = `${fontPreset.displayWeight} ${headlineSize}px ${fontPreset.displayFamily}`;
  ctx.fillStyle = inkColor;
  ctx.fillText(line1, centerX, headBaseY - headlineSize * 0.56);
  ctx.fillText(line2, centerX, headBaseY + headlineSize * 0.58);

  // Línea divisoria en color acento
  const divW = Math.round(safe.w * 0.34);
  const divY = headBaseY + headlineSize * 1.28;
  ctx.fillStyle = iconFill;
  roundRect(ctx, centerX - divW / 2, divY, divW, Math.max(6, Math.round(minSide * 0.01)), 5);
  ctx.fill();

  // Subtítulo breve neutro
  const subMsg = 'Recuerda confirmar tu pago antes del sorteo';
  const subSize = fitFontSize(ctx, subMsg, safe.w - 84, Math.round(minSide * 0.042), 18, fontPreset.bodyWeight, fontPreset.bodyFamily);
  ctx.font = `${fontPreset.bodyWeight} ${subSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = hexWithAlpha(inkColor, 0.8);
  ctx.fillText(subMsg, centerX, Math.min(safe.y + safe.h - 54, divY + Math.round(safe.h * 0.095)));

  ctx.restore();
}

function drawVectorWarningIcon(ctx, cx, cy, size, fill, innerColor) {
  const halfW = size * 0.58;
  const topY = cy - size * 0.48;
  const botY = cy + size * 0.48;

  ctx.save();
  ctx.fillStyle = fill;
  ctx.strokeStyle = fill;
  ctx.lineWidth = Math.max(12, Math.round(size * 0.16));
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, topY);
  ctx.lineTo(cx + halfW, botY);
  ctx.lineTo(cx - halfW, botY);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();

  // Signo de exclamación limpio
  ctx.fillStyle = innerColor;
  const barW = Math.max(8, Math.round(size * 0.11));
  const barH = Math.round(size * 0.34);
  roundRect(ctx, cx - barW / 2, cy - size * 0.18, barW, barH, barW / 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy + size * 0.30, Math.max(5, Math.round(barW * 0.56)), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * POST DE GANADOR — Confeti fino interior + Medalla bicolor (primary y accent) + Nombre gigante
 */
function renderWinnerCore(ctx, safe, raffle, palette, fontPreset, ticketsMap) {
  const inkColor = getReadableColorOnWhite(palette.primary);
  const pillFill = palette.primary || '#003C38';
  const barTextColor = getBestTextOnBg(pillFill);
  const accentColor = palette.accent || '#10B981';
  const centerX = safe.x + safe.w / 2;
  const minSide = Math.min(safe.w, safe.h);

  const hasWinner = raffle.winner_number !== null && raffle.winner_number !== undefined;
  const winnerIdx = hasWinner ? Number(raffle.winner_number) : null;
  const winnerTicket = hasWinner ? ticketsMap.get(winnerIdx) : null;
  const winnerLabel = hasWinner ? `#${String(winnerIdx).padStart(2, '0')}` : '#--';

  ctx.save();

  // Confeti fino decorativo dentro de la tarjeta blanca
  const confetti = [
    [0.10, 0.18, 16, 7, 0.4, accentColor],
    [0.88, 0.16, 18, 7, -0.5, palette.bg],
    [0.14, 0.36, 12, 12, 0.2, palette.bg],
    [0.86, 0.39, 14, 6, 0.7, pillFill],
    [0.09, 0.58, 18, 7, -0.35, accentColor],
    [0.91, 0.55, 14, 14, 0.4, accentColor],
    [0.18, 0.70, 14, 6, 0.6, pillFill],
    [0.82, 0.72, 16, 7, -0.4, palette.bg]
  ];
  confetti.forEach(([fx, fy, w, h, rot, col]) => {
    ctx.save();
    ctx.translate(safe.x + safe.w * fx, safe.y + safe.h * fy);
    ctx.rotate(rot);
    ctx.fillStyle = hexWithAlpha(col, 0.55);
    roundRect(ctx, -w / 2, -h / 2, w, h, 3);
    ctx.fill();
    ctx.restore();
  });

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Cintillo superior
  const ribbonW = Math.min(safe.w - 40, Math.round(safe.w * 0.74));
  const ribbonH = Math.max(54, Math.round(safe.h * 0.09));
  const ribbonY = safe.y + Math.round(safe.h * 0.045);

  ctx.fillStyle = pillFill;
  roundRect(ctx, centerX - ribbonW / 2, ribbonY, ribbonW, ribbonH, ribbonH / 2);
  ctx.fill();

  const ribbonSize = fitFontSize(ctx, '¡TENEMOS GANADOR!', ribbonW - 40, Math.round(ribbonH * 0.58), 22, fontPreset.displayWeight, fontPreset.displayFamily);
  ctx.font = `${fontPreset.displayWeight} ${ribbonSize}px ${fontPreset.displayFamily}`;
  ctx.fillStyle = barTextColor;
  ctx.fillText('¡TENEMOS GANADOR!', centerX, ribbonY + ribbonH / 2 + 2);

  // Medalla bicolor (aro exterior accent + núcleo primary)
  const medalY = safe.y + Math.round(safe.h * 0.43);
  const outerR = Math.round(minSide * 0.228);
  const innerR = Math.round(outerR * 0.86);

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.16)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.beginPath();
  ctx.arc(centerX, medalY, outerR, 0, Math.PI * 2);
  ctx.fillStyle = accentColor;
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(centerX, medalY, innerR, 0, Math.PI * 2);
  ctx.fillStyle = pillFill;
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(centerX, medalY, Math.max(10, innerR - 14), 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 4;
  ctx.setLineDash([12, 10]);
  ctx.stroke();
  ctx.restore();

  const medalTagSize = Math.max(14, Math.round(innerR * 0.135));
  ctx.font = `${fontPreset.bodyWeight} ${medalTagSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = hexWithAlpha(barTextColor, 0.88);
  ctx.fillText('NÚMERO GANADOR', centerX, medalY - Math.round(innerR * 0.48));

  const numSize = fitFontSize(ctx, winnerLabel, innerR * 1.6, Math.round(innerR * 0.84), 42, fontPreset.displayWeight, fontPreset.displayFamily);
  ctx.font = `${fontPreset.displayWeight} ${numSize}px ${fontPreset.displayFamily}`;
  ctx.fillStyle = barTextColor;
  ctx.fillText(winnerLabel, centerX, medalY + Math.round(innerR * 0.12));

  // Nombre del ganador en gran formato
  const buyerText = winnerTicket
    ? winnerTicket.buyer_name
    : hasWinner
      ? 'Número sin comprador registrado'
      : 'Asigna el ganador en Boletas';

  const nameSize = fitFontSize(ctx, buyerText, safe.w - 48, Math.round(minSide * 0.076), 24, fontPreset.displayWeight, fontPreset.displayFamily);
  ctx.font = `${fontPreset.displayWeight} ${nameSize}px ${fontPreset.displayFamily}`;
  ctx.fillStyle = inkColor;
  ctx.fillText(buyerText, centerX, safe.y + Math.round(safe.h * 0.755));

  const divW = Math.round(safe.w * 0.3);
  ctx.fillStyle = accentColor;
  roundRect(ctx, centerX - divW / 2, safe.y + Math.round(safe.h * 0.818), divW, 8, 4);
  ctx.fill();

  const closingMsg = '¡Muchas felicidades y gracias a todos por participar!';
  const closingSize = fitFontSize(ctx, closingMsg, safe.w - 40, Math.round(minSide * 0.033), 16, fontPreset.bodyWeight, fontPreset.bodyFamily);
  ctx.font = `${fontPreset.bodyWeight} ${closingSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = hexWithAlpha(inkColor, 0.8);
  ctx.fillText(closingMsg, centerX, safe.y + Math.round(safe.h * 0.892));

  ctx.restore();
}

/* ============================================================================
 * CAPA 3 — 03_Marco_Fijo (Sticker Premio, Título 2 líneas, Insignia Precio -3°)
 * ========================================================================== */
function drawLayerFixedFrame(ctx, template, raffle, palette, fontPreset, assets) {
  const f = template.frame;
  const barTextColor = palette.text || getBestTextOnBg(palette.primary);

  // 1. Foto del premio con acabado Estudio / Sticker (contorno blanco 7px + sombra paralela)
  if (assets.prizeImg) {
    drawPrizeWithStudioFinish(ctx, assets.prizeImg, f.prizeBox, Boolean(palette.prize_sticker_outline));
  }

  // 2. Logotipo del organizador
  if (assets.logoImg) {
    drawImageContain(ctx, assets.logoImg, f.logoBox.x, f.logoBox.y, f.logoBox.w, f.logoBox.h);
  }

  // 3. Título principal (hasta 2 líneas balanceadas + contorno blanco + sombra suave)
  drawBalancedTitle(ctx, (raffle.title || 'Rifa Virtual').trim(), f.title, palette, fontPreset);

  // 4. Franja fecha (solo fecha) y lotería
  ctx.save();
  ctx.fillStyle = palette.primary;
  ctx.fillRect(f.dateBar.x, f.dateBar.y, f.dateBar.w, f.dateBar.h);

  const datePieces = [`Juega: ${formatDrawDate(raffle.draw_date)}`];
  if (raffle.lottery_info?.trim()) datePieces.push(raffle.lottery_info.trim());
  const dateText = datePieces.join('  •  ');

  const dateSize = fitFontSize(ctx, dateText, f.dateBar.maxWidth, f.dateBar.maxFontSize, f.dateBar.minFontSize, fontPreset.bodyWeight, fontPreset.bodyFamily);
  ctx.font = `${fontPreset.bodyWeight} ${dateSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = barTextColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(dateText, template.width / 2, f.dateBar.y + f.dateBar.h / 2 + 1);
  ctx.restore();

  // 5. Descripción del premio en 6 renglones equilibrados
  ctx.save();
  ctx.fillStyle = palette.primary;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  drawBalancedDescription(ctx, raffle.prize_name || '', f.description, fontPreset);
  ctx.restore();

  // 6. Insignia destacada para el Precio (color accent, -3°, sombra y contraste automático)
  drawPriceBadge(ctx, formatCurrency(raffle.ticket_price), f.priceBadge, palette, fontPreset);

  // 7. Franja contacto y pagos — Formato exacto: "Contacto/Pagos: 3102000000"
  ctx.save();
  ctx.fillStyle = palette.primary;
  ctx.fillRect(f.contactBar.x, f.contactBar.y, f.contactBar.w, f.contactBar.h);

  const digitsOnly = String(raffle.payment_info || '').replace(/\D/g, '').slice(0, 10);
  const contactValue = digitsOnly || String(raffle.payment_info || '3000000000').replace(/^contacto\/pagos:\s*/i, '').trim();
  const contactText = `${f.contactBar.prefix}${contactValue}`;

  const contactSize = fitFontSize(ctx, contactText, f.contactBar.maxWidth, f.contactBar.maxFontSize, f.contactBar.minFontSize, fontPreset.bodyWeight, fontPreset.bodyFamily);
  ctx.font = `${fontPreset.bodyWeight} ${contactSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = barTextColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(contactText, template.width / 2, f.contactBar.y + f.contactBar.h / 2 + 1);
  ctx.restore();
}

/**
 * Dibuja la foto del premio con sombra paralela realista y contorno blanco tipo sticker opcional
 * (8 desplazamientos radiales de 7 px en canvas temporal).
 */
function drawPrizeWithStudioFinish(ctx, img, box, withStickerOutline) {
  const pad = withStickerOutline ? 10 : 0;
  const maxW = Math.max(10, box.w - pad * 2);
  const maxH = Math.max(10, box.h - pad * 2);
  const ratio = Math.min(maxW / img.width, maxH / img.height);
  const drawW = Math.round(img.width * ratio);
  const drawH = Math.round(img.height * ratio);
  const drawX = Math.round(box.x + (box.w - drawW) / 2);
  const drawY = Math.round(box.y + (box.h - drawH) / 2);

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 12;

  if (!withStickerOutline) {
    ctx.drawImage(img, drawX, drawY, drawW, drawH);
    ctx.restore();
    return;
  }

  // Canvas temporal para silueta blanca pura
  const outlinePx = 7;
  const silCanvas = document.createElement('canvas');
  silCanvas.width = drawW;
  silCanvas.height = drawH;
  const sCtx = silCanvas.getContext('2d');
  sCtx.drawImage(img, 0, 0, drawW, drawH);
  sCtx.globalCompositeOperation = 'source-in';
  sCtx.fillStyle = '#FFFFFF';
  sCtx.fillRect(0, 0, drawW, drawH);

  // Canvas compuesto: 8 desplazamientos radiales blancos + imagen original encima
  const compCanvas = document.createElement('canvas');
  compCanvas.width = drawW + outlinePx * 2;
  compCanvas.height = drawH + outlinePx * 2;
  const cCtx = compCanvas.getContext('2d');

  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const ox = Math.round(outlinePx + Math.cos(angle) * outlinePx);
    const oy = Math.round(outlinePx + Math.sin(angle) * outlinePx);
    cCtx.drawImage(silCanvas, ox, oy);
  }
  cCtx.drawImage(img, outlinePx, outlinePx, drawW, drawH);

  ctx.drawImage(compCanvas, drawX - outlinePx, drawY - outlinePx);
  ctx.restore();
}

function drawBalancedTitle(ctx, titleText, cfg, palette, fontPreset) {
  const words = titleText.split(/\s+/).filter(Boolean);
  const singleSize = fitFontSize(ctx, titleText, cfg.maxWidth, cfg.maxFontSize, cfg.minFontSize, fontPreset.displayWeight, fontPreset.displayFamily);

  let lines = [titleText];
  let fontSize = singleSize;

  // Si en 1 línea queda muy pequeño (< 68 px) y tiene varias palabras, balancea en 2 líneas
  if (singleSize < 68 && words.length >= 2) {
    const split = splitIntoTwoBalancedLines(words);
    const maxTwoLineSize = 72;
    const sizeL1 = fitFontSize(ctx, split[0], cfg.maxWidth, maxTwoLineSize, 40, fontPreset.displayWeight, fontPreset.displayFamily);
    const sizeL2 = fitFontSize(ctx, split[1], cfg.maxWidth, maxTwoLineSize, 40, fontPreset.displayWeight, fontPreset.displayFamily);
    const twoLineSize = Math.min(sizeL1, sizeL2);

    if (twoLineSize > singleSize + 4) {
      lines = split;
      fontSize = twoLineSize;
    }
  }

  ctx.save();
  ctx.font = `${fontPreset.displayWeight} ${fontSize}px ${fontPreset.displayFamily}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const lineHeight = Math.round(fontSize * 1.04);
  const startY = lines.length === 2 ? Math.max(82, cfg.y - lineHeight + 18) : cfg.y;

  lines.forEach((line, idx) => {
    const y = startY + idx * lineHeight;

    // Sombra suave de despegue + contorno exterior blanco
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 5;
    ctx.lineWidth = cfg.strokeWidth * 2;
    ctx.strokeStyle = cfg.strokeColor;
    ctx.strokeText(line, cfg.x, y);
    ctx.restore();

    ctx.fillStyle = palette.primary;
    ctx.fillText(line, cfg.x, y);
  });

  ctx.restore();
}

function splitIntoTwoBalancedLines(words) {
  let bestSplit = [words.slice(0, 1).join(' '), words.slice(1).join(' ')];
  let bestDiff = Infinity;

  for (let i = 1; i < words.length; i++) {
    const l1 = words.slice(0, i).join(' ');
    const l2 = words.slice(i).join(' ');
    const diff = Math.abs(l1.length - l2.length);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestSplit = [l1, l2];
    }
  }
  return bestSplit;
}

function drawPriceBadge(ctx, priceText, cfg, palette, fontPreset) {
  const badgeBg = palette.accent || palette.primary;
  const badgeText = palette.accent_text || getBestTextOnBg(badgeBg);

  ctx.save();
  ctx.translate(cfg.cx, cfg.cy);
  ctx.rotate((cfg.angleDeg * Math.PI) / 180);

  // Sombra + pastilla principal en color acento
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.24)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = badgeBg;
  roundRect(ctx, -cfg.w / 2, -cfg.h / 2, cfg.w, cfg.h, cfg.radius);
  ctx.fill();
  ctx.restore();

  // Borde interior sutil para acabado editorial
  ctx.strokeStyle = hexWithAlpha(badgeText, 0.26);
  ctx.lineWidth = 3;
  roundRect(ctx, -cfg.w / 2 + 10, -cfg.h / 2 + 10, cfg.w - 20, cfg.h - 20, cfg.radius - 8);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = badgeText;

  const priceSize = fitFontSize(ctx, priceText, cfg.w - 48, 76, 36, fontPreset.displayWeight, fontPreset.displayFamily);
  ctx.font = `${fontPreset.displayWeight} ${priceSize}px ${fontPreset.displayFamily}`;
  ctx.fillText(priceText, 0, -24);

  const subSize = fitFontSize(ctx, cfg.subtitleText, cfg.w - 60, 42, 24, fontPreset.bodyWeight, fontPreset.bodyFamily);
  ctx.font = `${fontPreset.bodyWeight} ${subSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = hexWithAlpha(badgeText, 0.92);
  ctx.fillText(cfg.subtitleText, 0, 42);

  ctx.restore();
}

function drawIllustratorOverlay(ctx, template, palette) {
  const paths = template.overlayPaths || [];
  if (paths.length === 0) return;

  ctx.save();
  ctx.fillStyle = hexWithAlpha(palette.primary, 0.85);
  for (const d of paths) {
    let p = pathCache.get(d);
    if (!p) {
      p = new Path2D(d);
      pathCache.set(d, p);
    }
    ctx.fill(p);
  }
  ctx.restore();
}

/* ============================================================================
 * UTILIDADES INTERNAS
 * ========================================================================== */

function drawBalancedDescription(ctx, rawText, descCfg, fontPreset) {
  const clean = String(rawText || '').trim();
  if (!clean) return;

  const maxLines = descCfg.maxLines || 6;
  const maxWidth = descCfg.maxWidth || 522;
  let fontSize = descCfg.fontSize || 36;
  const minFontSize = descCfg.minFontSize || 26;
  const hasManualBreaks = clean.includes('\n');

  let lines = [];

  while (fontSize >= minFontSize) {
    ctx.font = `${fontPreset.bodyWeight} ${fontSize}px ${fontPreset.bodyFamily}`;

    if (hasManualBreaks) {
      lines = wrapParagraphs(ctx, clean, maxWidth);
    } else {
      const flatWidth = ctx.measureText(clean).width;
      const targetWidth = clean.length >= 85
        ? Math.min(maxWidth, Math.max(maxWidth * 0.72, (flatWidth / maxLines) * 1.14))
        : maxWidth;
      lines = wrapParagraphs(ctx, clean, targetWidth);
      if (lines.length > maxLines) {
        lines = wrapParagraphs(ctx, clean, maxWidth);
      }
    }

    if (lines.length <= maxLines) break;
    fontSize -= 2;
  }

  const finalLines = lines.slice(0, maxLines);
  const lineHeight = Math.round(fontSize * 1.14);

  finalLines.forEach((line, idx) => {
    ctx.fillText(line, descCfg.x, descCfg.y + idx * lineHeight);
  });
}

function wrapParagraphs(ctx, text, maxWidth) {
  const paragraphs = String(text || '').split(/\r?\n/);
  const result = [];

  for (const p of paragraphs) {
    const words = p.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width > maxWidth && current) {
        result.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) result.push(current);
  }
  return result;
}

function fitFontSize(ctx, text, maxWidth, maxFontSize, minFontSize, weight, fontFamily) {
  let size = maxFontSize;
  while (size > minFontSize) {
    ctx.font = `${weight} ${size}px ${fontFamily}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  return size;
}

function drawImageContain(ctx, img, x, y, maxW, maxH) {
  const ratio = Math.min(maxW / img.width, maxH / img.height);
  const drawW = img.width * ratio;
  const drawH = img.height * ratio;
  const drawX = x + (maxW - drawW) / 2;
  const drawY = y + (maxH - drawH) / 2;
  ctx.drawImage(img, drawX, drawY, drawW, drawH);
}

function drawImageCover(ctx, img, x, y, targetW, targetH) {
  const ratio = Math.max(targetW / img.width, targetH / img.height);
  const drawW = img.width * ratio;
  const drawH = img.height * ratio;
  const drawX = x + (targetW - drawW) / 2;
  const drawY = y + (targetH - drawH) / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, targetW, targetH);
  ctx.clip();
  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function hexWithAlpha(hex, alpha) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return `rgba(0, 60, 56, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getReadableColorOnWhite(hex) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return '#003C38';
  return getRelativeLuminance(hex) > 0.62 ? '#0F172A' : hex;
}
