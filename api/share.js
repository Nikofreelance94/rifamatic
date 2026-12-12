export default async function handler(req, res) {
  const rawId = Array.isArray(req.query?.id) ? req.query[0] : req.query?.id;
  const raffleId = String(rawId || '').trim();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raffleId);

  const proto = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'rifamatic.vercel.app';
  const origin = `${proto}://${host}`;
  const targetUrl = isUuid ? `${origin}/reservar.html?id=${encodeURIComponent(raffleId)}` : `${origin}/`;

  let title = 'Rifamatic — Aparta tus números en tiempo real';
  let description = 'Consulta los números disponibles del 00 al 99 y aparta tus favoritos por WhatsApp.';
  let imageUrl = '';

  const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || '';

  if (isUuid && supabaseUrl && supabaseAnonKey) {
    try {
      const rpcRes = await fetch(`${supabaseUrl}/rest/v1/rpc/get_public_raffle`, {
        method: 'POST',
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${supabaseAnonKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ p_raffle_id: raffleId })
      });

      if (rpcRes.ok) {
        const raffle = await rpcRes.json();
        if (raffle && raffle.id) {
          const occupied = Array.isArray(raffle.occupied_numbers) ? raffle.occupied_numbers.length : 0;
          const available = Math.max(0, 100 - occupied);
          const price = new Intl.NumberFormat('es-CO', {
            style: 'currency',
            currency: 'COP',
            maximumFractionDigits: 0
          }).format(Number(raffle.ticket_price) || 0);

          title = `🎟️ ${raffle.title} — ${price} el número`;
          description = `${raffle.prize_name || 'Participa hoy'}. ¡Quedan ${available} números disponibles! Elige y aparta por WhatsApp.`;
          imageUrl = raffle.prize_image_url || raffle.logo_url || '';
        }
      }
    } catch {
      // Mantiene metadatos por defecto si falla la consulta
    }
  }

  const esc = (s) => String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');

  return res.status(200).send(`<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Rifamatic" />
  <meta property="og:url" content="${esc(`${origin}/api/share?id=${raffleId}`)}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  ${imageUrl ? `<meta property="og:image" content="${esc(imageUrl)}" />` : ''}
  <meta name="twitter:card" content="${imageUrl ? 'summary_large_image' : 'summary'}" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  ${imageUrl ? `<meta name="twitter:image" content="${esc(imageUrl)}" />` : ''}
  <meta http-equiv="refresh" content="0;url=${esc(targetUrl)}" />
</head>
<body style="background:#0f172a;color:#f8fafc;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:24px;">
  <div>
    <p>Abriendo tablero de reserva...</p>
    <p><a href="${esc(targetUrl)}" style="color:#f59e0b;">Continuar manualmente</a></p>
  </div>
  <script>window.location.replace(${JSON.stringify(targetUrl)});</script>
</body>
</html>`);
}
