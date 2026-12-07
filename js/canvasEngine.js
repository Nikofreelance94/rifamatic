import { formatCurrency, formatDrawDate } from './supabaseClient.js';
import { resolveRaffleDesign } from './templates.js';

const imageCache = new Map();
const pathCache = new Map();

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
      imageCache.set(url, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    const sep = url.includes('?') ? '&' : '?';
    img.src = url.startsWith('blob:') ? url : `${url}${sep}cors=1`;
  });
}

/**
 * Fuerza la carga de League Spartan y Roboto antes de pintar en Canvas,
 * incluso si no se utilizan todavía en elementos del DOM.
 */
async function ensureFontsLoaded(template) {
  if (!document.fonts) return;
  const descriptors = template.fonts?.preload || [];
  await Promise.allSettled(descriptors.map((desc) => document.fonts.load(desc)));
  await document.fonts.ready;
}

/**
 * Punto de entrada principal (firma compatible con js/raffles.js).
 */
export async function renderPost(mode, canvas, raffle, ticketsMap) {
  const { template, palette } = resolveRaffleDesign(raffle);

  const [, prizeImg, logoImg] = await Promise.all([
    ensureFontsLoaded(template),
    loadImageCORS(raffle.prize_image_url),
    loadImageCORS(raffle.logo_url)
  ]);

  const ctx = canvas.getContext('2d');
  canvas.width = template.width;
  canvas.height = template.height;

  const assets = { prizeImg, logoImg };

  // CAPA 1: 01_Fondo
  drawLayerBackground(ctx, template, palette);

  // CAPA 2: 02_Nucleo_1000x1000 (se dibuja ANTES del marco fijo)
  drawLayerCore(ctx, mode, template, raffle, palette, ticketsMap);

  // CAPA 3: 03_Marco_Fijo (se dibuja ENCIMA del núcleo para lograr superposición real)
  drawLayerFixedFrame(ctx, template, raffle, palette, assets);

  // CAPA 4: 04_Overlay (vectores Path2D nativos)
  drawLayerOverlay(ctx, template, palette);
}

export function downloadCanvasPNG(canvas, filename) {
  const link = document.createElement('a');
  link.download = filename;
  link.href = canvas.toDataURL('image/png', 1.0);
  link.click();
}

/* ============================================================================
 * CAPA 1 — 01_Fondo
 * ========================================================================== */
function drawLayerBackground(ctx, template, palette) {
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, template.width, template.height);
}

/* ============================================================================
 * CAPA 2 — 02_Nucleo_1000x1000 (Venta / Cobro / Ganador)
 * ========================================================================== */
function drawLayerCore(ctx, mode, template, raffle, palette, ticketsMap) {
  const { card, safe } = template.core;

  // Tarjeta blanca 1000x1000 con sombra suave
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.16)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = card.fill;
  roundRect(ctx, card.x, card.y, card.w, card.h, card.radius);
  ctx.fill();
  ctx.restore();

  // Despacha el contenido interno dentro de la zona segura 910x910
  if (mode === 'collection') {
    renderCollectionCore(ctx, safe, template, raffle, palette, ticketsMap);
  } else if (mode === 'winner') {
    renderWinnerCore(ctx, safe, template, raffle, palette, ticketsMap);
  } else {
    renderSalesCore(ctx, safe, template, raffle, palette, ticketsMap);
  }
}

/**
 * NÚCLEO MODO VENTA — Grilla 10x10 exacta (91x91 px) o adaptativa (25 / 50)
 */
function renderSalesCore(ctx, safe, template, raffle, palette, ticketsMap) {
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

  // Para 100 boletas: 910 / 10 = 91 px exactos sin sobrante
  const cellSize = Math.min(safe.w / cols, safe.h / rows);
  const gridW = cellSize * cols;
  const gridH = cellSize * rows;
  const originX = safe.x + (safe.w - gridW) / 2;
  const originY = safe.y + (safe.h - gridH) / 2;

  // Borde exterior sutil del tablero
  ctx.save();
  ctx.strokeStyle = hexWithAlpha(inkColor, 0.22);
  ctx.lineWidth = 2;

  for (let i = 0; i < total; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const x = originX + c * cellSize;
    const y = originY + r * cellSize;
    const ticket = ticketsMap.get(i);
    const label = formatTicketLabel(i, total, startAtOne);

    // Fondo de celda
    if (ticket && markMode === 'tint-fill') {
      ctx.fillStyle = hexWithAlpha(palette.primary, 0.24);
      ctx.fillRect(x, y, cellSize, cellSize);
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x, y, cellSize, cellSize);
    }

    // Rejilla simétrica
    ctx.strokeStyle = hexWithAlpha(inkColor, 0.2);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, cellSize, cellSize);

    // Contenido centrado
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cx = x + cellSize / 2;
    const cy = y + cellSize / 2;

    if (ticket) {
      if (markMode === 'tint-fill') {
        // Número tenue detrás del relleno semitransparente
        const numSize = Math.round(cellSize * 0.36);
        ctx.font = `700 ${numSize}px ${template.fonts.body}`;
        ctx.fillStyle = hexWithAlpha(inkColor, 0.34);
        ctx.fillText(label, cx, cy + 1);

        // Marca sutil diagonal de vendido
        ctx.strokeStyle = hexWithAlpha(palette.primary, 0.45);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x + cellSize * 0.2, y + cellSize * 0.8);
        ctx.lineTo(x + cellSize * 0.8, y + cellSize * 0.2);
        ctx.stroke();
      } else {
        // Emoji centrado simétricamente
        const emojiSize = Math.round(cellSize * 0.56);
        ctx.font = `${emojiSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
        ctx.fillStyle = inkColor;
        ctx.fillText(raffle.cover_emoji || '🎟️', cx, cy + 2);
      }
    } else {
      const numSize = Math.round(cellSize * 0.38);
      ctx.font = `700 ${numSize}px ${template.fonts.body}`;
      ctx.fillStyle = inkColor;
      ctx.fillText(label, cx, cy + 2);
    }
  }

  // Marco exterior más definido para cerrar las 100 celdas limpiamente
  ctx.strokeStyle = hexWithAlpha(inkColor, 0.45);
  ctx.lineWidth = 2.5;
  ctx.strokeRect(originX, originY, gridW, gridH);
  ctx.restore();
}

/**
 * NÚCLEO MODO COBRO — Recordatorio, contador y listado en 2 columnas (is_paid === false)
 */
function renderCollectionCore(ctx, safe, template, raffle, palette, ticketsMap) {
  const total = Number(raffle.total_numbers) || 100;
  const startAtOne = Boolean(palette.start_at_one);
  const inkColor = getReadableColorOnWhite(palette.primary);
  const centerX = safe.x + safe.w / 2;

  const unpaid = Array.from(ticketsMap.values())
    .filter((t) => !t.is_paid)
    .sort((a, b) => a.ticket_number - b.ticket_number);

  // Titular principal
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const titleSize = fitFontSize(ctx, 'RECORDATORIO DE PAGO', safe.w - 20, 62, 34, 800, template.fonts.display);
  ctx.font = `800 ${titleSize}px ${template.fonts.display}`;
  ctx.fillStyle = inkColor;
  ctx.fillText('RECORDATORIO DE PAGO', centerX, safe.y + 46);

  // Cintillo de regla + contador
  const pillW = 680;
  const pillH = 54;
  ctx.fillStyle = palette.primary;
  roundRect(ctx, centerX - pillW / 2, safe.y + 92, pillW, pillH, 27);
  ctx.fill();

  const subtitle = unpaid.length > 0
    ? `⚠️ ¡BOLETA SIN PAGAR NO JUEGA! • ${unpaid.length} pendiente${unpaid.length === 1 ? '' : 's'}`
    : '🎉 ¡TODAS LAS BOLETAS VENDIDAS ESTÁN AL DÍA!';
  const subSize = fitFontSize(ctx, subtitle, pillW - 36, 26, 18, 700, template.fonts.body);
  ctx.font = `700 ${subSize}px ${template.fonts.body}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(subtitle, centerX, safe.y + 92 + pillH / 2 + 1);

  if (unpaid.length === 0) {
    ctx.font = `700 34px ${template.fonts.body}`;
    ctx.fillStyle = hexWithAlpha(inkColor, 0.75);
    ctx.fillText('No hay pagos pendientes por confirmar.', centerX, safe.y + safe.h / 2 + 20);
    ctx.restore();
    return;
  }

  // Listado en 2 columnas (número + nombre)
  const cols = 2;
  const maxRows = 12; // 24 boletas visibles con excelente legibilidad móvil
  const maxVisible = cols * maxRows;
  const colGap = 24;
  const rowGap = 10;
  const colW = (safe.w - colGap) / cols;
  const rowH = 48;
  const listStartY = safe.y + 178;

  const visibleItems = unpaid.slice(0, maxVisible);

  visibleItems.forEach((ticket, idx) => {
    const col = idx < maxRows ? 0 : 1;
    const row = idx % maxRows;
    const x = safe.x + col * (colW + colGap);
    const y = listStartY + row * (rowH + rowGap);

    // Fila redondeada
    ctx.fillStyle = hexWithAlpha(palette.primary, 0.08);
    roundRect(ctx, x, y, colW, rowH, 12);
    ctx.fill();

    // Pastilla del número
    const badgeW = 86;
    ctx.fillStyle = palette.primary;
    roundRect(ctx, x + 6, y + 6, badgeW, rowH - 12, 8);
    ctx.fill();

    const numLabel = `#${formatTicketLabel(ticket.ticket_number, total, startAtOne)}`;
    ctx.font = `700 24px ${template.fonts.body}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(numLabel, x + 6 + badgeW / 2, y + rowH / 2 + 1);

    // Nombre del comprador truncado limpiamente
    ctx.textAlign = 'left';
    ctx.font = `700 24px ${template.fonts.body}`;
    ctx.fillStyle = inkColor;
    const truncated = truncateText(ctx, ticket.buyer_name || 'Sin nombre', colW - badgeW - 30);
    ctx.fillText(truncated, x + badgeW + 18, y + rowH / 2 + 1);
  });

  // Aviso si existen más pendientes
  if (unpaid.length > maxVisible) {
    const remaining = unpaid.length - maxVisible;
    ctx.textAlign = 'center';
    ctx.font = `700 26px ${template.fonts.body}`;
    ctx.fillStyle = inkColor;
    ctx.fillText(
      `+ ${remaining} boleta${remaining === 1 ? '' : 's'} adicional${remaining === 1 ? '' : 'es'} pendiente${remaining === 1 ? '' : 's'} por confirmar`,
      centerX,
      safe.y + safe.h - 14
    );
  }

  ctx.restore();
}

/**
 * NÚCLEO MODO GANADOR — Sin repetir foto del premio (ya luce en el marco superior)
 */
function renderWinnerCore(ctx, safe, template, raffle, palette, ticketsMap) {
  const total = Number(raffle.total_numbers) || 100;
  const startAtOne = Boolean(palette.start_at_one);
  const inkColor = getReadableColorOnWhite(palette.primary);
  const centerX = safe.x + safe.w / 2;

  const hasWinner = raffle.winner_number !== null && raffle.winner_number !== undefined;
  const winnerIdx = hasWinner ? Number(raffle.winner_number) : null;
  const winnerTicket = hasWinner ? ticketsMap.get(winnerIdx) : null;
  const winnerLabel = hasWinner ? `#${formatTicketLabel(winnerIdx, total, startAtOne)}` : '#--';

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Cintillo superior "¡TENEMOS GANADOR!"
  const ribbonW = 660;
  const ribbonH = 82;
  const ribbonY = safe.y + 42;
  ctx.fillStyle = palette.primary;
  roundRect(ctx, centerX - ribbonW / 2, ribbonY, ribbonW, ribbonH, 41);
  ctx.fill();

  ctx.font = `800 48px ${template.fonts.display}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText('¡TENEMOS GANADOR!', centerX, ribbonY + ribbonH / 2 + 3);

  // Medalla circular grande con el número ganador
  const medalY = safe.y + 390;
  const outerR = 205;
  const innerR = 178;

  // Anillo exterior en color de fondo/acento de la rifa
  ctx.beginPath();
  ctx.arc(centerX, medalY, outerR, 0, Math.PI * 2);
  ctx.fillStyle = palette.bg;
  ctx.fill();

  // Anillo interior en color primario
  ctx.beginPath();
  ctx.arc(centerX, medalY, innerR, 0, Math.PI * 2);
  ctx.fillStyle = palette.primary;
  ctx.fill();

  // Aro decorativo blanco punteado sutil
  ctx.save();
  ctx.beginPath();
  ctx.arc(centerX, medalY, innerR - 14, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 4;
  ctx.setLineDash([12, 10]);
  ctx.stroke();
  ctx.restore();

  // Etiqueta interna de la medalla
  ctx.font = `700 24px ${template.fonts.body}`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.fillText('NÚMERO GANADOR', centerX, medalY - 90);

  // Número gigante auto-ajustado
  const numSize = fitFontSize(ctx, winnerLabel, innerR * 1.6, 152, 76, 800, template.fonts.display);
  ctx.font = `800 ${numSize}px ${template.fonts.display}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(winnerLabel, centerX, medalY + 22);

  // Nombre del comprador auto-ajustado
  const buyerText = winnerTicket
    ? winnerTicket.buyer_name
    : hasWinner
      ? 'Número sin comprador registrado'
      : 'Asigna el ganador en Boletas';

  const nameSize = fitFontSize(ctx, buyerText, safe.w - 48, 68, 30, 800, template.fonts.display);
  ctx.font = `800 ${nameSize}px ${template.fonts.display}`;
  ctx.fillStyle = inkColor;
  ctx.fillText(buyerText, centerX, safe.y + 685);

  // Línea divisoria decorativa
  ctx.fillStyle = palette.bg;
  roundRect(ctx, centerX - 140, safe.y + 742, 280, 8, 4);
  ctx.fill();

  // Mensaje de cierre
  const closingMsg = '¡Muchas felicidades y gracias a todos por participar!';
  const closingSize = fitFontSize(ctx, closingMsg, safe.w - 40, 32, 22, 700, template.fonts.body);
  ctx.font = `700 ${closingSize}px ${template.fonts.body}`;
  ctx.fillStyle = hexWithAlpha(inkColor, 0.8);
  ctx.fillText(closingMsg, centerX, safe.y + 812);

  ctx.restore();
}

/* ============================================================================
 * CAPA 3 — 03_Marco_Fijo (Se dibuja ENCIMA del núcleo)
 * ========================================================================== */
function drawLayerFixedFrame(ctx, template, raffle, palette, assets) {
  const f = template.frame;

  // 1. Foto del premio (pisa 41 px sobre el borde superior del núcleo)
  if (assets.prizeImg) {
    drawImageContain(ctx, assets.prizeImg, f.prizeBox.x, f.prizeBox.y, f.prizeBox.w, f.prizeBox.h);
  }

  // 2. Logotipo del organizador
  if (assets.logoImg) {
    drawImageContain(ctx, assets.logoImg, f.logoBox.x, f.logoBox.y, f.logoBox.w, f.logoBox.h);
  }

  // 3. Título principal (League Spartan Bold, contorno blanco 12 px + relleno primary)
  const titleText = (raffle.title || 'Rifa Virtual').trim();
  const titleSize = fitFontSize(
    ctx,
    titleText,
    f.title.maxWidth,
    f.title.maxFontSize,
    f.title.minFontSize,
    800,
    template.fonts.display
  );

  ctx.save();
  ctx.font = `800 ${titleSize}px ${template.fonts.display}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  // En Canvas el trazo se centra sobre el borde: 24px de lineWidth produce 12px exteriores visibles
  ctx.lineWidth = f.title.strokeWidth * 2;
  ctx.strokeStyle = f.title.strokeColor;
  ctx.strokeText(titleText, f.title.x, f.title.y);
  ctx.fillStyle = palette.primary;
  ctx.fillText(titleText, f.title.x, f.title.y);
  ctx.restore();

  // 4. Franja fecha y lotería (pisa 29 px el borde inferior de la tarjeta blanca)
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
    700,
    template.fonts.body
  );
  ctx.font = `700 ${dateSize}px ${template.fonts.body}`;
  ctx.fillStyle = f.dateBar.textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(dateText, template.width / 2, f.dateBar.y + f.dateBar.h / 2 + 1);
  ctx.restore();

  // 5. Descripción del premio (columna izquierda, hasta 6 renglones)
  ctx.save();
  ctx.font = `700 ${f.description.fontSize}px ${template.fonts.body}`;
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
    f.description.maxLines
  );
  ctx.restore();

  // 6. Valor de la boleta (columna derecha alineada a x: 1020)
  ctx.save();
  ctx.fillStyle = palette.primary;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';

  const priceText = formatCurrency(raffle.ticket_price);
  const priceSize = fitFontSize(
    ctx,
    priceText,
    f.price.maxWidth,
    f.price.maxFontSize,
    f.price.minFontSize,
    800,
    template.fonts.display
  );
  ctx.font = `800 ${priceSize}px ${template.fonts.display}`;
  ctx.fillText(priceText, f.price.x, f.price.valueY);

  const subSize = fitFontSize(
    ctx,
    f.price.subtitleText,
    f.price.maxWidth,
    f.price.subtitleSize,
    36,
    700,
    template.fonts.display
  );
  ctx.font = `700 ${subSize}px ${template.fonts.display}`;
  ctx.fillText(f.price.subtitleText, f.price.x, f.price.subtitleY);
  ctx.restore();

  // 7. Franja contacto y pagos (y: 1800, h: 48)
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
    700,
    template.fonts.body
  );
  ctx.font = `700 ${contactSize}px ${template.fonts.body}`;
  ctx.fillStyle = f.contactBar.textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(contactText, template.width / 2, f.contactBar.y + f.contactBar.h / 2 + 1);
  ctx.restore();
}

/* ============================================================================
 * CAPA 4 — 04_Overlay (Trazos vectoriales Path2D)
 * ========================================================================== */
function drawLayerOverlay(ctx, template, palette) {
  const paths = template.overlayPaths || [];
  if (paths.length === 0) return;

  ctx.save();
  ctx.fillStyle = palette.primary;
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
 * UTILIDADES DE TIPOGRAFÍA, COLOR Y GEOMETRÍA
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

function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 6) {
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
    ctx.fillText(finalLine, x, y + idx * lineHeight);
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

/**
 * Si el color primario es demasiado claro para leerse sobre la tarjeta blanca del núcleo,
 * usa un tono oscuro de respaldo para garantizar contraste en los números y textos.
 */
function getReadableColorOnWhite(hex) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return '#003C38';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.72 ? '#0F172A' : hex;
}