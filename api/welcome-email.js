function escapeHtml(str = '') {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[m]));
}

function extractFirstName(user) {
  const rawName =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    '';
  const first = String(rawName).trim().split(/\s+/)[0] || '';
  return first.slice(0, 40);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ error: 'Token de sesión requerido.' });
  }

  const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const supabaseKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const resendApiKey = process.env.RESEND_API_KEY || '';
  const fromEmail =
    process.env.RESEND_FROM_EMAIL ||
    'Rifamatic <onboarding@resend.dev>';

  if (!supabaseUrl || !supabaseKey) {
    return res.status(500).json({ error: 'Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en Vercel.' });
  }

  try {
    // 1. Verifica el JWT directamente contra Supabase Auth
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${token}`
      }
    });

    if (!userRes.ok) {
      return res.status(401).json({ error: 'Sesión inválida o expirada.' });
    }

    const user = await userRes.json();
    if (!user?.id || !user?.email) {
      return res.status(400).json({ error: 'Usuario sin correo válido.' });
    }

    // 2. Si ya se envió el correo de bienvenida a esta cuenta, no lo repite
    if (user.user_metadata?.welcome_email_sent === true) {
      return res.status(200).json({ sent: false, reason: 'already_sent' });
    }

    if (!resendApiKey) {
      return res.status(200).json({ sent: false, reason: 'missing_resend_key' });
    }

    const firstName = extractFirstName(user);
    const safeGreeting = firstName ? `¡Hola, ${escapeHtml(firstName)}!` : '¡Hola!';
    const appUrl = 'https://rifamatic.nikofreelance.app/';

    const html = `
      <div style="background:#0F172A;padding:32px 16px;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#F8FAFC;">
        <div style="max-width:520px;margin:0 auto;background:#1E293B;border:1px solid #334155;border-radius:16px;overflow:hidden;">
          <div style="background:#003C38;padding:24px;text-align:center;border-bottom:3px solid #FFB703;">
            <h1 style="margin:0;font-size:24px;color:#FFFFFF;letter-spacing:0.3px;">🎟️ Rifamatic</h1>
            <p style="margin:6px 0 0;font-size:13px;color:#CBD5E1;">Tu taller digital de rifas virtuales</p>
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
              <a href="${appUrl}" style="display:inline-block;background:#FFB703;color:#0F172A;text-decoration:none;font-weight:700;padding:12px 24px;border-radius:10px;font-size:15px;">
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

    // 3. Envía el correo con Resend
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

    // 4. Marca la bandera en user_metadata del usuario para no volver a enviarlo nunca
    const updateRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'PUT',
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        data: {
          welcome_email_sent: true,
          welcome_email_sent_at: new Date().toISOString()
        }
      })
    });

    if (!updateRes.ok) {
      const updateErr = await updateRes.text().catch(() => '');
      console.warn('Correo enviado, pero falló guardar welcome_email_sent:', updateRes.status, updateErr);
    }

    return res.status(200).json({ sent: true });
  } catch (err) {
    console.error('Error en /api/welcome-email:', err);
    return res.status(500).json({ sent: false, error: 'Error interno.' });
  }
}
