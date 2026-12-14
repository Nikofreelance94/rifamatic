let lottieLibPromise = null;
let introAnim = null;
let loaderAnim = null;
let introMountPromise = null;

function loadLottieLight() {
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

  const lottie = await loadLottieLight();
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
      autoplay,
      path: jsonPath
    });

    anim.addEventListener('DOMLoaded', () => {
      fallback?.classList.add('hidden');
      container.classList.remove('hidden');
      if (autoplay) anim.goToAndPlay(0, true);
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
  // Arranca de inmediato el isotipo animado en la pantalla de entrada
  mountLottie('global-loader-lottie', '/assets/isologo-loader.json', {
    loop: true,
    autoplay: true,
    fallbackImgId: 'global-loader-fallback'
  }).then((anim) => {
    loaderAnim = anim;
  });

  // Precarga la intro del login pausada para dispararla al entrar sin sesión
  introMountPromise = mountLottie('auth-isologo-intro', '/assets/isologo-intro.json', {
    loop: false,
    autoplay: false,
    fallbackImgId: 'auth-logo-fallback'
  }).then((anim) => {
    introAnim = anim;
    return anim;
  });
}

export async function playAuthIntro() {
  const anim = introAnim || (introMountPromise ? await introMountPromise : null);
  if (!anim) return;

  const triggerPlay = () => {
    anim.removeEventListener('DOMLoaded', triggerPlay);
    requestAnimationFrame(() => anim.goToAndPlay(0, true));
  };

  if (anim.isLoaded) {
    requestAnimationFrame(() => anim.goToAndPlay(0, true));
  } else {
    anim.addEventListener('DOMLoaded', triggerPlay);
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
