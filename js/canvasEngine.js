import { formatCurrency, formatDrawDate } from './supabaseClient.js';

const imageCache = new Map();

/**
 * Carga una imagen respetando CORS para evitar bloqueo de exportación en HTML5 Canvas.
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
    // Evita caché previo sin cabeceras CORS en navegadores móviles
    const sep = url.includes('?') ? '&' : '?';
    img.src = url.startsWith('blob:') ? url : `${url}${sep}cors=1`;
  });
}

export async function renderPost(mode, canvas, raffle, ticketsMap) {
  const [prizeImg, logoImg] = await Promise.all([
    loadImageCORS(raffle.prize_image_url),
    loadImageCORS(raffle.logo_url)
  ]);

  const assets = { prizeImg, logoImg };

  if (mode === 'collection') {
    renderCollectionPost(canvas, raffle, ticketsMap, assets);
  } else if (mode === 'winner') {
    renderWinnerPost(canvas, raffle, ticketsMap, assets);
  } else {
    renderSalesPost(canvas, raffle, ticketsMap, assets);
  }
}

/**
 * POST 1: VENTA (1080x1350 px)
 * Para 100 boletas: Matriz 12x13 (156) - Centro 8x7 (56) = 100 números exactos (00-99)
 * Simetría exacta: 2 columnas a cada lado y 3 filas arriba/abajo.
 */
export function renderSalesPost(canvas, raffle, ticketsMap, assets) {
  const ctx = canvas.getContext('2d');
  canvas.width = 1080;
  canvas.height = 1350;

  const { bg, primary, secondary, accent, text } = getPalette(raffle);
  drawBaseBackdrop(ctx, canvas.width, canvas.height, bg, primary, accent);
  drawHeader(ctx, raffle, assets.logoImg, primary, text);

  const gridX = 56;
  const gridY = 215;
  const gridW = 968;
  const gridH = 940;
  const gap = 8;

  const total = Number(raffle.total_numbers) || 100;

  if (total === 100) {
    const cols = 12;
    const rows = 13;
    const center = { colStart: 2, colEnd: 9, rowStart: 3, rowEnd: 9 };
    const cellW = (gridW - gap * (cols - 1)) / cols;
    const cellH = (gridH - gap * (rows - 1)) / rows;

    let currentNum = 0;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const isCenter =
          c >= center.colStart && c <= center.colEnd &&
          r >= center.rowStart && r <= center.rowEnd;

        if (isCenter) continue;

        const x = gridX + c * (cellW + gap);
        const y = gridY + r * (cellH + gap);
        drawTicketCell(ctx, x, y, cellW, cellH, currentNum, ticketsMap.get(currentNum), raffle, primary, secondary, text);
        currentNum++;
      }
    }

    // Centro dinámico exacto
    const centerX = gridX + center.colStart * (cellW + gap);
    const centerY = gridY + center.rowStart * (cellH + gap);
    const centerW = (center.colEnd - center.colStart + 1) * cellW + (center.colEnd - center.colStart) * gap;
    const centerH = (center.rowEnd - center.rowStart + 1) * cellH + (center.rowEnd - center.rowStart) * gap;

    drawDynamicCenterCard(ctx, centerX, centerY, centerW, centerH, raffle, assets.prizeImg, primary, secondary, accent, text);
  } else {
    // Diseño adaptativo para rifas de 25 o 50 boletas
    const heroH = 380;
    drawDynamicCenterCard(ctx, gridX, gridY, gridW, heroH, raffle, assets.prizeImg, primary, secondary, accent, text);

    const subY = gridY + heroH + 22;
    const subH = gridH - heroH - 22;
    const cols = total <= 25 ? 5 : 10;
    const rows = Math.ceil(total / cols);
    const cellW = (gridW - gap * (cols - 1)) / cols;
    const cellH = (subH - gap * (rows - 1)) / rows;

    for (let i = 0; i < total; i++) {
      const r = Math.floor(i / cols);
      const c = i % cols;
      const x = gridX + c * (cellW + gap);
      const y = subY + r * (cellH + gap);
      drawTicketCell(ctx, x, y, cellW, cellH, i, ticketsMap.get(i), raffle, primary, secondary, text);
    }
  }

  drawFooterBar(ctx, raffle, secondary, primary, text);
}

/**
 * POST 2: COBRO (1080x1350 px)
 * Alerta de cierre, listado ordenado en columnas de boletas con is_paid = false y medios de pago.
 */
export function renderCollectionPost(canvas, raffle, ticketsMap, assets) {
  const ctx = canvas.getContext('2d');
  canvas.width = 1080;
  canvas.height = 1350;

  const { bg, primary, secondary, accent, text } = getPalette(raffle);
  drawBaseBackdrop(ctx, canvas.width, canvas.height, bg, primary, accent);
  drawHeader(ctx, raffle, assets.logoImg, primary, text);

  // Tarjeta principal de alerta
  const cardX = 64;
  const cardY = 225;
  const cardW = 952;
  const cardH = 925;

  ctx.fillStyle = secondary;
  roundRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = primary;
  ctx.stroke();

  // Cintillo superior de alerta
  ctx.fillStyle = primary;
  roundRect(ctx, cardX + 180, cardY - 26, cardW - 360, 56, 28);
  ctx.fill();
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('⚠️ RECORDATORIO DE PAGO', canvas.width / 2, cardY + 2);

  // Titular central
  ctx.fillStyle = text;
  ctx.font = '900 54px system-ui, sans-serif';
  ctx.fillText('¡BOLETA SIN PAGAR NO JUEGA!', canvas.width / 2, cardY + 95);

  ctx.fillStyle = primary;
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.fillText(`Valor: ${formatCurrency(raffle.ticket_price)}  •  Sorteo: ${formatDrawDate(raffle.draw_date)}`, canvas.width / 2, cardY + 152);

  // Listado en columnas de números pendientes (is_paid === false)
  const unpaid = Array.from(ticketsMap.values())
    .filter((t) => !t.is_paid)
    .sort((a, b) => a.ticket_number - b.ticket_number);

  ctx.fillStyle = text;
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.fillText(
    unpaid.length > 0
      ? `Números pendientes por confirmar pago (${unpaid.length}):`
      : '🎉 ¡Todas las boletas vendidas están al día!',
    canvas.width / 2,
    cardY + 225
  );

  if (unpaid.length > 0) {
    const cols = 6;
    const chipW = 128;
    const chipH = 56;
    const gapX = 16;
    const gapY = 14;
    const totalRowW = cols * chipW + (cols - 1) * gapX;
    const startX = (canvas.width - totalRowW) / 2;
    const startY = cardY + 265;
    const maxVisible = 36;

    unpaid.slice(0, maxVisible).forEach((t, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const x = startX + c * (chipW + gapX);
      const y = startY + r * (chipH + gapY);

      ctx.fillStyle = bg;
      roundRect(ctx, x, y, chipW, chipH, 12);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = primary;
      ctx.stroke();

      ctx.fillStyle = text;
      ctx.font = 'bold 28px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`#${String(t.ticket_number).padStart(2, '0')}`, x + chipW / 2, y + chipH / 2);
    });

    if (unpaid.length > maxVisible) {
      ctx.fillStyle = primary;
      ctx.font = 'bold 24px system-ui, sans-serif';
      ctx.fillText(`+ ${unpaid.length - maxVisible} números adicionales pendientes`, canvas.width / 2, startY + 6 * (chipH + gapY) + 20);
    }
  }

  // Bloque inferior de medios de pago
  const payY = cardY + cardH - 185;
  ctx.fillStyle = bg;
  roundRect(ctx, cardX + 36, payY, cardW - 72, 145, 18);
  ctx.fill();

  ctx.fillStyle = accent;
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('💳 MEDIOS DE PAGO AUTORIZADOS', canvas.width / 2, payY + 38);

  ctx.fillStyle = text;
  ctx.font = '600 26px system-ui, sans-serif';
  drawWrappedText(ctx, raffle.payment_info || 'Solicita los datos de transferencia por interno.', canvas.width / 2, payY + 84, cardW - 130, 34, 2);

  drawFooterBar(ctx, raffle, secondary, primary, text);
}

/**
 * POST 3: GANADOR (1080x1350 px)
 * Anuncio oficial con paleta, logotipo, foto del premio recortada, número gigante y ganador.
 */
export function renderWinnerPost(canvas, raffle, ticketsMap, assets) {
  const ctx = canvas.getContext('2d');
  canvas.width = 1080;
  canvas.height = 1350;

  const { bg, primary, secondary, accent, text } = getPalette(raffle);
  drawBaseBackdrop(ctx, canvas.width, canvas.height, bg, primary, accent);

  // Confeti geométrico decorativo
  const dots = [
    [130, 260, 14, primary], [940, 290, 18, accent], [190, 620, 10, accent],
    [890, 640, 12, primary], [140, 960, 16, primary], [930, 980, 14, accent],
    [270, 210, 10, text], [810, 220, 10, text]
  ];
  dots.forEach(([x, y, r, color]) => {
    ctx.save();
    ctx.globalAlpha = 0.65;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });

  drawHeader(ctx, raffle, assets.logoImg, primary, text);

  // Badge superior
  ctx.fillStyle = accent;
  roundRect(ctx, 290, 215, 500, 62, 31);
  ctx.fill();
  ctx.fillStyle = '#052E16';
  ctx.font = '900 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('🏆 ¡TENEMOS GANADOR!', canvas.width / 2, 247);

  // Foto del premio sin fondo con resplandor
  if (assets.prizeImg) {
    ctx.save();
    ctx.shadowColor = primary;
    ctx.shadowBlur = 35;
    drawImageContain(ctx, assets.prizeImg, 240, 305, 600, 360);
    ctx.restore();
  }

  // Tarjeta del número ganador gigante
  const boxY = 695;
  ctx.fillStyle = secondary;
  roundRect(ctx, 110, boxY, 860, 415, 32);
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = primary;
  ctx.stroke();

  const winnerNum = raffle.winner_number;
  const hasWinner = winnerNum !== null && winnerNum !== undefined;
  const winnerStr = hasWinner ? String(winnerNum).padStart(2, '0') : '--';
  const ticket = hasWinner ? ticketsMap.get(Number(winnerNum)) : null;

  ctx.fillStyle = primary;
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.fillText('NÚMERO GANADOR OFICIAL', canvas.width / 2, boxY + 54);

  ctx.fillStyle = text;
  ctx.font = '900 156px system-ui, sans-serif';
  ctx.fillText(`#${winnerStr}`, canvas.width / 2, boxY + 175);

  ctx.fillStyle = accent;
  ctx.font = 'bold 46px system-ui, sans-serif';
  const winnerLabel = ticket ? ticket.buyer_name : 'Asigna el ganador en Boletas';
  drawWrappedText(ctx, winnerLabel, canvas.width / 2, boxY + 295, 780, 50, 1);

  ctx.fillStyle = text;
  ctx.globalAlpha = 0.85;
  ctx.font = '600 26px system-ui, sans-serif';
  drawWrappedText(ctx, `Premio: ${raffle.prize_name}`, canvas.width / 2, boxY + 358, 780, 32, 1);
  ctx.globalAlpha = 1;

  drawFooterBar(ctx, raffle, secondary, primary, text);
}

export function downloadCanvasPNG(canvas, filename) {
  const link = document.createElement('a');
  link.download = filename;
  link.href = canvas.toDataURL('image/png', 1.0);
  link.click();
}

/* ================== HELPERS DE DIBUJO ================== */

function getPalette(raffle) {
  const p = raffle.palette || {};
  return {
    bg: p.bg || '#0F172A',
    primary: p.primary || '#F59E0B',
    secondary: p.secondary || '#1E293B',
    accent: p.accent || '#10B981',
    text: p.text || '#F8FAFC'
  };
}

function drawBaseBackdrop(ctx, w, h, bg, primary, accent) {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Halos sutiles en esquinas
  const g1 = ctx.createRadialGradient(0, 0, 20, 0, 0, 520);
  g1.addColorStop(0, hexWithAlpha(primary, 0.22));
  g1.addColorStop(1, 'transparent');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, w, h);

  const g2 = ctx.createRadialGradient(w, h, 20, w, h, 520);
  g2.addColorStop(0, hexWithAlpha(accent, 0.2));
  g2.addColorStop(1, 'transparent');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, w, h);
}

function drawHeader(ctx, raffle, logoImg, primary, text) {
  if (logoImg) {
    drawImageContain(ctx, logoImg, 56, 42, 130, 130);
  }

  ctx.textAlign = logoImg ? 'left' : 'center';
  const titleX = logoImg ? 208 : 540;
  const maxW = logoImg ? 810 : 940;

  ctx.fillStyle = text;
  ctx.font = '900 54px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  drawWrappedText(ctx, (raffle.title || 'Rifa Virtual').toUpperCase(), titleX, 88, maxW, 56, 1);

  ctx.fillStyle = primary;
  ctx.font = 'bold 27px system-ui, sans-serif';
  drawWrappedText(ctx, raffle.prize_name || '', titleX, 144, maxW, 32, 1);
}

function drawTicketCell(ctx, x, y, w, h, num, ticket, raffle, primary, secondary, text) {
  const padLen = raffle.total_numbers > 100 ? 3 : 2;
  const numStr = String(num).padStart(padLen, '0');

  ctx.fillStyle = ticket ? primary : secondary;
  roundRect(ctx, x, y, w, h, 10);
  ctx.fill();

  if (!ticket) {
    ctx.strokeStyle = hexWithAlpha(text, 0.14);
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  ctx.fillStyle = text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (ticket) {
    const emojiSize = Math.round(Math.min(w, h) * 0.56);
    ctx.font = `${emojiSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.fillText(raffle.cover_emoji || '🎟️', x + w / 2, y + h / 2 + 2);
  } else {
    const fontSize = Math.round(Math.min(w, h) * 0.42);
    ctx.font = `bold ${fontSize}px system-ui, sans-serif`;
    ctx.fillText(numStr, x + w / 2, y + h / 2 + 1);
  }
}

function drawDynamicCenterCard(ctx, x, y, w, h, raffle, prizeImg, primary, secondary, accent, text) {
  ctx.fillStyle = secondary;
  roundRect(ctx, x, y, w, h, 22);
  ctx.fill();

  ctx.lineWidth = 3;
  ctx.strokeStyle = primary;
  ctx.stroke();

  const priceBadgeH = 74;
  const imgPadding = 18;
  const imgAreaH = h - priceBadgeH - imgPadding * 2;

  if (prizeImg) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 18;
    drawImageContain(ctx, prizeImg, x + imgPadding, y + imgPadding, w - imgPadding * 2, imgAreaH);
    ctx.restore();
  } else {
    ctx.fillStyle = hexWithAlpha(text, 0.35);
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Sube la foto del premio', x + w / 2, y + imgAreaH / 2 + imgPadding);
  }

  // Cinta de precio destacado en la base del centro dinámico
  const pillW = Math.min(w - 40, 420);
  const pillX = x + (w - pillW) / 2;
  const pillY = y + h - priceBadgeH - 12;

  ctx.fillStyle = accent;
  roundRect(ctx, pillX, pillY, pillW, 64, 32);
  ctx.fill();

  ctx.fillStyle = '#052E16';
  ctx.font = '900 32px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${formatCurrency(raffle.ticket_price)} el número`, x + w / 2, pillY + 33);
}

function drawFooterBar(ctx, raffle, secondary, primary, text) {
  const y = 1185;
  const h = 120;
  ctx.fillStyle = secondary;
  roundRect(ctx, 56, y, 968, h, 20);
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = primary;
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText(
    `📅 Juega: ${formatDrawDate(raffle.draw_date)}  •  ${raffle.lottery_info || 'Lotería oficial'}`,
    540,
    y + 42
  );

  ctx.fillStyle = text;
  ctx.font = '600 24px system-ui, sans-serif';
  drawWrappedText(ctx, raffle.payment_info || 'Aparta tu número por WhatsApp', 540, y + 84, 910, 28, 1);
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

function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 2) {
  const words = String(text || '').split(/\s+/);
  let line = '';
  const lines = [];

  for (const word of words) {
    const testLine = line ? `${line} ${word}` : word;
    if (ctx.measureText(testLine).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines - 1) break;
    } else {
      line = testLine;
    }
  }
  if (line) lines.push(line);

  lines.slice(0, maxLines).forEach((l, i) => {
    ctx.fillText(l, x, y + i * lineHeight);
  });
}

function hexWithAlpha(hex, alpha) {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(245, 158, 11, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}