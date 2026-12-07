const VALID_FONT_PRESETS = ['moderno', 'festivo', 'artesanal', 'impacto', 'elegante'];
const VALID_BG_STYLES = ['radial-soft', 'radial-bicolor', 'solid'];
const HEX_REGEX = /^#[0-9A-Fa-f]{6}$/;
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
      palette = {},
      logoThumbBase64 = null,
      prizeThumbBase64 = null
    } = req.body || {};

    const model = process.env.GEMINI_TEXT_MODEL || 'gemini-3.5-flash-lite';

    const promptText = `
Eres un Director de Arte Senior especializado en diseño publicitario para redes sociales (Estados de WhatsApp e Historias de Instagram 9:16, lienzo 1080x1920 px).
Tu trabajo es optimizar la dirección visual y editorial de una rifa virtual. NUNCA diseñes grillas ni números; el motor Canvas ya los renderiza.

DATOS ACTUALES DE LA RIFA:
- Título actual: "${title}"
- Descripción actual del premio: "${prize_name}"
- Valor boleta: "${ticket_price}"
- Lotería/Regla: "${lottery_info}"
- Paleta actual: ${JSON.stringify(palette)}
${logoThumbBase64 ? '- Se adjunta miniatura del LOGOTIPO de la marca.' : ''}
${prizeThumbBase64 ? '- Se adjunta miniatura de la FOTO DEL PREMIO.' : ''}

DEVUELVE EXCLUSIVAMENTE UN OBJETO JSON VÁLIDO con esta estructura exacta:
{
  "suggested_title": "string (título publicitario corto y atractivo en español, MÁXIMO 28 caracteres)",
  "suggested_prize_lines": "string (descripción limpia y persuasiva del premio separada por saltos de línea \\n, entre 3 y 6 líneas cortas de máx. 26 caracteres cada una para que no se trunque)",
  "palette": {
    "bg": "#RRGGBB (color base del fondo del afiche)",
    "primary": "#RRGGBB (color principal para título, franjas, descripción, precio y adornos; DEBE tener alto contraste >= 4.5:1 contra bg y contra texto)",
    "secondary": "#RRGGBB (tono de apoyo armónico para degradados)",
    "accent": "#RRGGBB (color vibrante de acento)",
    "text": "#RRGGBB (#FFFFFF o #0F172A para garantizar máximo contraste sobre las franjas primary)"
  },
  "font_preset": "uno exacto entre: moderno | festivo | artesanal | impacto | elegante",
  "bg_style": "uno exacto entre: radial-soft | radial-bicolor | solid",
  "cover_emoji": "1 solo emoji temático coherente con el premio o evento",
  "suggested_bg_prompt": "string en español (1 a 2 frases cortas describiendo un fondo temático ilustrado/fotográfico ideal para esta rifa, sin mencionar textos ni números)",
  "ai_overlay_paths": [
    "entre 4 y 8 cadenas SVG path 'd' cerradas (terminadas en Z) para el lienzo 1080x1920 px"
  ]
}

REGLAS ESPACIALES ESTRICTAS PARA ai_overlay_paths (MUY IMPORTANTE):
- Lienzo total: x de 0 a 1080, y de 0 a 1920.
- PROHIBIDO dibujar dentro del núcleo central: x entre 40 y 1040, y entre 498 y 1498.
- PROHIBIDO dibujar sobre las franjas de texto: y entre 1465 y 1525, y entre 1795 y 1855.
- PROHIBIDO tapar el logotipo (x: 16..226, y: 158..408) o la descripción izquierda (x: 50..595, y: 1530..1790).
- COLOCA todos los trazos únicamente en estas 3 zonas seguras:
  1. Esquina superior izquierda: x entre 20 y 220, y entre 20 y 150.
  2. Zona superior derecha: x entre 860 y 1060, y entre 80 y 440.
  3. Zona inferior derecha (alrededor del bloque de precio): x entre 590 y 1050, y entre 1535 y 1785.
- Crea siluetas vectoriales limpias, cerradas y acordes al tema (estrellas, destellos, chispas, hojas, monedas, confeti, corazones o formas orgánicas). Usa comandos M, L, C, Q, Z simples.
`.trim();

    const parts = [{ text: promptText }];

    if (typeof logoThumbBase64 === 'string' && logoThumbBase64.length > 20 && logoThumbBase64.length < 180000) {
      parts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: logoThumbBase64
        }
      });
    }

    if (typeof prizeThumbBase64 === 'string' && prizeThumbBase64.length > 20 && prizeThumbBase64.length < 180000) {
      parts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: prizeThumbBase64
        }
      });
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
            temperature: 0.7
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
      return res.status(502).json({ error: 'Gemini no devolvió contenido estructurado.' });
    }

    const cleanedText = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleanedText);
    const sanitized = sanitizeArtDirection(parsed, title, prize_name, palette);

    return res.status(200).json(sanitized);
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Error interno en ai-art-director' });
  }
}

function sanitizeArtDirection(raw, fallbackTitle, fallbackPrize, fallbackPalette) {
  const safeTitle = String(raw?.suggested_title || fallbackTitle || 'Gran Rifa')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 28);

  let rawPrizeLines = raw?.suggested_prize_lines;
  if (Array.isArray(rawPrizeLines)) {
    rawPrizeLines = rawPrizeLines.join('\n');
  }
  const safePrizeLines = String(rawPrizeLines || fallbackPrize || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 6)
    .join('\n');

  const p = raw?.palette || {};
  const fb = fallbackPalette || {};
  const safePalette = {
    bg: isHex(p.bg) ? p.bg.toUpperCase() : (isHex(fb.bg) ? fb.bg : '#E2C530'),
    primary: isHex(p.primary) ? p.primary.toUpperCase() : (isHex(fb.primary) ? fb.primary : '#003C38'),
    secondary: isHex(p.secondary) ? p.secondary.toUpperCase() : (isHex(fb.secondary) ? fb.secondary : '#FFFFFF'),
    accent: isHex(p.accent) ? p.accent.toUpperCase() : (isHex(fb.accent) ? fb.accent : '#10B981'),
    text: isHex(p.text) ? p.text.toUpperCase() : '#FFFFFF'
  };

  const fontPreset = VALID_FONT_PRESETS.includes(raw?.font_preset) ? raw.font_preset : 'moderno';
  const bgStyle = VALID_BG_STYLES.includes(raw?.bg_style) ? raw.bg_style : 'radial-soft';

  const rawEmoji = String(raw?.cover_emoji || '🎟️').trim();
  const safeEmoji = Array.from(rawEmoji).slice(0, 2).join('') || '🎟️';

  const safeBgPrompt = String(raw?.suggested_bg_prompt || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);

  const safePaths = Array.isArray(raw?.ai_overlay_paths)
    ? raw.ai_overlay_paths
        .filter((d) => typeof d === 'string' && SAFE_SVG_PATH_REGEX.test(d.trim()))
        .map((d) => d.trim())
        .slice(0, 8)
    : [];

  return {
    suggested_title: safeTitle,
    suggested_prize_lines: safePrizeLines,
    palette: safePalette,
    font_preset: fontPreset,
    bg_style: bgStyle,
    cover_emoji: safeEmoji,
    suggested_bg_prompt: safeBgPrompt,
    ai_overlay_paths: safePaths
  };
}

function isHex(val) {
  return typeof val === 'string' && HEX_REGEX.test(val.trim());
}
