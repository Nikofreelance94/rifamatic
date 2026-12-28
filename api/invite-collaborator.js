import { requireAuth, getOwnedRaffle, escapeHtml, enforceRateLimit, isValidUuid } from './_lib/authGuard.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const auth = await requireAuth(req, res);
  if (!auth) return;
  const { user } = auth;

  if (!enforceRateLimit(req, res, { key: `invite:${user.id}`, max: 10, windowMs: 60_000 })) {
    return;
  }

  const body = typeof req.body === 'object' && req.body !== null ? req.body : {};
  const raffleId = String(body.raffleId || body.raffle_id || '').trim();
  const collaboratorEmail = String(body.collaboratorEmail || body.email || '').trim().toLowerCase();

  if (!isValidUuid(raffleId)) {
    return res.status(400).json({ error: 'ID de rifa inválido.' });
  }
  if (!EMAIL_REGEX.test(collaboratorEmail) || collaboratorEmail.length > 160) {
    return res.status(400).json({ error: 'Correo de colaborador inválido.' });
  }
  if (collaboratorEmail === user.email.toLowerCase()) {
    return res.status(400).json({ error: 'No puedes invitarte a ti mismo como colaborador.' });
  }

  // Comprueba propiedad real en PostgreSQL (nunca confía en el cliente)
  const raffle = await getOwnedRaffle(raffleId, user.id);
  if (!raffle) {
    return res.status(403).json({ error: 'Solo el dueño de la rifa puede invitar colaboradores.' });
  }

  const resendApiKey = process.env.RESEND_API_KEY || '';
  const fromEmail = process.env.RESEND_FROM_EMAIL || 'Rifamatic <onboarding@resend.dev>';
  const appBase = (process.env.APP_URL || 'https://rifamatic.nikofreelance.app').replace(/\/+$/, '');
  const raffleTitle = String(raffle.title || 'una rifa').slice(0, 80);

  if (!resendApiKey) {
    return res.status(500).json({ error: 'Servicio de correo no configurado.' });
  }

  try {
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
            <h1 style="margin:0;font-size:21px;color:#FFFFFF;letter-spacing:0.6px;">Invitación de Colaborador</h1>
            <p style="margin:6px 0 0;font-size:13px;color:#94A3B8;">Rifamatic · Tu taller digital de rifas</p>
          </div>

          <div style="padding:26px 24px;line-height:1.6;">
            <p style="margin:0 0 14px;font-size:15px;color:#E2E8F0;">
              <strong>${escapeHtml(user.email)}</strong> te ha invitado a colaborar en la rifa:
            </p>
            <p style="margin:0 0 18px;padding:12px 16px;background:#0F172A;border-left:4px solid #FFB703;border-radius:8px;font-size:16px;font-weight:700;color:#FFB703;">
              ${escapeHtml(raffleTitle)}
            </p>
            <p style="margin:0 0 22px;font-size:14px;color:#CBD5E1;">
              Inicia sesión o crea tu cuenta gratis con este mismo correo (<strong>${escapeHtml(collaboratorEmail)}</strong>) para apartar boletas, confirmar pagos y descargar posts PNG.
            </p>
            <div style="text-align:center;margin:22px 0 8px;">
              <a href="${escapeHtml(appBase)}/" style="display:inline-block;background:#FFB703;color:#0F172A;text-decoration:none;font-weight:700;padding:12px 24px;border-radius:10px;font-size:15px;">
                Abrir Rifamatic
              </a>
            </div>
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
        to: [collaboratorEmail],
        subject: `👥 Te invitaron a colaborar en "${raffleTitle}" — Rifamatic`,
        html
      })
    });

    if (!emailRes.ok) {
      const errBody = await emailRes.text().catch(() => '');
      console.error('Error Resend invite-collaborator:', emailRes.status, errBody);
      return res.status(502).json({ sent: false, error: 'No se pudo enviar la invitación por correo.' });
    }

    return res.status(200).json({ sent: true });
  } catch (err) {
    console.error('Error en /api/invite-collaborator:', err);
    return res.status(500).json({ sent: false, error: 'Error interno.' });
  }
}
