import { formatCurrency, formatDrawDate } from './supabaseClient.js';
import { resolveRaffleDesign, loadFontPreset } from './templates.js';
import { lightenHex, darkenHex, getRelativeLuminance } from './colorExtractor.js';

const imageCache = new Map();
const pathCache = new Map();
const SAFE_PATH_REGEX = /^[Mm][MmLlHhVvCcSsQqTtAaZz0-9.,\s+-]{6,800}$/;

/**
 * Carga una imagen respetando CORS para permitir la exportación PNG sin bloquear el Canvas.
 */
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
 * Punto de entrada principal (firma compatible con js/raffles.js).
 */
export async function renderPost(mode, canvas, raffle, ticketsMap) {
  const { template, palette, fontPreset } = resolveRaffleDesign(raffle);
  const shouldLoadAiBg = palette.bg_style === 'ai-image' && Boolean(palette.ai_bg_url);

  const [, prizeImg, logoImg, aiBgImg] = await Promise.all([
    loadFontPreset(fontPreset.id),
    loadImageCORS(raffle.prize_image_url),
    loadImageCORS(raffle.logo_url),
    shouldLoadAiBg ? loadImageCORS(palette.ai_bg_url) : Promise.resolve(null)
  ]);

  const ctx = canvas.getContext('2d');
  canvas.width = template.width;
  canvas.height = template.height;

  const assets = { prizeImg, logoImg, aiBgImg };
  const usingAiBg = palette.bg_style === 'ai-image' && Boolean(aiBgImg);

  // CAPA 1: 01_Fondo (IA 9:16, Radial suave, Radial bicolor o Sólido)
  drawBackground(ctx, template, palette, assets);

  // CAPA 2: 02_Nucleo_1000x1000 (se dibuja ANTES del marco fijo)
  drawLayerCore(ctx, mode, template, raffle, palette, fontPreset, ticketsMap);

  // CAPA 3: 03_Marco_Fijo (se dibuja ENCIMA del núcleo)
  drawLayerFixedFrame(ctx, template, raffle, palette, fontPreset, assets, usingAiBg);

  // CAPA 4: 04_Overlay (vectores Path2D: default | ai | none)
  drawLayerOverlay(ctx, template, palette);
}

export function downloadCanvasPNG(canvas, filename) {
  const link = document.createElement('a');
  link.download = filename;
  link.href = canvas.toDataURL('image/png', 1.0);
  link.click();
}

/* ============================================================================
 * CAPA 1 — 01_Fondo (IA 9:16 con velo protector / Degradado radial / Sólido)
 * ========================================================================== */
function drawBackground(ctx, template, palette, assets) {
  const { width, height } = template;
  const style = palette.bg_style || 'radial-soft';

  // Nivel 3: Fondo temático generado con IA (con fallback automático a radial-soft)
  if (style === 'ai-image' && assets?.aiBgImg) {
    drawImageCover(ctx, assets.aiBgImg, 0, 0, width, height);

    // Velo sutil de legibilidad en el pie (y: 1520..1800) para descripción y precio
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

  const cx = 540;
  const cy = 460;
  const innerRadius = 60;
  const outerRadius = 1520;
  const grad = ctx.createRadialGradient(cx, cy, innerRadius, cx, cy, outerRadius);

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

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.16)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = card.fill;
  roundRect(ctx, card.x, card.y, card.w, card.h, card.radius);
  ctx.fill();
  ctx.restore();

  if (mode === 'collection') {
    renderCollectionCore(ctx, safe, raffle, palette, fontPreset, ticketsMap);
  } else if (mode === 'winner') {
    renderWinnerCore(ctx, safe, raffle, palette, fontPreset, ticketsMap);
  } else {
    renderSalesCore(ctx, safe, raffle, palette, fontPreset, ticketsMap);
  }
}

function renderSalesCore(ctx, safe, raffle, palette, fontPreset, ticketsMap) {
  const total = Number(raffle.total_numbers) || 100;
  const startAtOne = Boolean(palette.start_at_one);
  const markMode = palette.mark_mode === 'tint-fill' ? 'tint-fill' : 'emoji';
  const inkColor = getReadableColorOnWhite(palette.primary);

  let cols = 10;
  let rows = 10;
  if (total === 25) {
    cols = 5;
    rows = 5;
  } else if (total === 50) {
    cols = 10;
    rows = 5;
  } else if (total !== 100) {
    cols = Math.ceil(Math.sqrt(total));
    rows = Math.ceil(total / cols);
  }

  const cellSize = Math.min(safe.w / cols, safe.h / rows);
  const gridW = cellSize * cols;
  const gridH = cellSize * rows;
  const originX = safe.x + (safe.w - gridW) / 2;
  const originY = safe.y + (safe.h - gridH) / 2;

  ctx.save();

  for (let i = 0; i < total; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const x = originX + c * cellSize;
    const y = originY + r * cellSize;
    const ticket = ticketsMap.get(i);
    const label = formatTicketLabel(i, total, startAtOne);

    ctx.fillStyle = ticket && markMode === 'tint-fill'
      ? hexWithAlpha(palette.primary, 0.24)
      : '#FFFFFF';
    ctx.fillRect(x, y, cellSize, cellSize);

    ctx.strokeStyle = hexWithAlpha(inkColor, 0.2);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, cellSize, cellSize);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cx = x + cellSize / 2;
    const cy = y + cellSize / 2;

    if (ticket) {
      if (markMode === 'tint-fill') {
        const numSize = Math.round(cellSize * 0.36);
        ctx.font = `${fontPreset.bodyWeight} ${numSize}px ${fontPreset.bodyFamily}`;
        ctx.fillStyle = hexWithAlpha(inkColor, 0.34);
        ctx.fillText(label, cx, cy + 1);

        ctx.strokeStyle = hexWithAlpha(palette.primary, 0.45);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x + cellSize * 0.2, y + cellSize * 0.8);
        ctx.lineTo(x + cellSize * 0.8, y + cellSize * 0.2);
        ctx.stroke();
      } else {
        const emojiSize = Math.round(cellSize * 0.56);
        ctx.font = `${emojiSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
        ctx.fillStyle = inkColor;
        ctx.fillText(raffle.cover_emoji || '🎟️', cx, cy + 2);
      }
    } else {
      const numSize = Math.round(cellSize * 0.38);
      ctx.font = `${fontPreset.bodyWeight} ${numSize}px ${fontPreset.bodyFamily}`;
      ctx.fillStyle = inkColor;
      ctx.fillText(label, cx, cy + 2);
    }
  }

  ctx.strokeStyle = hexWithAlpha(inkColor, 0.45);
  ctx.lineWidth = 2.5;
  ctx.strokeRect(originX, originY, gridW, gridH);
  ctx.restore();
}

function renderCollectionCore(ctx, safe, raffle, palette, fontPreset, ticketsMap) {
  const total = Number(raffle.total_numbers) || 100;
  const startAtOne = Boolean(palette.start_at_one);
  const inkColor = getReadableColorOnWhite(palette.primary);
  const barTextColor = palette.text || '#FFFFFF';
  const centerX = safe.x + safe.w / 2;

  const unpaid = Array.from(ticketsMap.values())
    .filter((t) => !t.is_paid)
    .sort((a, b) => a.ticket_number - b.ticket_number);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const titleSize = fitFontSize(
    ctx,
    'RECORDATORIO DE PAGO',
    safe.w - 20,
    62,
    32,
    fontPreset.displayWeight,
    fontPreset.displayFamily
  );
  ctx.font = `${fontPreset.displayWeight} ${titleSize}px ${fontPreset.displayFamily}`;
  ctx.fillStyle = inkColor;
  ctx.fillText('RECORDATORIO DE PAGO', centerX, safe.y + 46);

  const pillW = 680;
  const pillH = 54;
  ctx.fillStyle = palette.primary;
  roundRect(ctx, centerX - pillW / 2, safe.y + 94, pillW, pillH, 27);
  ctx.fill();

  const subtitle = unpaid.length > 0
    ? `⚠️ ¡BOLETA SIN PAGAR NO JUEGA! • ${unpaid.length} pendiente${unpaid.length === 1 ? '' : 's'}`
    : '🎉 ¡TODAS LAS BOLETAS VENDIDAS ESTÁN AL DÍA!';
  const subSize = fitFontSize(ctx, subtitle, pillW - 36, 25, 17, fontPreset.bodyWeight, fontPreset.bodyFamily);
  ctx.font = `${fontPreset.bodyWeight} ${subSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = barTextColor;
  ctx.fillText(subtitle, centerX, safe.y + 94 + pillH / 2 + 1);

  if (unpaid.length === 0) {
    ctx.font = `${fontPreset.bodyWeight} 34px ${fontPreset.bodyFamily}`;
    ctx.fillStyle = hexWithAlpha(inkColor, 0.75);
    ctx.fillText('No hay pagos pendientes por confirmar.', centerX, safe.y + safe.h / 2 + 20);
    ctx.restore();
    return;
  }

  const cols = 2;
  const maxRows = 12;
  const maxVisible = cols * maxRows;
  const colGap = 24;
  const rowGap = 10;
  const colW = (safe.w - colGap) / cols;
  const rowH = 48;
  const listStartY = safe.y + 178;

  unpaid.slice(0, maxVisible).forEach((ticket, idx) => {
    const col = idx < maxRows ? 0 : 1;
    const row = idx % maxRows;
    const x = safe.x + col * (colW + colGap);
    const y = listStartY + row * (rowH + rowGap);

    ctx.fillStyle = hexWithAlpha(palette.primary, 0.08);
    roundRect(ctx, x, y, colW, rowH, 12);
    ctx.fill();

    const badgeW = 86;
    ctx.fillStyle = palette.primary;
    roundRect(ctx, x + 6, y + 6, badgeW, rowH - 12, 8);
    ctx.fill();

    const numLabel = `#${formatTicketLabel(ticket.ticket_number, total, startAtOne)}`;
    ctx.font = `${fontPreset.bodyWeight} 24px ${fontPreset.bodyFamily}`;
    ctx.fillStyle = barTextColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(numLabel, x + 6 + badgeW / 2, y + rowH / 2 + 1);

    ctx.textAlign = 'left';
    ctx.font = `${fontPreset.bodyWeight} 24px ${fontPreset.bodyFamily}`;
    ctx.fillStyle = inkColor;
    const truncated = truncateText(ctx, ticket.buyer_name || 'Sin nombre', colW - badgeW - 30);
    ctx.fillText(truncated, x + badgeW + 18, y + rowH / 2 + 1);
  });

  if (unpaid.length > maxVisible) {
    const remaining = unpaid.length - maxVisible;
    ctx.textAlign = 'center';
    ctx.font = `${fontPreset.bodyWeight} 26px ${fontPreset.bodyFamily}`;
    ctx.fillStyle = inkColor;
    ctx.fillText(
      `+ ${remaining} boleta${remaining === 1 ? '' : 's'} adicional${remaining === 1 ? '' : 'es'} pendiente${remaining === 1 ? '' : 's'} por confirmar`,
      centerX,
      safe.y + safe.h - 14
    );
  }

  ctx.restore();
}

function renderWinnerCore(ctx, safe, raffle, palette, fontPreset, ticketsMap) {
  const total = Number(raffle.total_numbers) || 100;
  const startAtOne = Boolean(palette.start_at_one);
  const inkColor = getReadableColorOnWhite(palette.primary);
  const barTextColor = palette.text || '#FFFFFF';
  const centerX = safe.x + safe.w / 2;

  const hasWinner = raffle.winner_number !== null && raffle.winner_number !== undefined;
  const winnerIdx = hasWinner ? Number(raffle.winner_number) : null;
  const winnerTicket = hasWinner ? ticketsMap.get(winnerIdx) : null;
  const winnerLabel = hasWinner ? `#${formatTicketLabel(winnerIdx, total, startAtOne)}` : '#--';

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const ribbonW = 660;
  const ribbonH = 82;
  const ribbonY = safe.y + 42;
  ctx.fillStyle = palette.primary;
  roundRect(ctx, centerX - ribbonW / 2, ribbonY, ribbonW, ribbonH, 41);
  ctx.fill();

  const ribbonSize = fitFontSize(ctx, '¡TENEMOS GANADOR!', ribbonW - 48, 48, 28, fontPreset.displayWeight, fontPreset.displayFamily);
  ctx.font = `${fontPreset.displayWeight} ${ribbonSize}px ${fontPreset.displayFamily}`;
  ctx.fillStyle = barTextColor;
  ctx.fillText('¡TENEMOS GANADOR!', centerX, ribbonY + ribbonH / 2 + 2);

  const medalY = safe.y + 390;
  const outerR = 205;
  const innerR = 178;

  ctx.beginPath();
  ctx.arc(centerX, medalY, outerR, 0, Math.PI * 2);
  ctx.fillStyle = palette.bg;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(centerX, medalY, innerR, 0, Math.PI * 2);
  ctx.fillStyle = palette.primary;
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(centerX, medalY, innerR - 14, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 4;
  ctx.setLineDash([12, 10]);
  ctx.stroke();
  ctx.restore();

  ctx.font = `${fontPreset.bodyWeight} 24px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.fillText('NÚMERO GANADOR', centerX, medalY - 90);

  const numSize = fitFontSize(ctx, winnerLabel, innerR * 1.6, 150, 74, fontPreset.displayWeight, fontPreset.displayFamily);
  ctx.font = `${fontPreset.displayWeight} ${numSize}px ${fontPreset.displayFamily}`;
  ctx.fillStyle = barTextColor;
  ctx.fillText(winnerLabel, centerX, medalY + 22);

  const buyerText = winnerTicket
    ? winnerTicket.buyer_name
    : hasWinner
      ? 'Número sin comprador registrado'
      : 'Asigna el ganador en Boletas';

  const nameSize = fitFontSize(ctx, buyerText, safe.w - 48, 66, 30, fontPreset.displayWeight, fontPreset.displayFamily);
  ctx.font = `${fontPreset.displayWeight} ${nameSize}px ${fontPreset.displayFamily}`;
  ctx.fillStyle = inkColor;
  ctx.fillText(buyerText, centerX, safe.y + 685);

  ctx.fillStyle = palette.bg;
  roundRect(ctx, centerX - 140, safe.y + 742, 280, 8, 4);
  ctx.fill();

  const closingMsg = '¡Muchas felicidades y gracias a todos por participar!';
  const closingSize = fitFontSize(ctx, closingMsg, safe.w - 40, 30, 20, fontPreset.bodyWeight, fontPreset.bodyFamily);
  ctx.font = `${fontPreset.bodyWeight} ${closingSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = hexWithAlpha(inkColor, 0.8);
  ctx.fillText(closingMsg, centerX, safe.y + 812);

  ctx.restore();
}

/* ============================================================================
 * CAPA 3 — 03_Marco_Fijo (Se dibuja ENCIMA del núcleo)
 * ========================================================================== */
function drawLayerFixedFrame(ctx, template, raffle, palette, fontPreset, assets, usingAiBg) {
  const f = template.frame;
  const barTextColor = palette.text || f.dateBar.textColor;
  const primaryIsDark = getRelativeLuminance(palette.primary) < 0.45;
  const haloColor = primaryIsDark ? 'rgba(255, 255, 255, 0.82)' : 'rgba(15, 23, 42, 0.78)';

  if (assets.prizeImg) {
    drawImageContain(ctx, assets.prizeImg, f.prizeBox.x, f.prizeBox.y, f.prizeBox.w, f.prizeBox.h);
  }

  if (assets.logoImg) {
    drawImageContain(ctx, assets.logoImg, f.logoBox.x, f.logoBox.y, f.logoBox.w, f.logoBox.h);
  }

  // Título con contorno protector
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

  // Descripción del premio (con trazo suave protector cuando hay fondo IA)
  ctx.save();
  ctx.font = `${fontPreset.bodyWeight} ${f.description.fontSize}px ${fontPreset.bodyFamily}`;
  ctx.fillStyle = palette.primary;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  drawWrappedText(
    ctx,
    raffle.prize_name || '',
    f.description.x,
    f.description.y,
    f.description.maxWidth,
    f.description.lineHeight,
    f.description.maxLines,
    usingAiBg ? { strokeColor: haloColor, strokeWidth: 5 } : null
  );
  ctx.restore();

  // Valor de la boleta (con trazo suave protector cuando hay fondo IA)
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

  // Franja contacto y pagos
  ctx.save();
  ctx.fillStyle = palette.primary;
  ctx.fillRect(f.contactBar.x, f.contactBar.y, f.contactBar.w, f.contactBar.h);

  const rawContact = (palette.contact_text || raffle.payment_info || 'Aparta tu número por WhatsApp').trim();
  const contactText = `${f.contactBar.prefix}${rawContact}`;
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
  const mode = palette.overlay_mode || 'default';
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
      // Ignora trazos mal formados sin interrumpir el renderizado
    }
  }

  // Fallback automático si los trazos de IA no pudieron dibujarse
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
 * UTILIDADES INTERNAS
 * ========================================================================== */

function formatTicketLabel(index, totalNumbers, startAtOne) {
  if (startAtOne) return String(index + 1);
  const padLen = totalNumbers > 100 ? 3 : 2;
  return String(index).padStart(padLen, '0');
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

function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 6, strokeOpts = null) {
  const paragraphs = String(text || '').split(/\r?\n/);
  const lines = [];

  for (const paragraph of paragraphs) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }

    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width > maxWidth && current) {
        lines.push(current);
        current = word;
        if (lines.length >= maxLines) break;
      } else {
        current = candidate;
      }
    }
    if (lines.length < maxLines && current) lines.push(current);
    if (lines.length >= maxLines) break;
  }

  lines.slice(0, maxLines).forEach((line, idx) => {
    const finalLine = idx === maxLines - 1 && lines.length > maxLines
      ? truncateText(ctx, `${line}...`, maxWidth)
      : line;
    const drawY = y + idx * lineHeight;
    if (strokeOpts) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineWidth = strokeOpts.strokeWidth;
      ctx.strokeStyle = strokeOpts.strokeColor;
      ctx.strokeText(finalLine, x, drawY);
      ctx.restore();
    }
    ctx.fillText(finalLine, x, drawY);
  });
}

function truncateText(ctx, text, maxWidth) {
  const str = String(text || '');
  if (ctx.measureText(str).width <= maxWidth) return str;
  let cut = str;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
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
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.72 ? '#0F172A' : hex;
}
