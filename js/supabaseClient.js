import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

// Reemplaza estos dos valores con los de tu proyecto en Supabase -> Project Settings -> API
export const SUPABASE_URL = 'https://svmlroasxfsqduytbmvc.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_W3AwtgOQiYADN6D5K75QbQ_lfWRMX_m';
export const STORAGE_BUCKET = 'raffle-assets';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 3800);
}

export function formatCurrency(value) {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0
  }).format(Number(value) || 0);
}

export function formatDrawDate(isoDate) {
  if (!isoDate) return 'Sin fecha';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return 'Sin fecha';

  return date.toLocaleDateString('es-CO', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  });
}
