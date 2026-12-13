let lottieLibPromise = null;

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

export async function mountLottie(containerId, jsonPath, { loop = false, fallbackImgId = null } = {}) {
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
      autoplay: true,
      path: jsonPath
    });

    anim.addEventListener('data_failed', () => {
      container.classList.add('hidden');
      fallback?.classList.remove('hidden');
    });

    fallback?.classList.add('hidden');
    container.classList.remove('hidden');
    return anim;
  } catch {
    container.classList.add('hidden');
    fallback?.classList.remove('hidden');
    return null;
  }
}

export function initAppBranding() {
  mountLottie('auth-isologo-intro', './assets/isologo-intro.json', {
    loop: false,
    fallbackImgId: 'auth-logo-fallback'
  });

  mountLottie('global-loader-lottie', './assets/isologo-loader.json', {
    loop: true,
    fallbackImgId: 'global-loader-fallback'
  });
}

export function setGlobalLoader(visible) {
  const overlay = document.getElementById('app-loader');
  if (!overlay) return;
  overlay.classList.toggle('hidden', !visible);
}
