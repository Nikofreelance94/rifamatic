export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const webhookUrl = process.env.INVITE_WEBHOOK_URL;
  if (!webhookUrl) {
    return res.status(200).json({ emailed: false, reason: 'INVITE_WEBHOOK_URL no configurada' });
  }

  try {
    const { toEmail, inviterEmail, raffleTitle, appUrl } = req.body || {};
    if (!toEmail || !raffleTitle) {
      return res.status(400).json({ error: 'Faltan datos de invitación.' });
    }

    const r = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toEmail, inviterEmail, raffleTitle, appUrl })
    });

    return res.status(200).json({ emailed: r.ok });
  } catch (err) {
    return res.status(200).json({ emailed: false, reason: err.message });
  }
}
