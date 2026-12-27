const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const rateBuckets = new Map();

export function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return { url, serviceKey };
}

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function escapeHtml(str = '') {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[m]));
}

/**
 * Verifica el JWT del usuario contra Supabase Auth usando la Service Role Key del servidor.
 * Responde 401 automáticamente si falta o es inválido.
 */
export async function requireAuth(req, res) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!token) {
    res.status(401).json({ error: 'Autenticación requerida.' });
    return null;
  }

  const { url, serviceKey } = getSupabaseConfig();
  if (!url || !serviceKey) {
    res.status(500).json({ error: 'Configuración de servidor incompleta.' });
    return null;
  }

  try {
    const userRes = await fetch(`${url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${token}`
      }
    });

    if (!userRes.ok) {
      res.status(401).json({ error: 'Sesión inválida o expirada.' });
      return null;
    }

    const user = await userRes.json();
    if (!user?.id || !user?.email) {
      res.status(401).json({ error: 'Usuario no válido.' });
      return null;
    }

    return { user, token };
  } catch (err) {
    console.error('Error validando JWT en requireAuth:', err);
    res.status(500).json({ error: 'No se pudo verificar la sesión.' });
    return null;
  }
}

/**
 * Actualiza app_metadata exclusivamente desde el servidor (equivale a supabaseAdmin.auth.admin.updateUserById).
 */
export async function updateUserAppMetadata(userId, existingAppMetadata = {}, patch = {}) {
  const { url, serviceKey } = getSupabaseConfig();
  const res = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PUT',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      app_metadata: {
        ...existingAppMetadata,
        ...patch
      }
    })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Admin updateUserById falló (${res.status}): ${errText}`);
  }
  return res.json();
}

/**
 * Verifica en PostgreSQL que la rifa existe y pertenece a userId.
 */
export async function getOwnedRaffle(raffleId, userId) {
  if (!isValidUuid(raffleId)) return null;
  const { url, serviceKey } = getSupabaseConfig();

  const res = await fetch(
    `${url}/rest/v1/raffles?id=eq.${encodeURIComponent(raffleId)}&select=id,user_id,title&limit=1`,
    {
      method: 'GET',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`
      }
    }
  );

  if (!res.ok) return null;
  const rows = await res.json();
  const raffle = Array.isArray(rows) ? rows[0] : null;
  if (!raffle || raffle.user_id !== userId) return null;
  return raffle;
}

/**
 * Rate limiter básico por ventana deslizante en memoria (por instancia serverless y user.id).
 */
export function enforceRateLimit(req, res, { key, max = 12, windowMs = 60_000 }) {
  const now = Date.now();
  const entry = rateBuckets.get(key) || [];
  const recent = entry.filter((ts) => now - ts < windowMs);

  if (recent.length >= max) {
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - recent[0])) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error: `Demasiadas solicitudes. Intenta de nuevo en ${retryAfterSec} segundos.`
    });
    return false;
  }

  recent.push(now);
  rateBuckets.set(key, recent);

  if (rateBuckets.size > 500) {
    for (const [k, timestamps] of rateBuckets.entries()) {
      if (!timestamps.some((ts) => now - ts < windowMs)) rateBuckets.delete(k);
    }
  }
  return true;
}
