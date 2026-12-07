export const DEFAULT_TEMPLATE_ID = 'master-9x16';

export const MASTER_PALETTE_DEFAULTS = {
  bg: '#E2C530',
  primary: '#003C38',
  secondary: '#FFFFFF',
  accent: '#10B981',
  text: '#FFFFFF',
  template_id: DEFAULT_TEMPLATE_ID,
  mark_mode: 'emoji',
  start_at_one: false,
  contact_text: '',
  custom_bg_url: null,
  grid_rect: null
};

export const TEMPLATES = {
  'master-9x16': {
    id: 'master-9x16',
    name: 'Montaje Maestro 9:16',
    width: 1080,
    height: 1920,
    fonts: {
      display: '"League Spartan", sans-serif',
      body: '"Roboto", sans-serif',
      preload: [
        '700 48px "League Spartan"',
        '800 120px "League Spartan"',
        '500 32px "Roboto"',
        '700 42px "Roboto"'
      ]
    },
    defaultPalette: {
      bg: '#E2C530',
      primary: '#003C38',
      secondary: '#FFFFFF',
      accent: '#10B981',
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
  }
};

export function getTemplateById(templateId) {
  return TEMPLATES[templateId] || TEMPLATES[DEFAULT_TEMPLATE_ID];
}

export function resolveRaffleDesign(raffle) {
  const raw = raffle?.palette || {};
  const template = getTemplateById(raw.template_id);
  return {
    template,
    palette: {
      ...MASTER_PALETTE_DEFAULTS,
      ...template.defaultPalette,
      ...raw
    }
  };
}
