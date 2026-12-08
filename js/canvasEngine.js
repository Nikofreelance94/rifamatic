import { formatCurrency, formatDrawDate } from './supabaseClient.js';
import { resolveRaffleDesign, loadFontPreset, normalizeGridRect } from './templates.js';
import { lightenHex, darkenHex, getRelativeLuminance, getContrastRatio } from './colorExtractor.js';

const imageCache = new Map();
const pathCache = new Map();
const SAFE_PATH_REGEX = /^[Mm][MmLlHhVvCcSsQqTtAaZz0-9.,\s+-]{6,800}$/;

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

/**
 * Punto de entrada principal (firma retrocompatible).
 */
export async function renderPost(mode, canvas, raffle, ticketsMap) {
  const { template, palette, fontPreset } = resolveRaffleDesign(raffle);
  const ctx = canvas.getContext('2d');
  canvas.width = template.width;
  canvas.height = template.height;

  // MODO 2: TRAE TU DISEÑO DE CANVA
  if (palette.design_mode === 'canva-custom') {
    const [, canvaBgImg] = await Promise.all([
      loadFontPreset(fontPreset.id),
      loadImageCORS(palette.custom_bg_url)
    ]);
    renderCanvaCustomPost(ctx, mode, template, raffle, palette, fontPreset, ticketsMap, canvaBgImg);
    return;
  }

  // MODO 1: DISEÑO AUTOMÁTICO CON MARCO FIJO + IA
  const shouldLoadAiBg = palette.bg_style === 'ai-image' && Boolean(palette.ai_bg_url);
  const [, prizeImg, logoImg, aiBgImg] = await Promise.all([
    loadFontPreset(fontPreset.id),
    loadImageCORS(raffle.prize_image_url),
    loadImageCORS(raffle.logo_url),
    shouldLoadAiBg ? loadImageCORS(palette.ai_bg_url) : Promise.resolve(null)
  ]);

  const assets = { prizeImg, logoImg, aiBgImg };
  const usingAiBg = palette.bg_style === 'ai-image' && Boolean(aiBgImg);

  // CAPA 1: 01_Fondo
  drawBackground(ctx, template, palette, assets);

  // CAPA 2: 02_Nucleo_1000x1000 (Venta / Cobro / Ganador)
  drawLayerCore(ctx, mode, template, raffle, palette, fontPreset, ticketsMap);

  // CAPA 3: 03_Marco_Fijo (ENCIMA del núcleo)
  drawLayerFixedFrame(ctx, template, raffle, palette, fontPreset, assets, usingAiBg);

  // CAPA 4: 04_Overlay (Path2D)
  drawLayerOverlay(ctx, template, palette);
}

/**
 * Mini vista previa rápida en el calibrador de Canva (270x480 px) con guía 10x10 en vivo.
 */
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
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Sube tu imagen Canva 9:16', w / 2, h / 2);
  }

  const r = normalizeGridRect(gridRect);
  const rx = r.x * scaleX;
  const ry = r.y * scaleY;
  const rw = r.w * scaleX;
  const rh = r.h * scaleY;

  ctx.save();
  ctx.fillStyle = transparentFree ? 'rgba(16, 185, 129, 0.14)' : 'rgba(255, 255, 255, 0.72)';
  ctx.fillRect(rx, ry, rw, rh);

  // Rejilla guía 10x10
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
 * MODO "TRAE TU DISEÑO DE CANVA" (3 POSTS EDITABLES SOBRE BASE 9:16)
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
    ctx.font = `700 38px ${fontPreset.bodyFamily}`;
    ctx.fillText('Sube tu diseño base de Canva (1080×1920)', width / 2, 260);
  }

  if (mode === 'collection') {
    drawSolidCard(ctx, rect.x, rect.y, rect.w, rect.h, 24);
    const pad = Math.round(Math.min(rect.w, rect.h) * 0.055);
    const inner = { x: rect.x + pad, y: rect.y + pad, w: rect.w - pad * 2, h: rect.h - pad * 2 };
    renderCollectionCore(ctx, inner, palette, fontPreset);
    return;
  }

  if (mode === 'winner') {
    drawSolidCard(ctx, rect.x, rect.y, rect.w, rect.h, 24);
    const pad = Math.round(Math.min(rect.w, rect.h) * 0.055);
    const inner = { x: rect.x + pad, y: rect.y + pad, w: rect.w - pad * 2, h: rect.h - pad * 2 };
    renderWinnerCore(ctx, inner, raffle, palette, fontPreset, ticketsMap);
    return;
  }

  // Modo Venta sobre Canva
  const transparentFree = Boolean(palette.canva_transparent_free_cells);
  if (transparentFree) {
    renderSalesGrid00to99(ctx, rect, raffle, palette, fontPreset, ticketsMap, { transparentFree: true });
  } else {
    drawSolidCard(ctx, rect.x, rect.y, rect.w, rect.h, 24);
    const pad = Math.round(Math.min(rect.w, rect.h) * 0.04);
    const inner = { x: rect.x + pad, y: rect.y + pad, w: rect.w - pad * 2, h: rect.h - pad * 2 };
    renderSalesGrid00to99(ctx, inner, raffle, palette, fontPreset, ticketsMap, { transparentFree: false });
  }
}

/* ============================================================================
 * CAPA 1 — 01_Fondo (IA 9:16 con velo protector / Degradado radial / Sólido)
 * ========================================================================== */
function drawBackground(ctx, template, palette, assets) {
  const { width, height } = template;
  const style = palette.bg_style || 'radial-soft';

  if (style === 'ai-image' && assets?.aiBgImg) {
    drawImageCover(ctx, assets.aiBgImg, 0, 0, width, height);

    const primaryIsDark = getRelativeLuminance(palette.primary) < 0.45;
    const veilHex = primaryIsDark ? lightenHex(palette.bg, 22) : darkenHex(palette.bg, 45);
    const veilGrad = ctx.createLinearGradient(0, 1515, 0, 1805);
    veilGrad.addColorStop(0, hexWithAlpha(veilHex, 0.78));
    veilGrad.addColorStop(0.5, hexWithAlpha(veilHex, 0.72));
    veilGrad.addColorStop(1, hexWithAlpha(veilHex, 0.80));
    ctx.fillStyle = veilGrad;
    ctx.fillRect(0, 1520, width, 280);
    return;
  }

  if (style === 'solid') {
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, width, height);
    return;
  }

  const grad = ctx.createRadialGradient(540, 460, 60, 540, 460, 1520);
  if (style === 'radial-bicolor') {
    grad.addColorStop(0, palette.bg);
    grad.addColorStop(1, palette.secondary || darkenHex(palette.bg, 25));
  } else {
    grad.addColorStop(0, lightenHex(palette.bg, 18));
    grad.addColorStop(0.48, palette.bg);
    grad.addColorStop(1, darkenHex(palette.bg, 22));
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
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
  ctx.shadowColor = 'rgba(0, 0, 0, 0.16)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = fill;
  roundRect(ctx, x, y, w, h, radius);
  ctx.fill();
  ctx.restore();
}

/**
 * GRILLA FIJA 10x10 (00 al 99) — Compatible con modo IA y modo Canva (libre transparente o sólido)
 */
function renderSalesGrid00to99(ctx, bounds, raffle, palette, fontPreset, ticketsMap, { transparentFree = false } = {}) {
  const cols = 10;
  const rows = 10;
  const markMode = palette.mark_mode === 'tint-fill' ? 'tint-fill' : 'emoji';
  const inkColor = getReadableColorOnWhite(palette.primary);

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

    // Si es Canva con números ya dibujados, dejar las celdas libres 100% transparentes
    if (transparentFree && !ticket) continue;

    if (!transparentFree) {
      ctx.fillStyle = ticket && markMode === 'tint-fill'
        ? hexWithAlpha(palette.primary, 0.24)
        : '#FFFFFF';
      ctx.fillRect(x, y, cellW, cellH);

      ctx.strokeStyle = hexWithAlpha(inkColor, 0.2);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, cellW, cellH);
    } else if (ticket && markMode === 'tint-fill') {
      ctx.fillStyle = hexWithAlpha(palette.primary, 0.42);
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
        ctx.strokeStyle = hexWithAlpha(palette.primary, transparentFree ? 0.72 : 0.45);
        ctx.lineWidth = Math.max(2.5, Math.round(minCell * 0.04));
        ctx.beginPath();
        ctx.moveTo(x + cellW * 0.2, y + cellH * 0.8);
        ctx.lineTo(x + cellW * 0.8, y + cellH * 0.2);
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
    ctx.strokeStyle = hexWithAlpha(inkColor, 0.45);
    ctx.lineWidth = 2.5;
    ctx.strokeRect(bounds.x, bounds.y, bounds.w, bounds.h);
  }

  ctx.restore();
}

/**
 * NUEVO POST DE COBRO (Fase 12) — Mensaje de alto impacto sin nombres ni listas de pendientes
 */
function renderCollectionCore(ctx, safe, palette, fontPreset) {
  const inkColor = getReadableColorOnWhite(palette.primary);
  const pillFill = palette.primary || '#003C38';
  const pillText = getBestTextColorOnBg(pillFill);
  const accentBarColor = getContrastRatio(palette.accent || palette.bg, '#FFFFFF') >= 2.2
    ? (palette.accent || palette.bg)
    : pillFill;

  const centerX = safe.x + safe.w / 2;
  const centerY = safe.y + safe.h / 2;
  const minSide = Math.min(safe.w, safe.h);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Marco interior decorativo sutil
  ctx.strokeStyle = hexWithAlpha(inkColor, 0.16);
  ctx.lineWidth = Math.max(3, Math.round(minSide * 0.006));
  ctx.setLineDash([14, 10]);
  roundRect(ctx, safe.x + 14, safe.y + 14, safe.w - 28, safe.h - 28, 22);
  ctx.stroke();
  ctx.setLineDash([]);

  // Insignia superior de alerta
  const pillW = Math.min(safe.w - 64, Math.round(safe.w * 0.72));
  const pillH = Math.max(54, Math.round(safe.h * 0.095));
  const pillY = safe.y + Math.round(safe.h * 0.12);

  ctx.fillStyle = pillFill;
  roundRect(ctx, centerX - pillW / 2, pillY, pillW, pillH, pillH / 2);
  ctx.fill();

  const badgeText = '⚠️ AVISO IMPORTANTE';
  const badgeSize = fitFontSize(
    ctx,
    badgeText,
    pillW - 44,
    Math.round(pillH * 0.46),
    18,
    fontPreset.bodyWeight,
    fontPreset.bodyFamily
  );
  ctx.font = `${fontPreset.bodyWeight} ${badgeSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = pillText;
  ctx.fillText(badgeText, centerX, pillY + pillH / 2 + 1);

  // Titular central gigante en 2 bloques balanceados
  const line1 = 'BOLETA SIN PAGAR';
  const line2 = 'NO PARTICIPA';
  const maxHeadlineW = safe.w - 72;
  const maxHeadlineSize = Math.round(minSide * 0.135);
  const headlineSize = Math.min(
    fitFontSize(ctx, line1, maxHeadlineW, maxHeadlineSize, 36, fontPreset.displayWeight, fontPreset.displayFamily),
    fitFontSize(ctx, line2, maxHeadlineW, Math.round(maxHeadlineSize * 1.12), 40, fontPreset.displayWeight, fontPreset.displayFamily)
  );

  ctx.font = `${fontPreset.displayWeight} ${headlineSize}px ${fontPreset.displayFamily}`;
  ctx.fillStyle = inkColor;
  ctx.fillText(line1, centerX, centerY - headlineSize * 0.62);
  ctx.fillText(line2, centerX, centerY + headlineSize * 0.56);

  // Línea divisoria decorativa
  const divW = Math.round(safe.w * 0.34);
  const divY = centerY + headlineSize * 1.38;
  ctx.fillStyle = accentBarColor;
  roundRect(ctx, centerX - divW / 2, divY, divW, Math.max(6, Math.round(minSide * 0.011)), 5);
  ctx.fill();

  // Subtítulo neutro de cierre
  const subMsg = 'Recuerda confirmar tu pago antes del sorteo';
  const subSize = fitFontSize(
    ctx,
    subMsg,
    safe.w - 84,
    Math.round(minSide * 0.044),
    20,
    fontPreset.bodyWeight,
    fontPreset.bodyFamily
  );
  ctx.font = `${fontPreset.bodyWeight} ${subSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = hexWithAlpha(inkColor, 0.82);
  ctx.fillText(subMsg, centerX, Math.min(safe.y + safe.h - 60, divY + Math.round(safe.h * 0.1)));

  ctx.restore();
}

/**
 * NÚCLEO MODO GANADOR — Escalable tanto para 910x910 como para recuadros Canva
 */
function renderWinnerCore(ctx, safe, raffle, palette, fontPreset, ticketsMap) {
  const inkColor = getReadableColorOnWhite(palette.primary);
  const pillFill = palette.primary || '#003C38';
  const barTextColor = getBestTextColorOnBg(pillFill);
  const centerX = safe.x + safe.w / 2;
  const minSide = Math.min(safe.w, safe.h);

  const hasWinner = raffle.winner_number !== null && raffle.winner_number !== undefined;
  const winnerIdx = hasWinner ? Number(raffle.winner_number) : null;
  const winnerTicket = hasWinner ? ticketsMap.get(winnerIdx) : null;
  const winnerLabel = hasWinner ? `#${String(winnerIdx).padStart(2, '0')}` : '#--';

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const ribbonW = Math.min(safe.w - 40, Math.round(safe.w * 0.74));
  const ribbonH = Math.max(54, Math.round(safe.h * 0.09));
  const ribbonY = safe.y + Math.round(safe.h * 0.045);

  ctx.fillStyle = pillFill;
  roundRect(ctx, centerX - ribbonW / 2, ribbonY, ribbonW, ribbonH, ribbonH / 2);
  ctx.fill();

  const ribbonSize = fitFontSize(
    ctx,
    '¡TENEMOS GANADOR!',
    ribbonW - 40,
    Math.round(ribbonH * 0.58),
    22,
    fontPreset.displayWeight,
    fontPreset.displayFamily
  );
  ctx.font = `${fontPreset.displayWeight} ${ribbonSize}px ${fontPreset.displayFamily}`;
  ctx.fillStyle = barTextColor;
  ctx.fillText('¡TENEMOS GANADOR!', centerX, ribbonY + ribbonH / 2 + 2);

  // Medalla proporcional al tamaño del recuadro
  const medalY = safe.y + Math.round(safe.h * 0.43);
  const outerR = Math.round(minSide * 0.225);
  const innerR = Math.round(outerR * 0.87);

  ctx.beginPath();
  ctx.arc(centerX, medalY, outerR, 0, Math.PI * 2);
  ctx.fillStyle = palette.bg || '#E2C530';
  ctx.fill();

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

  const numSize = fitFontSize(
    ctx,
    winnerLabel,
    innerR * 1.6,
    Math.round(innerR * 0.84),
    42,
    fontPreset.displayWeight,
    fontPreset.displayFamily
  );
  ctx.font = `${fontPreset.displayWeight} ${numSize}px ${fontPreset.displayFamily}`;
  ctx.fillStyle = barTextColor;
  ctx.fillText(winnerLabel, centerX, medalY + Math.round(innerR * 0.12));

  const buyerText = winnerTicket
    ? winnerTicket.buyer_name
    : hasWinner
      ? 'Número sin comprador registrado'
      : 'Asigna el ganador en Boletas';

  const nameSize = fitFontSize(
    ctx,
    buyerText,
    safe.w - 48,
    Math.round(minSide * 0.072),
    24,
    fontPreset.displayWeight,
    fontPreset.displayFamily
  );
  ctx.font = `${fontPreset.displayWeight} ${nameSize}px ${fontPreset.displayFamily}`;
  ctx.fillStyle = inkColor;
  ctx.fillText(buyerText, centerX, safe.y + Math.round(safe.h * 0.755));

  const divW = Math.round(safe.w * 0.3);
  ctx.fillStyle = palette.bg || '#E2C530';
  roundRect(ctx, centerX - divW / 2, safe.y + Math.round(safe.h * 0.815), divW, 8, 4);
  ctx.fill();

  const closingMsg = '¡Muchas felicidades y gracias a todos por participar!';
  const closingSize = fitFontSize(
    ctx,
    closingMsg,
    safe.w - 40,
    Math.round(minSide * 0.033),
    16,
    fontPreset.bodyWeight,
    fontPreset.bodyFamily
  );
  ctx.font = `${fontPreset.bodyWeight} ${closingSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = hexWithAlpha(inkColor, 0.8);
  ctx.fillText(closingMsg, centerX, safe.y + Math.round(safe.h * 0.89));

  ctx.restore();
}

/* ============================================================================
 * CAPA 3 — 03_Marco_Fijo (Se dibuja ENCIMA del núcleo)
 * ========================================================================== */
function drawLayerFixedFrame(ctx, template, raffle, palette, fontPreset, assets, usingAiBg) {
  const f = template.frame;
  const barTextColor = getBestTextColorOnBg(palette.primary);
  const primaryIsDark = getRelativeLuminance(palette.primary) < 0.45;
  const haloColor = primaryIsDark ? 'rgba(255, 255, 255, 0.82)' : 'rgba(15, 23, 42, 0.78)';

  if (assets.prizeImg) {
    drawImageContain(ctx, assets.prizeImg, f.prizeBox.x, f.prizeBox.y, f.prizeBox.w, f.prizeBox.h);
  }

  if (assets.logoImg) {
    drawImageContain(ctx, assets.logoImg, f.logoBox.x, f.logoBox.y, f.logoBox.w, f.logoBox.h);
  }

  // Título
  const titleText = (raffle.title || 'Rifa Virtual').trim();
  const titleSize = fitFontSize(
    ctx,
    titleText,
    f.title.maxWidth,
    f.title.maxFontSize,
    f.title.minFontSize,
    fontPreset.displayWeight,
    fontPreset.displayFamily
  );

  ctx.save();
  ctx.font = `${fontPreset.displayWeight} ${titleSize}px ${fontPreset.displayFamily}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.lineWidth = f.title.strokeWidth * 2;
  ctx.strokeStyle = f.title.strokeColor;
  ctx.strokeText(titleText, f.title.x, f.title.y);
  ctx.fillStyle = palette.primary;
  ctx.fillText(titleText, f.title.x, f.title.y);
  ctx.restore();

  // Franja fecha y lotería
  ctx.save();
  ctx.fillStyle = palette.primary;
  ctx.fillRect(f.dateBar.x, f.dateBar.y, f.dateBar.w, f.dateBar.h);

  const datePieces = [`Juega: ${formatDrawDate(raffle.draw_date)}`];
  if (raffle.lottery_info?.trim()) datePieces.push(raffle.lottery_info.trim());
  const dateText = datePieces.join('  •  ');

  const dateSize = fitFontSize(
    ctx,
    dateText,
    f.dateBar.maxWidth,
    f.dateBar.maxFontSize,
    f.dateBar.minFontSize,
    fontPreset.bodyWeight,
    fontPreset.bodyFamily
  );
  ctx.font = `${fontPreset.bodyWeight} ${dateSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = barTextColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(dateText, template.width / 2, f.dateBar.y + f.dateBar.h / 2 + 1);
  ctx.restore();

  // Descripción del premio (equilibrada en hasta 6 renglones sin cortar palabras)
  ctx.save();
  ctx.fillStyle = palette.primary;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  drawBalancedDescription(
    ctx,
    raffle.prize_name || '',
    f.description,
    fontPreset,
    usingAiBg ? { strokeColor: haloColor, strokeWidth: 5 } : null
  );
  ctx.restore();

  // Valor de la boleta
  ctx.save();
  ctx.fillStyle = palette.primary;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const priceText = formatCurrency(raffle.ticket_price);
  const priceSize = fitFontSize(
    ctx,
    priceText,
    f.price.maxWidth,
    f.price.maxFontSize,
    f.price.minFontSize,
    fontPreset.displayWeight,
    fontPreset.displayFamily
  );
  ctx.font = `${fontPreset.displayWeight} ${priceSize}px ${fontPreset.displayFamily}`;
  if (usingAiBg) {
    ctx.strokeStyle = haloColor;
    ctx.lineWidth = 8;
    ctx.strokeText(priceText, f.price.x, f.price.valueY);
  }
  ctx.fillText(priceText, f.price.x, f.price.valueY);

  const subSize = fitFontSize(
    ctx,
    f.price.subtitleText,
    f.price.maxWidth,
    f.price.subtitleSize,
    34,
    fontPreset.displayWeight,
    fontPreset.displayFamily
  );
  ctx.font = `${fontPreset.displayWeight} ${subSize}px ${fontPreset.displayFamily}`;
  if (usingAiBg) {
    ctx.strokeStyle = haloColor;
    ctx.lineWidth = 7;
    ctx.strokeText(f.price.subtitleText, f.price.x, f.price.subtitleY);
  }
  ctx.fillText(f.price.subtitleText, f.price.x, f.price.subtitleY);
  ctx.restore();

  // Franja contacto y pagos — Formato exacto: "Contacto/Pagos: 3102000000"
  ctx.save();
  ctx.fillStyle = palette.primary;
  ctx.fillRect(f.contactBar.x, f.contactBar.y, f.contactBar.w, f.contactBar.h);

  const digitsOnly = String(raffle.payment_info || '').replace(/\D/g, '').slice(0, 10);
  const contactValue = digitsOnly || String(raffle.payment_info || '3000000000').replace(/^contacto\/pagos:\s*/i, '').trim();
  const contactText = `${f.contactBar.prefix}${contactValue}`;

  const contactSize = fitFontSize(
    ctx,
    contactText,
    f.contactBar.maxWidth,
    f.contactBar.maxFontSize,
    f.contactBar.minFontSize,
    fontPreset.bodyWeight,
    fontPreset.bodyFamily
  );
  ctx.font = `${fontPreset.bodyWeight} ${contactSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = barTextColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(contactText, template.width / 2, f.contactBar.y + f.contactBar.h / 2 + 1);
  ctx.restore();
}

/* ============================================================================
 * CAPA 4 — 04_Overlay (default | ai | none con validación segura Path2D)
 * ========================================================================== */
function drawLayerOverlay(ctx, template, palette) {
  const mode = palette.overlay_mode || 'ai';
  if (mode === 'none') return;

  const fallbackPaths = template.overlayPaths || [];
  let targetPaths = fallbackPaths;

  if (mode === 'ai') {
    const aiPaths = Array.isArray(palette.ai_overlay_paths) ? palette.ai_overlay_paths : [];
    targetPaths = aiPaths.length > 0 ? aiPaths : fallbackPaths;
  }

  if (targetPaths.length === 0) return;

  ctx.save();
  ctx.fillStyle = palette.primary;
  let drawnCount = 0;

  for (const rawD of targetPaths) {
    if (typeof rawD !== 'string') continue;
    const d = rawD.trim();
    if (!SAFE_PATH_REGEX.test(d)) continue;

    try {
      let pathObj = pathCache.get(d);
      if (!pathObj) {
        pathObj = new Path2D(d);
        pathCache.set(d, pathObj);
      }
      ctx.fill(pathObj);
      drawnCount++;
    } catch {
      // Ignora trazos inválidos
    }
  }

  if (mode === 'ai' && drawnCount === 0 && targetPaths !== fallbackPaths) {
    for (const d of fallbackPaths) {
      try {
        let p = pathCache.get(d);
        if (!p) {
          p = new Path2D(d);
          pathCache.set(d, p);
        }
        ctx.fill(p);
      } catch {
        // Silencioso
      }
    }
  }

  ctx.restore();
}

/* ============================================================================
 * UTILIDADES INTERNAS (Balanceo 6 renglones, geometría y contraste)
 * ========================================================================== */

/**
 * Distribuye descripciones de 100–120 caracteres de forma equilibrada en hasta 6 renglones
 * sin cortar palabras ni desbordarse del ancho máximo (530 px).
 */
function drawBalancedDescription(ctx, rawText, descCfg, fontPreset, strokeOpts = null) {
  const clean = String(rawText || '').trim();
  if (!clean) return;

  const maxLines = descCfg.maxLines || 6;
  const maxWidth = descCfg.maxWidth || 530;
  let fontSize = descCfg.fontSize || 38;
  const minFontSize = descCfg.minFontSize || 28;
  const hasManualBreaks = clean.includes('\n');

  let lines = [];

  while (fontSize >= minFontSize) {
    ctx.font = `${fontPreset.bodyWeight} ${fontSize}px ${fontPreset.bodyFamily}`;

    if (hasManualBreaks) {
      lines = wrapParagraphs(ctx, clean, maxWidth);
    } else {
      // Calcula ancho objetivo equilibrado para repartir 100-120 caracteres en ~6 renglones armónicos
      const flatWidth = ctx.measureText(clean).width;
      const targetWidth = clean.length >= 85
        ? Math.min(maxWidth, Math.max(maxWidth * 0.72, (flatWidth / maxLines) * 1.15))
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
  const lineHeight = Math.round(fontSize * 1.12);

  finalLines.forEach((line, idx) => {
    const drawY = descCfg.y + idx * lineHeight;
    if (strokeOpts) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineWidth = strokeOpts.strokeWidth;
      ctx.strokeStyle = strokeOpts.strokeColor;
      ctx.strokeText(line, descCfg.x, drawY);
      ctx.restore();
    }
    ctx.fillText(line, descCfg.x, drawY);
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

function getBestTextColorOnBg(bgHex) {
  return getContrastRatio(bgHex || '#003C38', '#FFFFFF') >= getContrastRatio(bgHex || '#003C38', '#0F172A')
    ? '#FFFFFF'
    : '#0F172A';
}
