let lottieLibPromise = null;
let introAnim = null;
let loaderAnim = null;
let introLoading = false;

function loadLottieSvg() {
  if (window.lottie) return Promise.resolve(window.lottie);
  if (lottieLibPromise) return lottieLibPromise;

  lottieLibPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/lottie-web@5.12.2/build/player/lottie_light.min.js';
    script.async = true;
    script.onload = () => resolve(window.lottie || null);
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
  });

  return lottieLibPromise;
}

const prefersReducedMotion = () =>
  window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export async function mountLottie(
  containerId,
  jsonPath,
  { loop = false, autoplay = true, fallbackImgId = null } = {}
) {
  const container = document.getElementById(containerId);
  const fallback = fallbackImgId ? document.getElementById(fallbackImgId) : null;
  if (!container) return null;

  if (prefersReducedMotion()) {
    container.classList.add('hidden');
    fallback?.classList.remove('hidden');
    return null;
  }

  const lottie = await loadLottieSvg();
  if (!lottie) {
    container.classList.add('hidden');
    fallback?.classList.remove('hidden');
    return null;
  }

  try {
    container.innerHTML = '';
    const anim = lottie.loadAnimation({
      container,
      renderer: 'svg',
      loop,
      autoplay: false,
      path: jsonPath
    });

    anim.addEventListener('DOMLoaded', () => {
      fallback?.classList.add('hidden');
      container.classList.remove('hidden');
      anim.resize();
      if (autoplay) {
        requestAnimationFrame(() => anim.goToAndPlay(0, true));
      }
    });

    anim.addEventListener('data_failed', () => {
      container.classList.add('hidden');
      fallback?.classList.remove('hidden');
    });

    return anim;
  } catch {
    container.classList.add('hidden');
    fallback?.classList.remove('hidden');
    return null;
  }
}

export function initAppBranding() {
  // Solo monta el loader global al iniciar; el intro espera a que se muestre el login
  mountLottie('global-loader-lottie', './assets/isologo-loader.json', {
    loop: true,
    autoplay: true,
    fallbackImgId: 'global-loader-fallback'
  }).then((anim) => {
    loaderAnim = anim;
  });
}

export async function playAuthIntro() {
  const container = document.getElementById('auth-isologo-intro');
  const fallback = document.getElementById('auth-logo-fallback');
  if (!container || introLoading) return;

  // Si ya estaba montada (por ejemplo, tras cerrar sesión), la reinicia desde el cuadro 0
  if (introAnim) {
    fallback?.classList.add('hidden');
    container.classList.remove('hidden');
    introAnim.resize();
    requestAnimationFrame(() => introAnim.goToAndPlay(0, true));
    return;
  }

  introLoading = true;
  try {
    introAnim = await mountLottie('auth-isologo-intro', './assets/isologo-intro.json', {
      loop: false,
      autoplay: true,
      fallbackImgId: 'auth-logo-fallback'
    });
  } finally {
    introLoading = false;
  }
}

export function setGlobalLoader(visible) {
  const overlay = document.getElementById('app-loader');
  if (!overlay) return;
  overlay.classList.toggle('hidden', !visible);

  if (loaderAnim) {
    if (visible) loaderAnim.play();
    else loaderAnim.pause();
  }
}
