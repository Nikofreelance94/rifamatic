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

    // Usa el mismo modelo gratuito que ai-art-director.js
   const model = process.env.GEMINI_TEXT_MODEL || 'gemini-3.5-flash-lite';
    const bgHex = palette.bg || '#E2C530';
    const primaryHex = palette.primary || '#003C38';
    const secondaryHex = palette.secondary || '#FFFFFF';
    const accentHex = palette.accent || primaryHex;

    const themeDirection = customPrompt?.trim()
      ? `Tema e idea solicitada por el organizador: "${customPrompt.trim()}".`
      : `Tema inspirado en la rifa: "${title}" — Premio: "${prize_name}".`;

    const prompt = `
Eres un Ilustrador Vectorial Senior y Director de Arte para piezas publicitarias verticales 9:16 (1080x1920 px).
Tu misión es escribir el código completo de un archivo SVG artístico y profesional que sirva como FONDO TEMÁTICO de un afiche de rifa.

CONTEXTO VISUAL:
- ${themeDirection}
- Paleta armónica obligatoria:
  * Color base del fondo: ${bgHex}
  * Color principal de marca: ${primaryHex}
  * Color secundario / reflejos: ${secondaryHex}
  * Color de acento: ${accentHex}

REGLAS DE COMPOSICIÓN (LIENZO 1080x1920):
1. Base atmosférica (<defs>): Crea un degradado radial luminoso detrás de la zona superior (cx="50%" cy="24%") combinando tonos derivados de ${bgHex} y ${secondaryHex}, más un sutil viñeteado suave en las esquinas exteriores.
2. Zona superior (y: 0 a 500): Diseña una ambientación temática rica y cuidada hacia los costados y esquinas superiores (por ejemplo: rayos de luz suaves con opacidad baja, círculos bokeh con radialGradient, estrellas, guirnaldas, ondas orgánicas, hojas, destellos, confeti o formas geométricas elegantes acordes al tema). Deja un resplandor suave en el centro superior (x: 240..920, y: 170..520) donde irá la foto recortada del premio.
3. Zona central (y: 500 a 1495): Mantén esta área limpia, suave y de bajo ruido visual, porque encima irá la tarjeta blanca de 1000x1000 px.
4. Zona inferior (y: 1500 a 1920): Usa formas decorativas muy sutiles en los bordes exteriores (opacidad entre 0.08 y 0.22) sobre una base uniforme para que la descripción y el precio en color ${primaryHex} se lean con máxima claridad.
5. Usa entre 25 y 60 elementos SVG limpios (linearGradient, radialGradient, path, circle, ellipse, polygon, rect, g con opacity). Evita filtros pesados (feGaussianBlur complejos) para que renderice nítido y rápido en móviles.

PROHIBICIONES ESTRICTAS:
- NUNCA incluyas etiquetas <text>, <tspan>, letras, palabras, números ni precios.
- NUNCA incluyas <image>, enlaces externos http/https, <script>, <foreignObject> ni estilos externos.
- Responde ÚNICAMENTE con el código SVG válido empezando por <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920" width="1080" height="1920"> y terminando en </svg>, sin explicaciones ni bloques markdown.
`.trim();

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.85,
            maxOutputTokens: 8192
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
        error: 'Gemini no devolvió un SVG completo. Intenta generar nuevamente.'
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

/**
 * Limpia el SVG para evitar scripts, referencias externas que bloqueen Canvas (CORS)
 * y cualquier etiqueta de texto que ensucie el fondo.
 */
function sanitizeSvg(svgString) {
  let svg = svgString
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<text[\s\S]*?<\/text>/gi, '')
    .replace(/<tspan[\s\S]*?<\/tspan>/gi, '')
    .replace(/<image[\s\S]*?(?:\/>|<\/image>)/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*(?:"(?!#)[^"]*"|'(?!#)[^']*')/gi, '');

  // Asegura atributos obligatorios en la etiqueta raíz <svg> para rasterizar en Image()
  svg = svg.replace(/<svg\b([^>]*)>/i, (_match, attrs) => {
    let nextAttrs = attrs;
    if (!/xmlns=/i.test(nextAttrs)) {
      nextAttrs += ' xmlns="http://www.w3.org/2000/svg"';
    }
    if (!/viewBox=/i.test(nextAttrs)) {
      nextAttrs += ' viewBox="0 0 1080 1920"';
    }
    if (!/\bwidth=/i.test(nextAttrs)) {
      nextAttrs += ' width="1080"';
    }
    if (!/\bheight=/i.test(nextAttrs)) {
      nextAttrs += ' height="1920"';
    }
    return `<svg${nextAttrs}>`;
  });

  return svg.trim();
}
