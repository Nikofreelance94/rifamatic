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
      title = 'Rifa especial',
      prize_name = '',
      customPrompt = '',
      palette = {}
    } = req.body || {};

    const model = process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image';
    const bgHex = palette.bg || '#E2C530';
    const primaryHex = palette.primary || '#003C38';
    const secondaryHex = palette.secondary || '#FFFFFF';

    const themeDirection = customPrompt?.trim()
      ? `Theme and mood requested by user: "${customPrompt.trim()}".`
      : `Theme inspired by this raffle: "${title}" — prize: "${prize_name}".`;

    const prompt = `
Create a vertical 9:16 editorial promotional poster background illustration/texture.
${themeDirection}

COLOR HARMONY:
- Dominant base backdrop tone: ${bgHex}.
- Secondary atmospheric accents and shadows: ${secondaryHex} and subtle hints of ${primaryHex}.

COMPOSITION RULES (CRITICAL):
- Top 25% of canvas: vibrant, charming thematic decorative framing, light rays, bokeh, or festive motifs near the outer top-left and top-right corners to frame a product cutout placed in the upper center.
- Middle 52% of canvas (center square zone): VERY CLEAN, soft, smooth gradient or minimal calm texture with almost zero visual noise, because a white content card will sit directly on top of this area.
- Bottom 23% of canvas: clean, soft, low-contrast uniform surface harmonized with ${bgHex} so dark/high-contrast typography (${primaryHex}) placed over the bottom zone remains effortless to read.
- Professional graphic design finish, crisp lighting, cohesive commercial aesthetic.

STRICT PROHIBITIONS:
- ABSOLUTELY NO text, NO letters, NO words, NO numbers, NO prices, NO currency symbols.
- NO logos, NO badges, NO grids, NO tables, NO raffle tickets with numbers, NO watermarks, NO borders with writing.
- Do NOT draw the prize object itself in the middle; generate ONLY the scenic/decorative background.
`.trim();

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            responseModalities: ['IMAGE'],
            imageConfig: {
              aspectRatio: '9:16'
            }
          }
        })
      }
    );

    const payload = await geminiRes.json();

    if (!geminiRes.ok) {
      const msg = payload?.error?.message || `Error generando imagen (${geminiRes.status})`;
      return res.status(geminiRes.status === 429 ? 429 : 502).json({ error: msg });
    }

    const parts = payload?.candidates?.[0]?.content?.parts || [];
    const imgPart = parts.find((p) => p.inlineData?.data || p.inline_data?.data);
    const inline = imgPart?.inlineData || imgPart?.inline_data;

    if (!inline?.data) {
      return res.status(502).json({
        error: 'El modelo no devolvió una imagen. Intenta reformular la idea del fondo sin marcas registradas.'
      });
    }

    return res.status(200).json({
      mimeType: inline.mimeType || inline.mime_type || 'image/png',
      data: inline.data
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Error interno en ai-generate-bg' });
  }
}