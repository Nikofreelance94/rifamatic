import { requireAuth, updateUserAppMetadata, escapeHtml, enforceRateLimit } from './_lib/authGuard.js';

function extractFirstName(user) {
  const rawName = user?.user_metadata?.full_name || user?.user_metadata?.name || '';
  const first = String(rawName).trim().split(/\s+/)[0] || '';
  return first.slice(0, 40);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const auth = await requireAuth(req, res);
  if (!auth) return;
  const { user } = auth;

  if (!enforceRateLimit(req, res, { key: `welcome:${user.id}`, max: 5, windowMs: 60_000 })) {
    return;
  }

  // Fuente de verdad inmutable desde cliente: app_metadata
  if (user.app_metadata?.welcome_email_sent === true) {
    return res.status(200).json({ sent: false, reason: 'already_sent' });
  }

  // Migración silenciosa para cuentas a las que ya se les envió antes en user_metadata
  if (user.user_metadata?.welcome_email_sent === true) {
    await updateUserAppMetadata(user.id, user.app_metadata, {
      welcome_email_sent: true,
      welcome_email_sent_at: user.user_metadata?.welcome_email_sent_at || new Date().toISOString()
    }).catch((err) => console.warn('Error migrando app_metadata:', err));
    return res.status(200).json({ sent: false, reason: 'already_sent' });
  }

  const resendApiKey = process.env.RESEND_API_KEY || '';
  const fromEmail = process.env.RESEND_FROM_EMAIL || 'Rifamatic <onboarding@resend.dev>';
  const appUrl = (process.env.APP_URL || 'https://rifamatic.nikofreelance.app').replace(/\/+$/, '') + '/';

  if (!resendApiKey) {
    return res.status(200).json({ sent: false, reason: 'missing_resend_key' });
  }

  try {
    const firstName = extractFirstName(user);
    const safeGreeting = firstName ? `¡Hola, ${escapeHtml(firstName)}!` : '¡Hola!';

    const html = `
      <div style="background:#0F172A;padding:32px 16px;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#F8FAFC;">
        <div style="max-width:520px;margin:0 auto;background:#1E293B;border:1px solid #334155;border-radius:16px;overflow:hidden;">
                   <div style="background:#0F172A;padding:28px 24px 22px;text-align:center;border-bottom:3px solid #00D285;">
            <img
              src="https://rifamatic.nikofreelance.app/assets/isologo-email.gif"
              alt="Rifamatic"
              width="76"
              height="76"
              style="display:block;margin:0 auto 12px;border:0;outline:none;border-radius:14px;"
            />
            <h1 style="margin:0;font-size:22px;color:#FFFFFF;letter-spacing:1.2px;">RIFAMATIC</h1>
            <p style="margin:6px 0 0;font-size:13px;color:#94A3B8;">Tu taller digital de rifas virtuales</p>
          </div>

          <div style="padding:28px 24px;line-height:1.6;">
            <h2 style="margin:0 0 12px;font-size:20px;color:#FFB703;">${safeGreeting} Bienvenido a Rifamatic</h2>
            <p style="margin:0 0 16px;font-size:15px;color:#E2E8F0;">
              Tu cuenta de organizador ya está activa y lista para usar. Desde tu celular puedes gestionar todo tu sorteo en minutos:
            </p>
            <ul style="margin:0 0 22px;padding-left:20px;font-size:14px;color:#CBD5E1;">
              <li style="margin-bottom:8px;"><strong>Tablero 00–99:</strong> controla boletas libres, apartadas y pagadas en tiempo real.</li>
              <li style="margin-bottom:8px;"><strong>Comprobantes y cobros:</strong> envía recibos digitales en PNG y recordatorios por WhatsApp.</li>
              <li><strong>Posts listos para compartir:</strong> diseña tus piezas automáticas o sube tu propia plantilla de Canva.</li>
            </ul>
            <div style="text-align:center;margin:26px 0 12px;">
              <a href="${escapeHtml(appUrl)}" style="display:inline-block;background:#FFB703;color:#0F172A;text-decoration:none;font-weight:700;padding:12px 24px;border-radius:10px;font-size:15px;">
                Ir a Mis Rifas
              </a>
            </div>
          </div>
          <div style="padding:16px 24px;background:#0F172A;text-align:center;font-size:12px;color:#94A3B8;border-top:1px solid #334155;">
            Si no creaste esta cuenta, puedes ignorar este mensaje.<br/>
            Desarrollado por Nikofreelance
          </div>
        </div>
      </div>
    `;

    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [user.email],
        subject: '🎟️ ¡Bienvenido a Rifamatic! Tu cuenta ya está lista',
        html
      })
    });

    if (!emailRes.ok) {
      const errBody = await emailRes.text().catch(() => '');
      console.error('Error Resend welcome-email:', emailRes.status, errBody);
      return res.status(502).json({ sent: false, error: 'No se pudo enviar el correo.' });
    }

    await updateUserAppMetadata(user.id, user.app_metadata, {
      welcome_email_sent: true,
      welcome_email_sent_at: new Date().toISOString()
    });

    return res.status(200).json({ sent: true });
  } catch (err) {
    console.error('Error en /api/welcome-email:', err);
    return res.status(500).json({ sent: false, error: 'Error interno.' });
  }
}
