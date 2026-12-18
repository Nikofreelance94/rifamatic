import { showToast } from './supabaseClient.js';
import { mountLottie } from './branding.js';

// Actualiza aquí tus datos reales
const SUPPORT_CONFIG = {
  brebKey: 'dav_nick@hotmail.com',
  paypalUrl: 'https://www.paypal.me/nikofreelance'
};

const NUDGE_STORAGE_KEY = 'rifamatic_coffee_nudge_shown';

let coffeeIntroAnim = null;
let coffeeIntroLoading = false;
let nudgeTimer = null;
let initialized = false;

export function initSupportModule() {
  if (initialized) return;
  initialized = true;

  const modal = document.getElementById('coffee-modal');
  const openBtn = document.getElementById('btn-open-coffee');
  const closeBtn = document.getElementById('btn-close-coffee');
  const closeX = document.getElementById('btn-close-coffee-x');
  const brebKeyEl = document.getElementById('breb-key-text');
  const copyBrebBtn = document.getElementById('btn-copy-breb');
  const paypalLink = document.getElementById('btn-paypal-link');

  const nudgeBtn = document.getElementById('btn-nudge-coffee');
  const nudgeDismiss = document.getElementById('btn-nudge-dismiss');

  if (brebKeyEl) brebKeyEl.textContent = SUPPORT_CONFIG.brebKey;
  if (paypalLink) paypalLink.href = SUPPORT_CONFIG.paypalUrl;

  openBtn?.addEventListener('click', openCoffeeModal);
  closeBtn?.addEventListener('click', closeCoffeeModal);
  closeX?.addEventListener('click', closeCoffeeModal);

  // Cerrar al hacer clic fuera de la tarjeta o con Escape
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeCoffeeModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) {
      closeCoffeeModal();
    }
  });

  // Copia en 1 clic de la llave Bre-B
  copyBrebBtn?.addEventListener('click', async () => {
    const key = SUPPORT_CONFIG.brebKey;
    try {
      await navigator.clipboard.writeText(key);
    } catch {
      const temp = document.createElement('textarea');
      temp.value = key;
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      temp.remove();
    }

    copyBrebBtn.textContent = '¡Copiada ✓!';
    showToast(`Llave Bre-B copiada: ${key}`);
    setTimeout(() => {
      copyBrebBtn.textContent = 'Copiar llave';
    }, 2200);
  });

  // Acciones del aviso de satisfacción
  nudgeBtn?.addEventListener('click', () => {
    hideCoffeeNudge();
    openCoffeeModal();
  });

  nudgeDismiss?.addEventListener('click', hideCoffeeNudge);
}

export async function openCoffeeModal() {
  const modal = document.getElementById('coffee-modal');
  if (!modal) return;

  hideCoffeeNudge();
  modal.classList.remove('hidden');
  await playCoffeeIntro();
}

export function closeCoffeeModal() {
  const modal = document.getElementById('coffee-modal');
  if (!modal) return;
  modal.classList.add('hidden');
  coffeeIntroAnim?.pause?.();
}

async function playCoffeeIntro() {
  const container = document.getElementById('coffee-intro-lottie');
  const fallback = document.getElementById('coffee-logo-fallback');
  if (!container || coffeeIntroLoading) return;

  if (coffeeIntroAnim) {
    fallback?.classList.add('hidden');
    container.classList.remove('hidden');
    coffeeIntroAnim.resize();
    requestAnimationFrame(() => coffeeIntroAnim.goToAndPlay(0, true));
    return;
  }

  coffeeIntroLoading = true;
  try {
    coffeeIntroAnim = await mountLottie('coffee-intro-lottie', './assets/isologo-intro.json', {
      loop: false,
      autoplay: true,
      fallbackImgId: 'coffee-logo-fallback'
    });
  } finally {
    coffeeIntroLoading = false;
  }
}

/**
 * Muestra un mensaje sutil en momentos de satisfacción (máximo 1 vez por sesión).
 * @param {'post' | 'receipt' | 'winner'} moment
 */
export function triggerCoffeeNudge(moment = 'post') {
  if (sessionStorage.getItem(NUDGE_STORAGE_KEY) === '1') return;

  const nudge = document.getElementById('coffee-nudge');
  const titleEl = document.getElementById('coffee-nudge-title');
  const msgEl = document.getElementById('coffee-nudge-msg');
  if (!nudge) return;

  const copyByMoment = {
    post: {
      title: '¡Tu post PNG quedó listo!',
      msg: '¿Te ahorró tiempo de diseño? Invítame un café para mantener Rifamatic gratis y sumarle más mejoras.'
    },
    receipt: {
      title: '¡Comprobante PAGADO generado!',
      msg: 'Darle ese nivel de confianza a tus compradores vale oro. Si te sirve la app, apóyame con un café.'
    },
    winner: {
      title: '¡Sorteo cerrado con ganador!',
      msg: '¡Felicidades por completar tu rifa! Si Rifamatic te ayudó en el proceso, puedes invitarme un café.'
    }
  };

  const selected = copyByMoment[moment] || copyByMoment.post;
  if (titleEl) titleEl.textContent = selected.title;
  if (msgEl) msgEl.textContent = selected.msg;

  sessionStorage.setItem(NUDGE_STORAGE_KEY, '1');
  nudge.classList.remove('hidden');

  clearTimeout(nudgeTimer);
  nudgeTimer = setTimeout(hideCoffeeNudge, 11000);
}

export function hideCoffeeNudge() {
  const nudge = document.getElementById('coffee-nudge');
  if (!nudge) return;
  nudge.classList.add('hidden');
  clearTimeout(nudgeTimer);
}
