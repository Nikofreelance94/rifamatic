import { showToast } from './supabaseClient.js';

let deferredPrompt = null;

function isStandaloneMode() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function isIosSafari() {
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/i.test(ua);
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
  return isIos && isSafari;
}

export function initPwaInstall() {
  // 1. Registrar Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('No se pudo registrar el Service Worker:', err);
      });
    });
  }

  const installBtn = document.getElementById('btn-install-pwa');
  if (!installBtn) return;

  // Si ya está abierta como app instalada, ocultar botón
  if (isStandaloneMode()) {
    installBtn.classList.add('hidden');
    return;
  }

  // En iPhone/iPad (Safari no dispara beforeinstallprompt), mostrar botón con guía
  if (isIosSafari()) {
    installBtn.classList.remove('hidden');
    installBtn.addEventListener('click', () => {
      showToast('En Safari toca el ícono Compartir (⬆️) y luego "Agregar a inicio".', 'warn');
    });
    return;
  }

  // En Android / Chrome / Edge: capturar el evento nativo de instalación
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installBtn.classList.remove('hidden');
  });

  installBtn.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    installBtn.disabled = true;
    try {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        installBtn.classList.add('hidden');
        showToast('🎉 ¡Rifamatic instalada en tu dispositivo!');
      }
    } finally {
      deferredPrompt = null;
      installBtn.disabled = false;
    }
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installBtn.classList.add('hidden');
  });
}

initPwaInstall();
