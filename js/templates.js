/**
 * RIFAMATIC — Plantillas, Presets Tipográficos, Países y Defaults (Fase 12)
 */

export const DEFAULT_TEMPLATE_ID = 'maestra-illustrator';

export const DEFAULT_GRID_RECT = {
  x: 40,
  y: 498,
  w: 1000,
  h: 1000
};

export const PHONE_COUNTRIES = [
  { code: '+57', label: '🇨🇴 Colombia (+57)' },
  { code: '+52', label: '🇲🇽 México (+52)' },
  { code: '+51', label: '🇵🇪 Perú (+51)' },
  { code: '+56', label: '🇨🇱 Chile (+56)' },
  { code: '+54', label: '🇦🇷 Argentina (+54)' },
  { code: '+593', label: '🇪🇨 Ecuador (+593)' },
  { code: '+58', label: '🇻🇪 Venezuela (+58)' },
  { code: '+507', label: '🇵🇦 Panamá (+507)' },
  { code: '+506', label: '🇨🇷 Costa Rica (+506)' },
  { code: '+34', label: '🇪🇸 España (+34)' },
  { code: '+1', label: '🇺🇸 EE. UU. / Canadá (+1)' }
];

export const FONT_PRESETS = {
  moderno: {
    id: 'moderno',
    label: 'Emprendimiento / Moderno (League Spartan + Roboto)',
    mood: 'moderno, limpio, comercial y geométrico',
    displayFamily: '"League Spartan", sans-serif',
    displayWeight: 800,
    bodyFamily: '"Roboto", sans-serif',
    bodyWeight: 700,
    googleFontsUrl: 'https://fonts.googleapis.com/css2?family=League+Spartan:wght@700;800&family=Roboto:wght@500;700&display=swap',
    preload: [
      '700 48px "League Spartan"',
      '800 120px "League Spartan"',
      '500 32px "Roboto"',
      '700 42px "Roboto"'
    ]
  },
  festivo: {
    id: 'festivo',
    label: 'Navidad / Celebración (Pacifico + Montserrat)',
    mood: 'festivo, cálido, alegre y celebratorio',
    displayFamily: '"Pacifico", cursive',
    displayWeight: 400,
    bodyFamily: '"Montserrat", sans-serif',
    bodyWeight: 700,
    googleFontsUrl: 'https://fonts.googleapis.com/css2?family=Montserrat:wght@600;800&family=Pacifico&display=swap',
    preload: [
      '400 110px "Pacifico"',
      '600 36px "Montserrat"',
      '800 42px "Montserrat"'
    ]
  },
  artesanal: {
    id: 'artesanal',
    label: 'Artesanal / Infantil / Mascotas (Fredoka + Quicksand)',
    mood: 'artesanal, amigable, orgánico y tierno',
    displayFamily: '"Fredoka", sans-serif',
    displayWeight: 700,
    bodyFamily: '"Quicksand", sans-serif',
    bodyWeight: 700,
    googleFontsUrl: 'https://fonts.googleapis.com/css2?family=Fredoka:wght@600;700&family=Quicksand:wght@600;700&display=swap',
    preload: [
      '600 48px "Fredoka"',
      '700 110px "Fredoka"',
      '600 34px "Quicksand"',
      '700 42px "Quicksand"'
    ]
  },
  impacto: {
    id: 'impacto',
    label: 'Dinero / Tecnología / Motos (Lilita One + Montserrat)',
    mood: 'dinámico, audaz, energético y de alto impacto',
    displayFamily: '"Lilita One", sans-serif',
    displayWeight: 400,
    bodyFamily: '"Montserrat", sans-serif',
    bodyWeight: 800,
    googleFontsUrl: 'https://fonts.googleapis.com/css2?family=Lilita+One&family=Montserrat:wght@600;800&display=swap',
    preload: [
      '400 115px "Lilita One"',
      '600 34px "Montserrat"',
      '800 42px "Montserrat"'
    ]
  },
  elegante: {
    id: 'elegante',
    label: 'Gala / Belleza / Joyería (Playfair Display + Lato)',
    mood: 'sofisticado, elegante, editorial y refinado',
    displayFamily: '"Playfair Display", serif',
    displayWeight: 700,
    bodyFamily: '"Lato", sans-serif',
    bodyWeight: 700,
    googleFontsUrl: 'https://fonts.googleapis.com/css2?family=Lato:wght@700&family=Playfair+Display:wght@700&display=swap',
    preload: [
      '700 110px "Playfair Display"',
      '700 42px "Lato"'
    ]
  }
};

export const BG_STYLES = {
  'ai-image': 'Fondo temático IA automático (Recomendado)',
  'radial-soft': 'Degradado circular suave',
  'radial-bicolor': 'Degradado circular bicolor (Fondo → Secundario)',
  solid: 'Fondo sólido plano'
};

export const OVERLAY_MODES = {
  ai: 'Adornos temáticos IA (Automático)',
  default: 'Originales del montaje (Illustrator)',
  none: 'Sin adornos vectoriales'
};

export const MASTER_PALETTE_DEFAULTS = {
  bg: '#E2C530',
  primary: '#003C38',
  secondary: '#FFFFFF',
  accent: '#003C38',
  text: '#FFFFFF',
  template_id: DEFAULT_TEMPLATE_ID,
  design_mode: 'ai-studio',
  mark_mode: 'emoji',
  start_at_one: false,
  font_preset: 'moderno',
  bg_style: 'ai-image',
  overlay_mode: 'ai',
  ai_overlay_paths: [],
  ai_bg_url: null,
  ai_bg_generations: 0,
  phone_country: '+57',
  custom_bg_url: null,
  canva_transparent_free_cells: false,
  grid_rect: { ...DEFAULT_GRID_RECT }
};

const MASTER_TEMPLATE_SPEC = {
  id: DEFAULT_TEMPLATE_ID,
  name: 'Montaje Maestro 9:16',
  width: 1080,
  height: 1920,
  defaultPalette: {
    bg: '#E2C530',
    primary: '#003C38',
    secondary: '#FFFFFF',
    accent: '#003C38',
    text: '#FFFFFF'
  },
  core: {
    card: { x: 40, y: 498, w: 1000, h: 1000, radius: 28, fill: '#FFFFFF' },
    safe: { x: 85, y: 546, w: 910, h: 910 }
  },
  frame: {
    prizeBox: { x: 244, y: 175, w: 673, h: 364 },
    logoBox: { x: 16, y: 158, w: 210, h: 250 },
    title: {
      x: 225,
      y: 158,
      maxWidth: 810,
      maxFontSize: 120,
      minFontSize: 44,
      strokeColor: '#FFFFFF',
      strokeWidth: 12
    },
    dateBar: {
      x: 0,
      y: 1469,
      w: 1080,
      h: 52,
      maxWidth: 1020,
      maxFontSize: 42,
      minFontSize: 22,
      textColor: '#FFFFFF'
    },
    description: {
      x: 62,
      y: 1538,
      maxWidth: 530,
      fontSize: 38,
      minFontSize: 28,
      lineHeight: 42,
      maxLines: 6
    },
    price: {
      x: 1020,
      valueY: 1672,
      maxWidth: 410,
      maxFontSize: 80,
      minFontSize: 38,
      subtitleY: 1738,
      subtitleSize: 72,
      subtitleText: 'el número'
    },
    contactBar: {
      x: 0,
      y: 1800,
      w: 1080,
      h: 48,
      maxWidth: 1020,
      maxFontSize: 30,
      minFontSize: 18,
      textColor: '#FFFFFF',
      prefix: 'Contacto/Pagos: '
    }
  },
  overlayPaths: [
    'M181.31,122.51c34.49-30.13,25.64-27.42,10.51-23.25C179.89,102.56,154.45,119.59,181.31,122.51z',
    'M207.63,75.09c2.69-1.89,1.79-3.66-0.82-4.29C157.53,56.62,146.83,94.9,207.63,75.09z',
    'M179.65,44.75c35.12,14.91,31.84,7.04,2.94-15.19C166.14,20.89,172.35,40.28,179.65,44.75z',
    'M728.05,1639.22c-23.33-16.24-54.88,11.31-70.32-5.54C623.25,1596.08,703.4,1586.57,728.05,1639.22z',
    'M723.05,1620.98c-5.22-20.09-33.5-14.32-34.35-31.68C686.82,1550.57,732.74,1576.14,723.05,1620.98z',
    'M949.47,259.69c105.67-42.9,178.48,96.46,61.53,98.05c-48.07,0.65-82.35-60.71-134.47-50.27C886.43,282.37,936.2,263.02,949.47,259.69z',
    'M864.38,272.21c30.42-16.29,30.87-60.23,50.88-86.54C985.28,93.59,1023.79,272.88,864.38,272.21z'
  ]
};

export const TEMPLATES = {
  'maestra-illustrator': MASTER_TEMPLATE_SPEC,
  'master-9x16': MASTER_TEMPLATE_SPEC
};

const loadedFontPresets = new Map();

export function getTemplateById(templateId) {
  return TEMPLATES[templateId] || TEMPLATES[DEFAULT_TEMPLATE_ID];
}

export function getFontPreset(presetId) {
  return FONT_PRESETS[presetId] || FONT_PRESETS.moderno;
}

export function normalizeGridRect(rect) {
  const r = rect && typeof rect === 'object' ? rect : {};
  const w = clampInt(r.w, 300, 1080, DEFAULT_GRID_RECT.w);
  const h = clampInt(r.h, 300, 1500, DEFAULT_GRID_RECT.h);
  const x = clampInt(r.x, 0, Math.max(0, 1080 - w), DEFAULT_GRID_RECT.x);
  const y = clampInt(r.y, 0, Math.max(0, 1920 - h), DEFAULT_GRID_RECT.y);
  return { x, y, w, h };
}

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function loadFontPreset(presetId) {
  const preset = getFontPreset(presetId);
  if (loadedFontPresets.has(preset.id)) {
    return loadedFontPresets.get(preset.id);
  }

  const loadPromise = (async () => {
    const existing = document.querySelector(`link[data-font-preset="${preset.id}"]`);
    if (!existing) {
      await new Promise((resolve) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = preset.googleFontsUrl;
        link.dataset.fontPreset = preset.id;
        link.onload = resolve;
        link.onerror = resolve;
        document.head.appendChild(link);
        setTimeout(resolve, 2500);
      });
    }

    if (document.fonts) {
      await Promise.allSettled(
        (preset.preload || []).map((descriptor) => document.fonts.load(descriptor))
      );
      await document.fonts.ready;
    }

    return preset;
  })();

  loadedFontPresets.set(preset.id, loadPromise);
  return loadPromise;
}

export function resolveRaffleDesign(raffle) {
  const raw = raffle?.palette || {};
  const template = getTemplateById(raw.template_id);
  const palette = {
    ...MASTER_PALETTE_DEFAULTS,
    ...template.defaultPalette,
    ...raw,
    start_at_one: false,
    design_mode: raw.design_mode === 'canva-custom' ? 'canva-custom' : 'ai-studio',
    grid_rect: normalizeGridRect(raw.grid_rect)
  };
  const fontPreset = getFontPreset(palette.font_preset);

  return {
    template,
    palette,
    fontPreset
  };
}
