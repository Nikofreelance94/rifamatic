import { formatCurrency, formatDrawDate } from './supabaseClient.js';
import { resolveRaffleDesign, loadFontPreset } from './templates.js';
import { lightenHex, darkenHex, getRelativeLuminance, getContrastRatio, getBestTextOnBg } from './colorExtractor.js';

const imageCache = new Map();
const pathCache = new Map();
let qrFactoryPromise = null;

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
    const isLocalOrCdn =
      url.startsWith('blob:') ||
      url.startsWith('./') ||
      url.startsWith('/') ||
      url.includes('cdn.jsdelivr.net');
    const sep = url.includes('?') ? '&' : '?';
    img.src = isLocalOrCdn ? url : `${url}${sep}cors=1`;
  });
}

function emojiToTwemojiUrl(emoji) {
  const cps = [];
  for (const ch of String(emoji || '').trim()) {
    cps.push(ch.codePointAt(0).toString(16));
  }
  if (cps.length === 0) return null;
  const hasZwj = cps.includes('200d');
  const filtered = hasZwj ? cps : cps.filter((c) => c !== 'fe0f');
  if (filtered.length === 0) return null;
  return `https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/${filtered.join('-')}.png`;
}

async function getQrGenerator() {
  if (!qrFactoryPromise) {
    qrFactoryPromise = import('https://esm.sh/qrcode-generator@1.4.4')
      .then((m) => m.default || m)
      .catch(() => null);
  }
  return qrFactoryPromise;
}

export function computeCanvaCanvasSize(img, palette) {
  const natW = img?.naturalWidth || img?.width || Number(palette?.canva_width) || 1080;
  const natH = img?.naturalHeight || img?.height || Number(palette?.canva_height) || 1920;
  if (natW <= 0 || natH <= 0) return { width: 1080, height: 1920 };

  const MAX_SIDE = 1920;
  const MIN_BASE = 1080;
  const longest = Math.max(natW, natH);
  const shortest = Math.min(natW, natH);

  let scale;
  if (natW === natH) {
    scale = 1080 / natW;
  } else if (longest >= MAX_SIDE) {
    scale = MAX_SIDE / longest;
  } else if (shortest < MIN_BASE) {
    scale = Math.min(MIN_BASE / shortest, MAX_SIDE / longest);
  } else {
    scale = 1;
  }

  const width = Math.max(320, Math.round((natW * scale) / 2) * 2);
  const height = Math.max(320, Math.round((natH * scale) / 2) * 2);
  return { width, height };
}

export function getMinGridSize(width, height) {
  return Math.max(120, Math.round(Math.min(width, height) * 0.18));
}

function clampRectToBounds(rect, width, height) {
  const minGrid = getMinGridSize(width, height);
  const defaultSize = Math.max(
    minGrid,
    Math.round(Math.min(width * 0.88, height * 0.82, 1000) / 2) * 2
  );
  const w = Math.max(minGrid, Math.min(width, Number(rect?.w) || defaultSize));
  const h = Math.max(minGrid, Math.min(height, Number(rect?.h) || defaultSize));
  const x = Math.max(0, Math.min(width - w, Number(rect?.x) ?? Math.round((width - w) / 2)));
  const y = Math.max(0, Math.min(height - h, Number(rect?.y) ?? Math.round((height - h) / 2)));
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}


export async function renderPost(mode, canvas, raffle, ticketsMap, options = {}) {
  const { template, palette, fontPreset } = resolveRaffleDesign(raffle);
  const ctx = canvas.getContext('2d');

  const twemojiUrl = (palette.mark_mode || 'emoji') === 'emoji'
    ? emojiToTwemojiUrl(raffle.cover_emoji || '🎟️')
    : null;
  const needsQr = mode === 'promo-qr';

  const bottomHex = palette.secondary || palette.bg || '#E2C530';
  const useLightWatermark =
    palette.design_mode === 'canva-custom' || getBestTextOnBg(bottomHex) === '#FFFFFF';
  const watermarkUrl = useLightWatermark
    ? './assets/logo-mono-light.svg'
    : './assets/logo-mono-dark.svg';

  // MODO CANVA (adopta la relación de aspecto real de la imagen subida)
  if (palette.design_mode === 'canva-custom') {
    const [, canvaBgImg, logoImg, twemojiImg, qrFactory, watermarkImg] = await Promise.all([
      loadFontPreset(fontPreset.id),
      loadImageCORS(palette.custom_bg_url),
      loadImageCORS(raffle.logo_url),
      loadImageCORS(twemojiUrl),
      needsQr ? getQrGenerator() : Promise.resolve(null),
      !palette.hide_watermark ? loadImageCORS(watermarkUrl) : Promise.resolve(null)
    ]);

    const { width: W, height: H } = computeCanvaCanvasSize(canvaBgImg, palette);
    canvas.width = W;
    canvas.height = H;
    canvas.style.aspectRatio = `${W} / ${H}`;

    const dynamicTemplate = { ...template, width: W, height: H };
    const assets = { canvaBgImg, logoImg, twemojiImg, qrFactory };

    renderCanvaCustomPost(ctx, mode, dynamicTemplate, raffle, palette, fontPreset, ticketsMap, assets, options);
    if (!palette.hide_watermark) {
      drawViralWatermarkLeft(ctx, dynamicTemplate, palette, fontPreset, true, watermarkImg);
    }
    return;
  }

  // MODO DISEÑO EDITORIAL AUTOMÁTICO (siempre 9:16 -> 1080x1920)
  canvas.width = template.width;
  canvas.height = template.height;
  canvas.style.aspectRatio = `${template.width} / ${template.height}`;

  const [, prizeImg, logoImg, twemojiImg, qrFactory, watermarkImg] = await Promise.all([
    loadFontPreset(fontPreset.id),
    loadImageCORS(raffle.prize_image_url),
    loadImageCORS(raffle.logo_url),
    loadImageCORS(twemojiUrl),
    needsQr ? getQrGenerator() : Promise.resolve(null),
    !palette.hide_watermark ? loadImageCORS(watermarkUrl) : Promise.resolve(null)
  ]);

  const assets = { prizeImg, logoImg, twemojiImg, qrFactory };

  drawEditorialBackground(ctx, template, palette);
  drawLayerCore(ctx, mode, template, raffle, palette, fontPreset, ticketsMap, assets, options);
  drawLayerFixedFrame(ctx, template, raffle, palette, fontPreset, assets);

  if (palette.bg_style === 'editorial-clean') {
    drawIllustratorOverlay(ctx, template, palette);
  }

  if (!palette.hide_watermark) {
    drawViralWatermarkLeft(ctx, template, palette, fontPreset, false, watermarkImg);
  }
}

/**
 * COMPROBANTE DIGITAL DE BOLETA (1080x1080 px)
 */
export async function renderReceiptCard(canvas, raffle, buyerName, paidNumbers = []) {
  const { palette, fontPreset } = resolveRaffleDesign(raffle);

  const receiptBottomHex = palette.secondary || palette.bg || '#E2C530';
  const receiptWatermarkUrl = getBestTextOnBg(receiptBottomHex) === '#FFFFFF'
    ? './assets/logo-mono-light.svg'
    : './assets/logo-mono-dark.svg';

  const [, logoImg, watermarkImg, paidStampImg] = await Promise.all([
  loadFontPreset(fontPreset.id),
  loadImageCORS(raffle.logo_url),
  !palette.hide_watermark ? loadImageCORS(receiptWatermarkUrl) : Promise.resolve(null),
  loadImageCORS('./assets/sello-pagado.svg')
]);


  const ctx = canvas.getContext('2d');
  const W = 1080;
  const H = 1080;
  canvas.width = W;
  canvas.height = H;

  const primary = palette.primary || '#003C38';
  const primaryText = getBestTextOnBg(primary);
  const inkColor = getReadableColorOnWhite(primary);

  const bgGrad = ctx.createRadialGradient(W / 2, 220, 40, W / 2, H / 2, 920);
  bgGrad.addColorStop(0, lightenHex(palette.bg, 16));
  bgGrad.addColorStop(1, palette.secondary || darkenHex(palette.bg, 22));
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  const cx = 64;
  const cy = 64;
  const cw = W - 128;
  const ch = H - 156;
  drawSolidCard(ctx, cx, cy, cw, ch, 32, '#FFFFFF');

  // Cabecera primaria
  ctx.save();
  roundRect(ctx, cx, cy, cw, 210, 32);
  ctx.clip();
  ctx.fillStyle = primary;
  ctx.fillRect(cx, cy, cw, 210);
  ctx.restore();
  ctx.fillStyle = primary;
  ctx.fillRect(cx, cy + 160, cw, 50);

  if (logoImg) {
    drawImageContain(ctx, logoImg, cx + 36, cy + 32, 146, 146);
  }

  ctx.save();
  ctx.fillStyle = primaryText;
  ctx.textAlign = logoImg ? 'left' : 'center';
  ctx.textBaseline = 'middle';
  const headX = logoImg ? cx + 206 : W / 2;
  const headMaxW = logoImg ? cw - 246 : cw - 80;

  ctx.font = `${fontPreset.bodyWeight} 24px ${fontPreset.bodyFamily}`;
  ctx.globalAlpha = 0.85;
  ctx.fillText('COMPROBANTE OFICIAL DE PARTICIPACIÓN', headX, cy + 72);
  ctx.globalAlpha = 1;

  const titleSize = fitFontSize(ctx, raffle.title || 'Rifa Virtual', headMaxW, 52, 28, fontPreset.displayWeight, fontPreset.displayFamily);
  ctx.font = `${fontPreset.displayWeight} ${titleSize}px ${fontPreset.displayFamily}`;
  ctx.fillText(raffle.title || 'Rifa Virtual', headX, cy + 138);
  ctx.restore();

  // Cuerpo del comprobante
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = hexWithAlpha(inkColor, 0.65);
  ctx.font = `${fontPreset.bodyWeight} 26px ${fontPreset.bodyFamily}`;
  ctx.fillText('A NOMBRE DE', W / 2, cy + 275);

  const buyerSize = fitFontSize(ctx, buyerName || 'Participante', cw - 96, 58, 30, fontPreset.displayWeight, fontPreset.displayFamily);
  ctx.font = `${fontPreset.displayWeight} ${buyerSize}px ${fontPreset.displayFamily}`;
  ctx.fillStyle = inkColor;
  ctx.fillText(buyerName || 'Participante', W / 2, cy + 335);

  const sorted = [...paidNumbers].sort((a, b) => a - b);
  ctx.fillStyle = hexWithAlpha(inkColor, 0.65);
  ctx.font = `${fontPreset.bodyWeight} 24px ${fontPreset.bodyFamily}`;
  ctx.fillText(
    sorted.length === 1 ? 'NÚMERO CONFIRMADO' : `NÚMEROS CONFIRMADOS (${sorted.length})`,
    W / 2,
    cy + 412
  );

  const visibleNums = sorted.slice(0, 15);
  const perRow = Math.min(5, Math.max(1, visibleNums.length));
  const pillW = 140;
  const pillH = 66;
  const gapX = 16;
  const gapY = 16;
  const startY = cy + 455;

  visibleNums.forEach((n, idx) => {
    const r = Math.floor(idx / perRow);
    const c = idx % perRow;
    const rowItems = Math.min(perRow, visibleNums.length - r * perRow);
    const rowW = rowItems * pillW + (rowItems - 1) * gapX;
    const x = (W - rowW) / 2 + c * (pillW + gapX);
    const y = startY + r * (pillH + gapY);

    ctx.fillStyle = primary;
    roundRect(ctx, x, y, pillW, pillH, 16);
    ctx.fill();

    ctx.fillStyle = primaryText;
    ctx.font = `${fontPreset.displayWeight} 38px ${fontPreset.displayFamily}`;
    ctx.fillText(`#${String(n).padStart(2, '0')}`, x + pillW / 2, y + pillH / 2 + 2);
  });

  if (sorted.length > visibleNums.length) {
    ctx.fillStyle = inkColor;
    ctx.font = `${fontPreset.bodyWeight} 24px ${fontPreset.bodyFamily}`;
    ctx.fillText(`+ ${sorted.length - visibleNums.length} números adicionales`, W / 2, startY + 255);
  }

  const totalPaid = sorted.length * Number(raffle.ticket_price || 0);
  const footY = cy + ch - 135;

  ctx.strokeStyle = hexWithAlpha(inkColor, 0.18);
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(cx + 42, footY - 40);
  ctx.lineTo(cx + cw - 42, footY - 40);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = inkColor;
  ctx.font = `${fontPreset.bodyWeight} 28px ${fontPreset.bodyFamily}`;
  ctx.fillText(`Total pagado: ${formatCurrency(totalPaid)}`, W / 2, footY + 12);

  const infoLine = `Sorteo: ${formatDrawDate(raffle.draw_date)}${raffle.lottery_info ? ` • ${raffle.lottery_info}` : ''}`;
  const infoSize = fitFontSize(ctx, infoLine, cw - 80, 24, 17, fontPreset.bodyWeight, fontPreset.bodyFamily);
  ctx.font = `${fontPreset.bodyWeight} ${infoSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = hexWithAlpha(inkColor, 0.72);
  ctx.fillText(infoLine, W / 2, footY + 58);

 // Sello personalizado PAGADO (SVG ya inclinado)
ctx.save();
ctx.translate(cx + cw - 500, cy + ch - 310);

if (paidStampImg) {
  const natW = paidStampImg.naturalWidth || paidStampImg.width || 334;
  const natH = paidStampImg.naturalHeight || paidStampImg.height || 179;
  const stampW = 630;
  const stampH = Math.round((natH / natW) * stampW);
  ctx.drawImage(paidStampImg, -stampW / 3, -stampH / 3, stampW, stampH);
} else {
  ctx.rotate((-14 * Math.PI) / 180);
  ctx.strokeStyle = '#059669';
  ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
  ctx.lineWidth = 7;
  roundRect(ctx, -125, -42, 250, 84, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#047857';
  ctx.font = `800 38px ${fontPreset.displayFamily}`;
  ctx.fillText('PAGADO ✓', 0, 3);
}
ctx.restore();


  // Marca de agua única al pie izquierdo con logotipo SVG
  if (!palette.hide_watermark) {
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = 0.78;
    ctx.fillStyle = getBestTextOnBg(receiptBottomHex);

    if (watermarkImg) {
      const prefix = 'Creado con';
      ctx.font = `600 18px ${fontPreset.bodyFamily}`;
      const prefixW = ctx.measureText(prefix).width;
      const natW = watermarkImg.naturalWidth || watermarkImg.width || 120;
      const natH = watermarkImg.naturalHeight || watermarkImg.height || 30;
      const logoH = 24;
      const logoW = Math.round((natW / natH) * logoH);

      ctx.fillText(prefix, 64, H - 44);
      ctx.drawImage(watermarkImg, 64 + prefixW + 10, H - 44 - logoH / 2, logoW, logoH);
    } else {
      ctx.font = `600 22px ${fontPreset.bodyFamily}`;
      ctx.fillText('Creado con Rifamatic', 64, H - 44);
    }
    ctx.restore();
  }
}

export async function renderCanvaCalibrationPreview(canvas, bgUrl, gridRect, transparentFree, fallbackDims = null) {
  if (!canvas) return;
  const img = await loadImageCORS(bgUrl);

  const dims = computeCanvaCanvasSize(img, fallbackDims);
  const baseW = dims.width;
  const baseH = dims.height;

  const maxPrevW = baseW >= baseH ? 280 : 220;
  const maxPrevH = 360;
  const prevScale = Math.min(maxPrevW / baseW, maxPrevH / baseH);
  const miniW = Math.max(120, Math.round(baseW * prevScale));
  const miniH = Math.max(90, Math.round(baseH * prevScale));

  if (canvas.width !== miniW || canvas.height !== miniH) {
    canvas.width = miniW;
    canvas.height = miniH;
  }
  canvas.style.aspectRatio = `${baseW} / ${baseH}`;

  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const scaleX = w / baseW;
  const scaleY = h / baseH;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, h);

  if (img) {
    ctx.drawImage(img, 0, 0, w, h);
  } else {
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Sube tu diseño base', w / 2, h / 2);
  }

  const r = clampRectToBounds(gridRect, baseW, baseH);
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

export function canvasToPngFile(canvas, filename) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('No se pudo generar el archivo PNG desde el lienzo.'));
        return;
      }
      resolve(new File([blob], filename, { type: 'image/png' }));
    }, 'image/png', 1.0);
  });
}

/* ============================================================================
 * MARCA DE CREACIÓN PEGADA A LA IZQUIERDA (DINÁMICA SEGÚN ALTO DEL LIENZO)
 * ========================================================================== */
function drawViralWatermarkLeft(ctx, template, palette, fontPreset, isCanvaMode, watermarkImg = null) {
  const canvasH = template?.height || ctx.canvas.height || 1920;
  const x = 40;
  const cy = canvasH - 34;

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  if (!watermarkImg) {
    const fallbackLabel = 'Creado con Rifamatic';
    ctx.font = `600 22px ${fontPreset?.bodyFamily || 'system-ui, sans-serif'}`;
    if (isCanvaMode) {
      const pillW = Math.round(ctx.measureText(fallbackLabel).width + 30);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
      roundRect(ctx, x - 12, cy - 17, pillW, 34, 17);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.fillText(fallbackLabel, x + 3, cy + 1);
    } else {
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = getBestTextOnBg(palette.secondary || palette.bg || '#E2C530');
      ctx.fillText(fallbackLabel, x, cy);
    }
    ctx.restore();
    return;
  }

  const prefix = 'Creado con';
  ctx.font = `600 18px ${fontPreset?.bodyFamily || 'system-ui, sans-serif'}`;
  const prefixW = ctx.measureText(prefix).width;
  const gap = 10;

  const natW = watermarkImg.naturalWidth || watermarkImg.width || 120;
  const natH = watermarkImg.naturalHeight || watermarkImg.height || 30;
  const logoH = 24;
  const logoW = Math.round((natW / natH) * logoH);

  if (isCanvaMode) {
    const padX = 16;
    const pillH = 38;
    const pillW = Math.round(padX * 2 + prefixW + gap + logoW);
    const pillX = x - 12;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
    roundRect(ctx, pillX, cy - pillH / 2, pillW, pillH, pillH / 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
    ctx.fillText(prefix, pillX + padX, cy + 1);
    ctx.drawImage(watermarkImg, pillX + padX + prefixW + gap, cy - logoH / 2, logoW, logoH);
  } else {
    ctx.globalAlpha = 0.78;
    ctx.fillStyle = getBestTextOnBg(palette.secondary || palette.bg || '#E2C530');
    ctx.fillText(prefix, x, cy + 1);
    ctx.drawImage(watermarkImg, x + prefixW + gap, cy - logoH / 2, logoW, logoH);
  }

  ctx.restore();
}

/* ============================================================================
 * MODO CANVA (4 VARIANTES: VENTA, COBRO, GANADOR, PROMO QR)
 * ========================================================================== */
function renderCanvaCustomPost(ctx, mode, template, raffle, palette, fontPreset, ticketsMap, assets, options) {
  const { width, height } = template;
  const rect = clampRectToBounds(palette.grid_rect, width, height);

  if (assets.canvaBgImg) {
    // Dibuja la plantilla a proporción exacta sin recortes ni deformaciones
    ctx.drawImage(assets.canvaBgImg, 0, 0, width, height);
  } else {
    ctx.fillStyle = palette.bg || '#1E293B';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 36px ${fontPreset.bodyFamily}`;
    ctx.fillText('Sube tu diseño base de Canva', width / 2, Math.round(height * 0.2));
  }

  if (mode === 'collection') {
    drawSolidCard(ctx, rect.x, rect.y, rect.w, rect.h, 24);
    const pad = Math.round(Math.min(rect.w, rect.h) * 0.055);
    renderCollectionCore(ctx, { x: rect.x + pad, y: rect.y + pad, w: rect.w - pad * 2, h: rect.h - pad * 2 }, palette, fontPreset);
  } else if (mode === 'winner') {
    drawSolidCard(ctx, rect.x, rect.y, rect.w, rect.h, 24);
    const pad = Math.round(Math.min(rect.w, rect.h) * 0.055);
    renderWinnerCore(ctx, { x: rect.x + pad, y: rect.y + pad, w: rect.w - pad * 2, h: rect.h - pad * 2 }, raffle, palette, fontPreset, ticketsMap);
  } else if (mode === 'promo-qr') {
    drawSolidCard(ctx, rect.x, rect.y, rect.w, rect.h, 24);
    const pad = Math.round(Math.min(rect.w, rect.h) * 0.055);
    renderPromoQrCore(ctx, { x: rect.x + pad, y: rect.y + pad, w: rect.w - pad * 2, h: rect.h - pad * 2 }, raffle, palette, fontPreset, assets.qrFactory, options.qrUrl);
  } else {
    const transparentFree = Boolean(palette.canva_transparent_free_cells);
    if (transparentFree) {
      renderSalesGrid00to99(ctx, rect, raffle, palette, fontPreset, ticketsMap, assets, { transparentFree: true });
    } else {
      drawSolidCard(ctx, rect.x, rect.y, rect.w, rect.h, 24);
      const pad = Math.round(Math.min(rect.w, rect.h) * 0.04);
      renderSalesGrid00to99(ctx, { x: rect.x + pad, y: rect.y + pad, w: rect.w - pad * 2, h: rect.h - pad * 2 }, raffle, palette, fontPreset, ticketsMap, assets, { transparentFree: false });
    }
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
  if (style === 'spotlight-bokeh') drawAtmosphereSpotlightBokeh(ctx, palette);
  else if (style === 'sunburst-festivo') drawAtmosphereSunburst(ctx, palette);
  else if (style === 'editorial-clean') drawAtmosphereEditorialClean(ctx, template, palette);
  else if (style === 'confetti-dots') drawAtmosphereConfettiDots(ctx, palette);
}

function drawAtmosphereSpotlightBokeh(ctx, palette) {
  ctx.save();
  const glow = ctx.createRadialGradient(560, 355, 20, 560, 355, 420);
  glow.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1080, 760);

  const bokehs = [
    [95, 78, 86, '#FFFFFF', 0.14], [185, 138, 42, palette.accent, 0.18],
    [972, 118, 94, '#FFFFFF', 0.14], [905, 245, 52, palette.accent, 0.16],
    [1018, 368, 70, '#FFFFFF', 0.12], [76, 446, 56, palette.accent, 0.14],
    [94, 1595, 78, '#FFFFFF', 0.10], [1010, 1575, 84, '#FFFFFF', 0.12],
    [964, 1758, 54, palette.accent, 0.14], [172, 1765, 46, '#FFFFFF', 0.09]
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

  const sparkles = [
    [142, 68, 22, '#FFFFFF', 0.72], [892, 92, 26, '#FFFFFF', 0.75],
    [986, 232, 18, palette.accent, 0.7], [946, 394, 24, '#FFFFFF', 0.65],
    [82, 396, 16, '#FFFFFF', 0.55], [606, 1576, 18, '#FFFFFF', 0.55],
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
  ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
  for (let i = 0; i < rays; i++) {
    const a1 = (i * 2 * Math.PI) / rays;
    const a2 = a1 + Math.PI / (rays * 1.9);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 1750, a1, a2);
    ctx.closePath();
    ctx.fill();
  }
  const pieces = [
    [82, 74, 24, 10, 0.4, palette.accent], [174, 106, 18, 8, -0.5, palette.primary],
    [930, 86, 26, 10, -0.35, palette.accent], [1015, 196, 20, 9, 0.6, '#FFFFFF'],
    [962, 336, 22, 9, -0.25, palette.primary], [76, 424, 18, 8, 0.55, '#FFFFFF'],
    [1018, 438, 22, 9, 0.3, palette.accent], [622, 1564, 18, 8, -0.45, palette.accent],
    [1028, 1568, 20, 9, 0.5, '#FFFFFF'], [994, 1764, 22, 9, -0.3, palette.primary]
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
  ctx.fillStyle = hexWithAlpha(palette.primary, 0.08);
  for (let y = 26; y < 470; y += spacing) {
    const rowShift = ((y / spacing) % 2) * (spacing / 2);
    for (let x = 22; x < 1060; x += spacing) {
      if (Math.hypot(x - 540, y - 340) < 260) continue;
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
 * CAPA 2 — 02_Nucleo_1000x1000 (Venta / Cobro / Ganador / Promo QR)
 * ========================================================================== */
function drawLayerCore(ctx, mode, template, raffle, palette, fontPreset, ticketsMap, assets, options) {
  const { card, safe } = template.core;
  drawSolidCard(ctx, card.x, card.y, card.w, card.h, card.radius, card.fill);

  if (mode === 'collection') {
    renderCollectionCore(ctx, safe, palette, fontPreset);
  } else if (mode === 'winner') {
    renderWinnerCore(ctx, safe, raffle, palette, fontPreset, ticketsMap);
  } else if (mode === 'promo-qr') {
    renderPromoQrCore(ctx, safe, raffle, palette, fontPreset, assets.qrFactory, options.qrUrl);
  } else {
    renderSalesGrid00to99(ctx, safe, raffle, palette, fontPreset, ticketsMap, assets, { transparentFree: false });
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

/**
 * GRILLA 10x10 con Twemoji consistente, Sello de Logotipo PNG o Relleno Translúcido
 */
function renderSalesGrid00to99(ctx, bounds, raffle, palette, fontPreset, ticketsMap, assets, { transparentFree = false } = {}) {
  const cols = 10;
  const rows = 10;
  const markMode = palette.mark_mode || 'emoji';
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
      } else if (markMode === 'logo-stamp' && assets?.logoImg) {
        const pad = Math.round(minCell * 0.12);
        drawImageContain(ctx, assets.logoImg, x + pad, y + pad, cellW - pad * 2, cellH - pad * 2);
      } else if (assets?.twemojiImg) {
        const pad = Math.round(minCell * 0.14);
        drawImageContain(ctx, assets.twemojiImg, x + pad, y + pad, cellW - pad * 2, cellH - pad * 2);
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
 * 4.ª VARIANTE: POST PROMOCIONAL CON CÓDIGO QR
 */
function renderPromoQrCore(ctx, safe, raffle, palette, fontPreset, qrFactory, qrUrl) {
  const inkColor = getReadableColorOnWhite(palette.primary);
  const pillFill = palette.primary || '#003C38';
  const pillText = getBestTextOnBg(pillFill);
  const accentColor = palette.accent || '#10B981';
  const centerX = safe.x + safe.w / 2;
  const minSide = Math.min(safe.w, safe.h);
    if (safe.w > safe.h * 1.35) {
    ctx.save();
    const qrBoxSize = Math.round(safe.h * 0.72);
    const qrX = safe.x + Math.round(safe.w * 0.06);
    const qrY = safe.y + Math.round((safe.h - qrBoxSize) / 2);

    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = Math.max(4, Math.round(minSide * 0.01));
    roundRect(ctx, qrX - 12, qrY - 12, qrBoxSize + 24, qrBoxSize + 24, 18);
    ctx.fill();
    ctx.stroke();

    const targetUrl = qrUrl || `${window.location.origin}/reservar.html?id=${raffle.id}`;
    if (qrFactory) {
      try {
        const qr = qrFactory(0, 'M');
        qr.addData(targetUrl);
        qr.make();
        const count = qr.getModuleCount();
        const moduleSize = qrBoxSize / count;
        ctx.fillStyle = inkColor;
        for (let r = 0; r < count; r++) {
          for (let c = 0; c < count; c++) {
            if (qr.isDark(r, c)) {
              ctx.fillRect(qrX + c * moduleSize, qrY + r * moduleSize, Math.ceil(moduleSize), Math.ceil(moduleSize));
            }
          }
        }
      } catch {
        drawQrFallbackText(ctx, qrX + qrBoxSize / 2, qrY + qrBoxSize / 2, inkColor, fontPreset);
      }
    }

    const rightX = qrX + qrBoxSize + Math.round(safe.w * 0.06);
    const rightW = Math.max(120, safe.x + safe.w - rightX - 16);
    const rightCx = rightX + rightW / 2;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const pillH = Math.max(40, Math.round(safe.h * 0.16));
    const pillY = safe.y + Math.round(safe.h * 0.16);
    ctx.fillStyle = pillFill;
    roundRect(ctx, rightX, pillY, rightW, pillH, pillH / 2);
    ctx.fill();

    const headSize = fitFontSize(ctx, 'ESCANEA Y APARTA TU NÚMERO', rightW - 28, Math.round(pillH * 0.44), 14, fontPreset.displayWeight, fontPreset.displayFamily);
    ctx.font = `${fontPreset.displayWeight} ${headSize}px ${fontPreset.displayFamily}`;
    ctx.fillStyle = pillText;
    ctx.fillText('ESCANEA Y APARTA TU NÚMERO', rightCx, pillY + pillH / 2 + 1);

    const ctaSize = fitFontSize(ctx, 'Disponibilidad en tiempo real (00 al 99)', rightW - 12, Math.round(safe.h * 0.085), 14, fontPreset.bodyWeight, fontPreset.bodyFamily);
    ctx.font = `${fontPreset.bodyWeight} ${ctaSize}px ${fontPreset.bodyFamily}`;
    ctx.fillStyle = inkColor;
    ctx.fillText('Disponibilidad en tiempo real (00 al 99)', rightCx, safe.y + Math.round(safe.h * 0.56));

    const subSize = fitFontSize(ctx, 'Apunta la cámara y reserva por WhatsApp', rightW - 12, Math.round(safe.h * 0.068), 12, fontPreset.bodyWeight, fontPreset.bodyFamily);
    ctx.font = `${fontPreset.bodyWeight} ${subSize}px ${fontPreset.bodyFamily}`;
    ctx.fillStyle = hexWithAlpha(inkColor, 0.72);
    ctx.fillText('Apunta la cámara y reserva por WhatsApp', rightCx, safe.y + Math.round(safe.h * 0.72));

    ctx.restore();
    return;
  }


  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const pillW = Math.min(safe.w - 48, Math.round(safe.w * 0.8));
  const pillH = Math.max(52, Math.round(safe.h * 0.088));
  const pillY = safe.y + Math.round(safe.h * 0.04);

  ctx.fillStyle = pillFill;
  roundRect(ctx, centerX - pillW / 2, pillY, pillW, pillH, pillH / 2);
  ctx.fill();

  const headerText = 'ESCANEA Y APARTA TU NÚMERO';
  const headSize = fitFontSize(ctx, headerText, pillW - 44, Math.round(pillH * 0.44), 18, fontPreset.displayWeight, fontPreset.displayFamily);
  ctx.font = `${fontPreset.displayWeight} ${headSize}px ${fontPreset.displayFamily}`;
  ctx.fillStyle = pillText;
  ctx.fillText(headerText, centerX, pillY + pillH / 2 + 2);

  const qrBoxSize = Math.round(minSide * 0.56);
  const qrX = Math.round(centerX - qrBoxSize / 2);
  const qrY = Math.round(safe.y + safe.h * 0.19);

  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 6;
  roundRect(ctx, qrX - 18, qrY - 18, qrBoxSize + 36, qrBoxSize + 36, 26);
  ctx.fill();
  ctx.stroke();

  const targetUrl = qrUrl || `${window.location.origin}/reservar.html?id=${raffle.id}`;

  if (qrFactory) {
    try {
      const qr = qrFactory(0, 'M');
      qr.addData(targetUrl);
      qr.make();
      const count = qr.getModuleCount();
      const moduleSize = qrBoxSize / count;

      ctx.fillStyle = inkColor;
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.isDark(r, c)) {
            ctx.fillRect(
              qrX + c * moduleSize,
              qrY + r * moduleSize,
              Math.ceil(moduleSize),
              Math.ceil(moduleSize)
            );
          }
        }
      }
    } catch {
      drawQrFallbackText(ctx, centerX, qrY + qrBoxSize / 2, inkColor, fontPreset);
    }
  } else {
    drawQrFallbackText(ctx, centerX, qrY + qrBoxSize / 2, inkColor, fontPreset);
  }

  const ctaY = qrY + qrBoxSize + Math.round(safe.h * 0.095);
  const ctaText = 'Consulta disponibilidad en tiempo real (00 al 99)';
  const ctaSize = fitFontSize(ctx, ctaText, safe.w - 40, Math.round(minSide * 0.038), 18, fontPreset.bodyWeight, fontPreset.bodyFamily);
  ctx.font = `${fontPreset.bodyWeight} ${ctaSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = inkColor;
  ctx.fillText(ctaText, centerX, ctaY);

  const subText = 'Apunta la cámara de tu celular y reserva por WhatsApp';
  const subSize = fitFontSize(ctx, subText, safe.w - 40, Math.round(minSide * 0.03), 16, fontPreset.bodyWeight, fontPreset.bodyFamily);
  ctx.font = `${fontPreset.bodyWeight} ${subSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = hexWithAlpha(inkColor, 0.72);
  ctx.fillText(subText, centerX, ctaY + Math.round(safe.h * 0.055));

  ctx.restore();
}

function drawQrFallbackText(ctx, cx, cy, color, fontPreset) {
  ctx.fillStyle = color;
  ctx.font = `${fontPreset.bodyWeight} 24px ${fontPreset.bodyFamily}`;
  ctx.fillText('Cargando código QR...', cx, cy);
}

function renderCollectionCore(ctx, safe, palette, fontPreset) {
  const inkColor = getReadableColorOnWhite(palette.primary);
  const pillFill = palette.primary || '#003C38';
  const pillText = getBestTextOnBg(pillFill);
  const accentColor = palette.accent || pillFill;
  const iconFill = getContrastRatio(accentColor, '#FFFFFF') >= 2.1 ? accentColor : pillFill;

  const centerX = safe.x + safe.w / 2;
  const minSide = Math.min(safe.w, safe.h);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.strokeStyle = hexWithAlpha(inkColor, 0.16);
  ctx.lineWidth = Math.max(3, Math.round(minSide * 0.005));
  ctx.setLineDash([14, 10]);
  roundRect(ctx, safe.x + 14, safe.y + 14, safe.w - 28, safe.h - 28, 22);
  ctx.stroke();
  ctx.setLineDash([]);

  const triSize = Math.round(minSide * 0.17);
  const triCy = safe.y + Math.round(safe.h * 0.17);
  drawVectorWarningIcon(ctx, centerX, triCy, triSize, iconFill, getBestTextOnBg(iconFill));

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

  const divW = Math.round(safe.w * 0.34);
  const divY = headBaseY + headlineSize * 1.28;
  ctx.fillStyle = iconFill;
  roundRect(ctx, centerX - divW / 2, divY, divW, Math.max(6, Math.round(minSide * 0.01)), 5);
  ctx.fill();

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

    if (safe.w > safe.h * 1.35) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const outerR = Math.round(safe.h * 0.38);
    const innerR = Math.round(outerR * 0.86);
    const medalCx = safe.x + Math.round(safe.w * 0.24);
    const medalCy = safe.y + Math.round(safe.h * 0.5);

    ctx.beginPath();
    ctx.arc(medalCx, medalCy, outerR, 0, Math.PI * 2);
    ctx.fillStyle = accentColor;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(medalCx, medalCy, innerR, 0, Math.PI * 2);
    ctx.fillStyle = pillFill;
    ctx.fill();

    const numSize = fitFontSize(ctx, winnerLabel, innerR * 1.55, Math.round(innerR * 0.82), 28, fontPreset.displayWeight, fontPreset.displayFamily);
    ctx.font = `${fontPreset.displayWeight} ${numSize}px ${fontPreset.displayFamily}`;
    ctx.fillStyle = barTextColor;
    ctx.fillText(winnerLabel, medalCx, medalCy + 2);

    const rightX = medalCx + outerR + Math.round(safe.w * 0.05);
    const rightW = Math.max(120, safe.x + safe.w - rightX - 16);
    const rightCx = rightX + rightW / 2;

    const ribbonH = Math.max(40, Math.round(safe.h * 0.16));
    const ribbonY = safe.y + Math.round(safe.h * 0.16);
    ctx.fillStyle = pillFill;
    roundRect(ctx, rightX, ribbonY, rightW, ribbonH, ribbonH / 2);
    ctx.fill();

    const ribbonSize = fitFontSize(ctx, '¡TENEMOS GANADOR!', rightW - 24, Math.round(ribbonH * 0.52), 16, fontPreset.displayWeight, fontPreset.displayFamily);
    ctx.font = `${fontPreset.displayWeight} ${ribbonSize}px ${fontPreset.displayFamily}`;
    ctx.fillStyle = barTextColor;
    ctx.fillText('¡TENEMOS GANADOR!', rightCx, ribbonY + ribbonH / 2 + 1);

    const buyerText = winnerTicket
      ? winnerTicket.buyer_name
      : hasWinner ? 'Número sin comprador registrado' : 'Asigna el ganador en Boletas';
    const nameSize = fitFontSize(ctx, buyerText, rightW - 12, Math.round(safe.h * 0.14), 18, fontPreset.displayWeight, fontPreset.displayFamily);
    ctx.font = `${fontPreset.displayWeight} ${nameSize}px ${fontPreset.displayFamily}`;
    ctx.fillStyle = inkColor;
    ctx.fillText(buyerText, rightCx, safe.y + Math.round(safe.h * 0.56));

    const closingSize = fitFontSize(ctx, '¡Felicidades y gracias por participar!', rightW - 12, Math.round(safe.h * 0.07), 13, fontPreset.bodyWeight, fontPreset.bodyFamily);
    ctx.font = `${fontPreset.bodyWeight} ${closingSize}px ${fontPreset.bodyFamily}`;
    ctx.fillStyle = hexWithAlpha(inkColor, 0.8);
    ctx.fillText('¡Felicidades y gracias por participar!', rightCx, safe.y + Math.round(safe.h * 0.78));

    ctx.restore();
    return;
  }


  ctx.save();
  const confetti = [
    [0.10, 0.18, 16, 7, 0.4, accentColor], [0.88, 0.16, 18, 7, -0.5, palette.bg],
    [0.14, 0.36, 12, 12, 0.2, palette.bg], [0.86, 0.39, 14, 6, 0.7, pillFill],
    [0.09, 0.58, 18, 7, -0.35, accentColor], [0.91, 0.55, 14, 14, 0.4, accentColor],
    [0.18, 0.70, 14, 6, 0.6, pillFill], [0.82, 0.72, 16, 7, -0.4, palette.bg]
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
 * CAPA 3 — 03_Marco_Fijo
 * ========================================================================== */
function drawLayerFixedFrame(ctx, template, raffle, palette, fontPreset, assets) {
  const f = template.frame;
  const barTextColor = palette.text || getBestTextOnBg(palette.primary);

  if (assets.prizeImg) {
    drawPrizeWithStudioFinish(ctx, assets.prizeImg, f.prizeBox, Boolean(palette.prize_sticker_outline));
  }
  if (assets.logoImg) {
    drawImageContain(ctx, assets.logoImg, f.logoBox.x, f.logoBox.y, f.logoBox.w, f.logoBox.h);
  }

  drawBalancedTitle(ctx, (raffle.title || 'Rifa Virtual').trim(), f.title, palette, fontPreset);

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

  ctx.save();
  ctx.fillStyle = palette.primary;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  drawBalancedDescription(ctx, raffle.prize_name || '', f.description, fontPreset);
  ctx.restore();

  drawPriceBadge(ctx, formatCurrency(raffle.ticket_price), f.priceBadge, palette, fontPreset);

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

  const outlinePx = 7;
  const silCanvas = document.createElement('canvas');
  silCanvas.width = drawW;
  silCanvas.height = drawH;
  const sCtx = silCanvas.getContext('2d');
  sCtx.drawImage(img, 0, 0, drawW, drawH);
  sCtx.globalCompositeOperation = 'source-in';
  sCtx.fillStyle = '#FFFFFF';
  sCtx.fillRect(0, 0, drawW, drawH);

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

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.24)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = badgeBg;
  roundRect(ctx, -cfg.w / 2, -cfg.h / 2, cfg.w, cfg.h, cfg.radius);
  ctx.fill();
  ctx.restore();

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

function drawBalancedDescription(ctx, rawText, descCfg, fontPreset) {
  const clean = String(rawText || '').trim();
  if (!clean) return;
  const maxLines = descCfg.maxLines || 6;
  const maxWidth = descCfg.maxWidth || 522;
  // Escala hacia arriba si el usuario escribió una descripción corta
  let fontSize = clean.length <= 35 ? 48 : clean.length <= 65 ? 42 : (descCfg.fontSize || 36);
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
      if (lines.length > maxLines) lines = wrapParagraphs(ctx, clean, maxWidth);
    }
    if (lines.length <= maxLines) break;
    fontSize -= 2;
  }

  const finalLines = lines.slice(0, maxLines);
  const lineHeight = Math.round(fontSize * 1.16);
  finalLines.forEach((line, idx) => ctx.fillText(line, descCfg.x, descCfg.y + idx * lineHeight));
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
  ctx.drawImage(img, x + (maxW - drawW) / 2, y + (maxH - drawH) / 2, drawW, drawH);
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
  return `rgba(${parseInt(clean.slice(0, 2), 16)}, ${parseInt(clean.slice(2, 4), 16)}, ${parseInt(clean.slice(4, 6), 16)}, ${alpha})`;
}

function getReadableColorOnWhite(hex) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return '#003C38';
  return getRelativeLuminance(hex) > 0.62 ? '#0F172A' : hex;
}
