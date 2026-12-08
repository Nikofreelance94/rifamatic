const FONT_MOODS = {
  moderno: 'Emprendimiento / Moderno (League Spartan + Roboto — geométrico y limpio)',
  festivo: 'Navidad / Celebración (Pacifico + Montserrat — cálido, festivo y alegre)',
  artesanal: 'Artesanal / Infantil / Mascotas (Fredoka + Quicksand — orgánico y amigable)',
  impacto: 'Dinero / Tecnología / Motos (Lilita One + Montserrat — audaz y enérgico)',
  elegante: 'Gala / Belleza / Joyería (Playfair Display + Lato — sofisticado y editorial)'
};

const SAFE_SVG_PATH_REGEX = /^[Mm][MmLlHhVvCcSsQqTtAaZz0-9.,\s+-]{8,650}$/;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(501).json({
      error: 'GEMINI_API_KEY no está configurada en las variables de entorno de Vercel.'
    });
  }

  try {
    const {
      title = '',
      prize_name = '',
      ticket_price = 0,
      lottery_info = '',
      phone_country = '+57',
      font_preset = 'moderno',
      palette = {},
      logoThumbBase64 = null,
      prizeThumbBase64 = null
    } = req.body || {};

    const model = process.env.GEMINI_TEXT_MODEL || 'gemini-3.5-flash-lite';
    const fontContext = FONT_MOODS[font_preset] || FONT_MOODS.moderno;

    const promptText = `
Eres un Director de Arte Senior especializado en afiches publicitarios 9:16 (1080x1920 px) para WhatsApp e Instagram.
Tu función es crear adornos vectoriales temáticos (Path2D) y distribuir limpiamente la descripción del premio en 6 renglones equilibrados.
NUNCA diseñes grillas ni números; el motor Canvas ya los renderiza.

DATOS DE LA RIFA:
- Título: "${title}"
- Descripción del premio (ya escrita por el organizador): "${prize_name}"
- Valor boleta: "${ticket_price}" (País: ${phone_country})
- Lotería/Regla: "${lottery_info}"
- Tipografía elegida por el organizador (RESPETAR): ${font_preset} — ${fontContext}
- Paleta personalizada elegida por el organizador (RESPETAR): ${JSON.stringify({
      bg: palette.bg,
      primary: palette.primary,
      secondary: palette.secondary,
      accent: palette.accent,
      text: palette.text
    })}
${logoThumbBase64 ? '- Se adjunta miniatura del LOGOTIPO de la marca.' : ''}
${prizeThumbBase64 ? '- Se adjunta miniatura de la FOTO DEL PREMIO.' : ''}

DEVUELVE EXCLUSIVAMENTE UN OBJETO JSON VÁLIDO con esta estructura exacta:
{
  "suggested_prize_lines": "string (toma la descripción del premio, mantén su información exacta y su longitud entre 100 y 120 caracteres contando espacios, distribuida en 6 renglones equilibrados separados por \\n de ~16 a 22 caracteres por renglón, sin cortar palabras)",
  "ai_overlay_paths": [
    "entre 4 y 8 cadenas SVG path 'd' cerradas (terminadas en Z) diseñadas para el lienzo 1080x1920 px"
  ]
}

REGLAS ESTRICTAS PARA ai_overlay_paths:
- Deben armonizar con el estilo de la tipografía "${font_preset}" y la temática del premio/logo (estrellas, destellos, chispas, hojas, monedas, confeti, corazones, lazos o formas orgánicas limpias).
- Lienzo total: x de 0 a 1080, y de 0 a 1920.
- PROHIBIDO dibujar dentro del núcleo central: x entre 40 y 1040, y entre 498 y 1498.
- PROHIBIDO dibujar sobre las franjas de texto: y entre 1465 y 1525, y entre 1795 y 1855.
- PROHIBIDO tapar el logotipo (x: 16..226, y: 158..408) o la descripción izquierda (x: 50..595, y: 1530..1790).
- COLOCA todos los trazos únicamente en estas 3 zonas seguras:
  1. Esquina superior izquierda: x entre 20 y 220, y entre 20 y 150.
  2. Zona superior derecha: x entre 860 y 1060, y entre 80 y 440.
  3. Zona inferior derecha (alrededor del precio): x entre 590 y 1050, y entre 1535 y 1785.
- Usa únicamente comandos SVG simples M, L, C, Q, Z.
`.trim();

    const parts = [{ text: promptText }];

    if (typeof logoThumbBase64 === 'string' && logoThumbBase64.length > 20 && logoThumbBase64.length < 180000) {
      parts.push({ inlineData: { mimeType: 'image/jpeg', data: logoThumbBase64 } });
    }

    if (typeof prizeThumbBase64 === 'string' && prizeThumbBase64.length > 20 && prizeThumbBase64.length < 180000) {
      parts.push({ inlineData: { mimeType: 'image/jpeg', data: prizeThumbBase64 } });
    }

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.65
          }
        })
      }
    );

    const payload = await geminiRes.json();

    if (!geminiRes.ok) {
      const msg = payload?.error?.message || `Error Gemini (${geminiRes.status})`;
      return res.status(geminiRes.status === 429 ? 429 : 502).json({ error: msg });
    }

    const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return res.status(502).json({ error: 'Gemini no devolvió JSON estructurado.' });
    }

    const cleanedText = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleanedText);

    // Valida que la descripción devuelta respete 100-120 caracteres; si no, conserva el original
    let rawLines = Array.isArray(parsed?.suggested_prize_lines)
      ? parsed.suggested_prize_lines.join('\n')
      : String(parsed?.suggested_prize_lines || '');

    const normalizedLines = rawLines
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 6)
      .join('\n');

    const flatLength = normalizedLines.replace(/\n/g, ' ').length;
    const safePrizeLines = flatLength >= 96 && flatLength <= 122 ? normalizedLines : prize_name;

    const safePaths = Array.isArray(parsed?.ai_overlay_paths)
      ? parsed.ai_overlay_paths
          .filter((d) => typeof d === 'string' && SAFE_SVG_PATH_REGEX.test(d.trim()))
          .map((d) => d.trim())
          .slice(0, 8)
      : [];

    return res.status(200).json({
      suggested_prize_lines: safePrizeLines,
      ai_overlay_paths: safePaths
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Error interno en ai-art-director' });
  }
}
