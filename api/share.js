import { getSupabaseConfig, isValidUuid, escapeHtml } from './_lib/authGuard.js';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).send('Method not allowed');
  }

  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  const raffleId = String(rawId || '').trim();

  if (!isValidUuid(raffleId)) {
    res.setHeader('Location', '/');
    return res.status(302).end();
  }

  const appBase = (process.env.APP_URL || 'https://rifamatic.nikofreelance.app').replace(/\/+$/, '');
  const relativeTarget = `/reservar.html?id=${encodeURIComponent(raffleId)}`;
  const shareUrl = `${appBase}/api/share?id=${encodeURIComponent(raffleId)}`;

  let title = 'Rifamatic — Reserva tu número';
  let description = 'Elige tus números disponibles del 00 al 99 y apártalos por WhatsApp.';
  let ogImage = `${appBase}/assets/og-default.png`;

  try {
    const { url, serviceKey } = getSupabaseConfig();
    if (url && serviceKey) {
      const rpcRes = await fetch(`${url}/rest/v1/rpc/get_public_raffle`, {
        method: 'POST',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ p_raffle_id: raffleId })
      });

      if (rpcRes.ok) {
        const data = await rpcRes.json();
        const raffle = data?.raffle || (Array.isArray(data) ? data[0] : data);
        if (raffle?.title) {
          title = `${String(raffle.title).slice(0, 80)} — Rifamatic`;
          const priceStr = raffle.ticket_price
            ? ` · Boleta $${Number(raffle.ticket_price).toLocaleString('es-CO')}`
            : '';
          const prizeStr = raffle.prize_name ? String(raffle.prize_name).slice(0, 120) : description;
          description = `${prizeStr}${priceStr}`;
          if (typeof raffle.prize_image_url === 'string' && /^https:\/\//i.test(raffle.prize_image_url)) {
            ogImage = raffle.prize_image_url;
          }
        }
      }
    }
  } catch (err) {
    console.warn('No se pudo cargar metadata pública en /api/share:', err);
  }

  const safeTitle = escapeHtml(title);
  const safeDesc = escapeHtml(description);
  const safeImg = escapeHtml(ogImage);
  const safeShareUrl = escapeHtml(shareUrl);
  const safeTarget = escapeHtml(relativeTarget);

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');

  return res.status(200).send(`<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>${safeTitle}</title>
  <meta name="description" content="${safeDesc}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Rifamatic" />
  <meta property="og:url" content="${safeShareUrl}" />
  <meta property="og:title" content="${safeTitle}" />
  <meta property="og:description" content="${safeDesc}" />
  <meta property="og:image" content="${safeImg}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${safeTitle}" />
  <meta name="twitter:description" content="${safeDesc}" />
  <meta name="twitter:image" content="${safeImg}" />
  <meta http-equiv="refresh" content="0;url=${safeTarget}" />
</head>
<body style="background:#0F172A;color:#F8FAFC;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;">
  <p>Abriendo tablero de la rifa... <a href="${safeTarget}" style="color:#FFB703;">Continuar aquí</a></p>
</body>
</html>`);
}
