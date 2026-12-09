export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(501).json({
      error: 'GEMINI_API_KEY no está configurada en Vercel.'
    });
  }

  try {
    const { imageBase64 } = req.body || {};
    if (typeof imageBase64 !== 'string' || imageBase64.length < 100) {
      return res.status(400).json({ error: 'Imagen base64 inválida o vacía.' });
    }
    if (imageBase64.length > 1600000) {
      return res.status(413).json({ error: 'La miniatura supera el tamaño permitido.' });
    }

    const model = process.env.GEMINI_TEXT_MODEL || 'gemini-3.5-flash-lite';

    const promptText = `
Analiza este afiche vertical (9:16) de una rifa virtual diseñado en Canva.
Tu tarea es localizar con máxima precisión la caja delimitadora exacta de la TABLA / GRILLA NUMÉRICA 10x10 (donde están los números del 00 al 99 o del 1 al 100) O, si la grilla todavía no tiene números, el recuadro central vacío reservado para colocar la tabla de números.

REGLAS CRÍTICAS DE PRECISIÓN:
- Si hay una tabla con celdas de números (00–99 o 1–100), ajusta box_2d EXACTAMENTE al borde exterior de las 10x10 celdas (NO incluyas el margen blanco exterior decorativo ni el texto de la fecha debajo de la tabla).
- Si hay un recuadro central vacío sin tabla interna, ajusta box_2d al interior limpio de ese recuadro.
- Si el afiche no tiene ninguna tabla ni recuadro central identificable, devuelve "found": false.

DEVUELVE EXCLUSIVAMENTE UN OBJETO JSON VÁLIDO con esta estructura exacta:
{
  "found": true,
  "has_numbers_drawn": true,
  "box_2d": [ymin, xmin, ymax, xmax]
}

Donde:
- "found": booleano (true si ubicaste la zona de grilla/recuadro, false si no existe).
- "has_numbers_drawn": booleano (true si ya se ven números impresos 00-99 o 1-100 dentro de esa zona; false si es un espacio vacío).
- "box_2d": arreglo de 4 números enteros en escala normalizada 0 a 1000 [ymin, xmin, ymax, xmax].
`.trim();

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: promptText },
                { inlineData: { mimeType: 'image/jpeg', data: imageBase64 } }
              ]
            }
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1
          }
        })
      }
    );

    const payload = await geminiRes.json();

    if (!geminiRes.ok) {
      const msg = payload?.error?.message || `Error en Gemini Vision (${geminiRes.status})`;
      return res.status(geminiRes.status === 429 ? 429 : 502).json({ error: msg });
    }

    const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return res.status(200).json({ found: false, has_numbers_drawn: false, box_2d: null });
    }

    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned);

    const validBox =
      Array.isArray(parsed?.box_2d) &&
      parsed.box_2d.length === 4 &&
      parsed.box_2d.every((n) => Number.isFinite(Number(n)));

    if (!parsed?.found || !validBox) {
      return res.status(200).json({
        found: false,
        has_numbers_drawn: Boolean(parsed?.has_numbers_drawn),
        box_2d: null
      });
    }

    const [ymin, xmin, ymax, xmax] = parsed.box_2d.map((n) => Math.max(0, Math.min(1000, Math.round(Number(n)))));
    if (ymax <= ymin + 80 || xmax <= xmin + 80) {
      return res.status(200).json({
        found: false,
        has_numbers_drawn: Boolean(parsed?.has_numbers_drawn),
        box_2d: null
      });
    }

    return res.status(200).json({
      found: true,
      has_numbers_drawn: Boolean(parsed?.has_numbers_drawn),
      box_2d: [ymin, xmin, ymax, xmax]
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Error interno en ai-detect-grid' });
  }
}