const FONT_STYLES = {
  moderno: 'moderno, limpio, geométrico y contemporáneo',
  festivo: 'festivo, cálido, navideño o celebratorio con brillos y guirnaldas suaves',
  artesanal: 'artesanal, orgánico, tierno y amigable con formas suaves',
  impacto: 'audaz, dinámico, deportivo o tecnológico con líneas de energía y destellos',
  elegante: 'sofisticado, editorial, minimalista de lujo con halos sutiles y arcos finos'
};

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
      ticket_price = 0,
      lottery_info = '',
      phone_country = '+57',
      font_preset = 'moderno',
      palette = {},
      logoThumbBase64 = null,
      prizeThumbBase64 = null
    } = req.body || {};

    const model = process.env.GEMINI_TEXT_MODEL || 'gemini-3.5-flash-lite';
    const bgHex = palette.bg || '#E2C530';
    const primaryHex = palette.primary || '#003C38';
    const secondaryHex = palette.secondary || '#FFFFFF';
    const accentHex = palette.accent || primaryHex;
    const styleMood = FONT_STYLES[font_preset] || FONT_STYLES.moderno;

    const promptText = `
Eres un Ilustrador Vectorial Senior y Director de Arte para piezas publicitarias verticales 9:16 (1080x1920 px).
Tu misión es escribir el código completo de un archivo SVG artístico y profesional que sirva como FONDO TEMÁTICO de esta rifa.

PLANTILLA DE CONTEXTO (RESPETA SIEMPRE ESTA IDENTIDAD):
- Título de la rifa: "${title}"
- Premio: "${prize_name}"
- Valor boleta: "${ticket_price}" (Región: ${phone_country})
- Lotería / Regla: "${lottery_info}"
- Estilo visual dictado por la tipografía elegida (${font_preset}): ${styleMood}
- Paleta personalizada obligatoria (NO la cambies por otros colores ajenos):
  * Color base del fondo: ${bgHex}
  * Color principal de marca: ${primaryHex}
  * Color secundario / reflejos: ${secondaryHex}
  * Color de acento: ${accentHex}
${logoThumbBase64 ? '- Se adjunta miniatura del LOGOTIPO para armonizar con su estética.' : ''}
${prizeThumbBase64 ? '- Se adjunta miniatura del PREMIO para inspirar motivos temáticos.' : ''}

REGLAS DE COMPOSICIÓN (LIENZO 1080x1920):
1. Base atmosférica (<defs>): Degradado radial luminoso detrás del premio (cx="50%" cy="24%") combinando variaciones suaves de ${bgHex} y ${secondaryHex}, con viñeteado suave en bordes exteriores.
2. Zona superior (y: 0 a 500): Ambientación temática coherente con "${title}" y el estilo "${styleMood}" hacia los bordes y esquinas superiores (rayos de luz suaves de baja opacidad, bokeh con radialGradient, destellos, hojas, confeti, arcos o formas orgánicas). Deja un halo luminoso limpio en x: 240..920, y: 170..520 donde va el recorte del premio.
3. Zona central (y: 500 a 1495): Área limpia y tranquila porque encima irá la tarjeta blanca de 1000x1000 px.
4. Zona inferior (y: 1500 a 1920): Superficie muy uniforme armonizada con ${bgHex} y adornos sutiles en bordes externos (opacidad 0.08–0.18) para que la descripción y el precio en ${primaryHex} sean 100% legibles.
5. Usa entre 25 y 60 elementos SVG limpios (linearGradient, radialGradient, path, circle, ellipse, polygon, rect, g). Evita filtros pesados (feGaussianBlur).

PROHIBICIONES ESTRICTAS:
- NUNCA incluyas <text>, <tspan>, letras, palabras, números ni precios.
- NUNCA incluyas <image>, enlaces externos http/https, <script>, <foreignObject> ni estilos externos.
- Responde ÚNICAMENTE con el código SVG válido empezando por <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920" width="1080" height="1920"> y terminando en </svg>, sin explicaciones ni bloques markdown.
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
            temperature: 0.82,
            maxOutputTokens: 4096
          }
        })
      }
    );

    const payload = await geminiRes.json();

    if (!geminiRes.ok) {
      const msg = payload?.error?.message || `Error en Gemini (${geminiRes.status})`;
      return res.status(geminiRes.status === 429 ? 429 : 502).json({ error: msg });
    }

    const rawText = (payload?.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('\n')
      .trim();

    const svgMatch = rawText.match(/<svg[\s\S]*?<\/svg>/i);
    if (!svgMatch) {
      return res.status(502).json({
        error: 'Gemini no devolvió un SVG completo.'
      });
    }

    const cleanSvg = sanitizeSvg(svgMatch[0]);
    const base64Svg = Buffer.from(cleanSvg, 'utf-8').toString('base64');

    return res.status(200).json({
      mimeType: 'image/svg+xml',
      data: base64Svg
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Error interno en ai-generate-bg' });
  }
}

function sanitizeSvg(svgString) {
  let svg = svgString
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<text[\s\S]*?<\/text>/gi, '')
    .replace(/<tspan[\s\S]*?<\/tspan>/gi, '')
    .replace(/<image[\s\S]*?(?:\/>|<\/image>)/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*(?:"(?!#)[^"]*"|'(?!#)[^']*')/gi, '');

  svg = svg.replace(/<svg\b([^>]*)>/i, (_match, attrs) => {
    let nextAttrs = attrs;
    if (!/xmlns=/i.test(nextAttrs)) nextAttrs += ' xmlns="http://www.w3.org/2000/svg"';
    if (!/viewBox=/i.test(nextAttrs)) nextAttrs += ' viewBox="0 0 1080 1920"';
    if (!/\bwidth=/i.test(nextAttrs)) nextAttrs += ' width="1080"';
    if (!/\bheight=/i.test(nextAttrs)) nextAttrs += ' height="1920"';
    return `<svg${nextAttrs}>`;
  });

  return svg.trim();
}
