import { supabase, showToast } from './supabaseClient.js';
import { initRafflesModule, loadUserRaffles, resetRafflesState } from './raffles.js';
import * as branding from './branding.js';
import { initSupportModule } from './support.js';

const authView = document.getElementById('auth-view');
const appView = document.getElementById('app-view');
const authForm = document.getElementById('auth-form');
const emailInput = document.getElementById('auth-email');
const passwordInput = document.getElementById('auth-password');
const submitBtn = document.getElementById('auth-submit-btn');
const toggleBtn = document.getElementById('auth-toggle-btn');
const modeTitle = document.getElementById('auth-mode-title');
const toggleText = document.getElementById('auth-toggle-text');
const userEmailBadge = document.getElementById('user-email-badge');
const logoutBtn = document.getElementById('btn-logout');

const googleAuthBtn = document.getElementById('btn-google-auth');
const googleAuthBtnText = document.getElementById('btn-google-auth-text');
const inAppWarningEl = document.getElementById('inapp-browser-warning');

const OAUTH_PENDING_KEY = 'rifamatic_oauth_pending';
const welcomeEmailTriggeredFor = new Set();

let isRegisterMode = false;
let appInitialized = false;
let isBootstrapping = true;
let activeUserId = null;

/**
 * Detecta navegadores internos (Instagram, Facebook, TikTok, WebViews)
 * donde Google OAuth bloquea el acceso con "403 disallowed_useragent".
 */
function isEmbeddedBrowser() {
  const ua = navigator.userAgent || navigator.vendor || '';
  return /FBAN|FBAV|Instagram|TikTok|BytedanceWebview|Musical_ly|Line\/|Snapchat|Twitter|LinkedInApp|; wv\)/i.test(ua);
}

function translateAuthError(message = '') {
  const msg = String(message).toLowerCase();
  if (msg.includes('access_denied') || msg.includes('cancel')) {
    return 'Cancelaste el inicio de sesión con Google.';
  }
  if (msg.includes('invalid login credentials')) {
    return 'Correo o contraseña incorrectos.';
  }
  if (msg.includes('email not confirmed')) {
    return 'Debes confirmar tu correo antes de iniciar sesión.';
  }
  if (msg.includes('network') || msg.includes('failed to fetch')) {
    return 'Sin conexión. Verifica tu internet e intenta de nuevo.';
  }
  return message || 'No se pudo completar el inicio de sesión.';
}

function getFirstName(user) {
  const raw = user?.user_metadata?.full_name || user?.user_metadata?.name || '';
  return String(raw).trim().split(/\s+/)[0] || '';
}

function showOAuthReturnToastIfPending(user) {
  let pending = false;
  try {
    pending = sessionStorage.getItem(OAUTH_PENDING_KEY) === '1';
    if (pending) sessionStorage.removeItem(OAUTH_PENDING_KEY);
  } catch {
    return;
  }

  if (!pending) return;

  const firstName = getFirstName(user);
  const namePart = firstName ? `, ${firstName}` : '';
  const isFirstWelcome = user?.user_metadata?.welcome_email_sent !== true;

  if (isFirstWelcome) {
    showToast(`🎉 ¡Bienvenido a Rifamatic${namePart}! Tu cuenta con Google está lista.`);
  } else {
    showToast(`👋 ¡Hola de nuevo${namePart}! Sesión iniciada con Google.`);
  }
}

async function maybeSendWelcomeEmail(session) {
  const user = session?.user;
  const token = session?.access_token;
  if (!user?.id || !token) return;
  if (user.user_metadata?.welcome_email_sent === true) return;
  if (welcomeEmailTriggeredFor.has(user.id)) return;

  welcomeEmailTriggeredFor.add(user.id);

  try {
    const res = await fetch('/api/welcome-email', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    const data = await res.json().catch(() => ({}));
    if (data?.sent) {
      // Actualiza el caché local de sesión para reflejar welcome_email_sent: true
      await supabase.auth.refreshSession().catch(() => {});
    }
  } catch (err) {
    console.warn('No se pudo disparar correo de bienvenida:', err);
  }
}

/**
 * Lee posibles errores devueltos por Google/Supabase en la URL
 * y limpia parámetros/hash de OAuth sin tocar ?raffle= ni ?tab=.
 */
function inspectAndCleanOAuthUrl() {
  const url = new URL(window.location.href);
  const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));

  const oauthError =
    url.searchParams.get('error_description') ||
    url.searchParams.get('error') ||
    hashParams.get('error_description') ||
    hashParams.get('error');

  if (oauthError) {
    try { sessionStorage.removeItem(OAUTH_PENDING_KEY); } catch { /* noop */ }
    showToast(translateAuthError(oauthError), 'warn');
  }

  let dirty = false;
  ['code', 'error', 'error_code', 'error_description', 'state'].forEach((param) => {
    if (url.searchParams.has(param)) {
      url.searchParams.delete(param);
      dirty = true;
    }
  });

  if (
    hashParams.has('access_token') ||
    hashParams.has('refresh_token') ||
    hashParams.has('error')
  ) {
    url.hash = '';
    dirty = true;
  }

  if (dirty) {
    window.history.replaceState({}, '', url.pathname + url.search);
  }
}

// Aviso preventivo si el usuario abrió Rifamatic desde un navegador embebido
if (isEmbeddedBrowser()) {
  inAppWarningEl?.classList.remove('hidden');
}

toggleBtn?.addEventListener('click', () => {
  isRegisterMode = !isRegisterMode;
  if (modeTitle) modeTitle.textContent = isRegisterMode ? 'Crear cuenta de organizador' : 'Iniciar sesión';
  if (submitBtn) submitBtn.textContent = isRegisterMode ? 'Registrarme gratis' : 'Entrar al panel';
  if (toggleText) toggleText.textContent = isRegisterMode ? '¿Ya tienes cuenta?' : '¿Aún no tienes cuenta?';
  toggleBtn.textContent = isRegisterMode ? 'Inicia sesión' : 'Crear cuenta gratis';
});

authForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = (emailInput?.value || '').trim();
  const password = passwordInput?.value || '';

  if (!email || password.length < 6) {
    showToast('Ingresa un correo válido y contraseña de al menos 6 caracteres.', 'warn');
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = isRegisterMode ? 'Creando cuenta...' : 'Verificando...';
  }

  try {
    if (isRegisterMode) {
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) throw error;

      if (data.session) {
        showToast('¡Cuenta creada! Bienvenido a Rifamatic.');
      } else {
        showToast('Cuenta creada. Revisa tu correo para confirmar y luego inicia sesión.', 'warn');
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      showToast('Sesión iniciada correctamente.');
    }
  } catch (err) {
    showToast(translateAuthError(err.message), 'error');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = isRegisterMode ? 'Registrarme gratis' : 'Entrar al panel';
    }
  }
});

googleAuthBtn?.addEventListener('click', async () => {
  if (isEmbeddedBrowser()) {
    inAppWarningEl?.classList.remove('hidden');
    showToast('Abre Rifamatic en Chrome o Safari para entrar con Google, o usa tu correo y contraseña.', 'warn');
    return;
  }

  googleAuthBtn.disabled = true;
  if (googleAuthBtnText) googleAuthBtnText.textContent = 'Conectando con Google...';

  try {
    try { sessionStorage.setItem(OAUTH_PENDING_KEY, '1'); } catch { /* noop */ }

    const redirectTo = `${window.location.origin}/`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: {
          prompt: 'select_account'
        }
      }
    });
    if (error) throw error;
  } catch (err) {
    try { sessionStorage.removeItem(OAUTH_PENDING_KEY); } catch { /* noop */ }
    showToast(translateAuthError(err.message), 'error');
    googleAuthBtn.disabled = false;
    if (googleAuthBtnText) googleAuthBtnText.textContent = 'Continuar con Google';
  }
});

logoutBtn?.addEventListener('click', async () => {
  await supabase.auth.signOut();
  activeUserId = null;
  resetRafflesState();
  showToast('Sesión cerrada.');
});

async function handleSession(session) {
  if (session?.user) {
    authView?.classList.add('hidden');
    appView?.classList.remove('hidden');
    if (userEmailBadge) userEmailBadge.textContent = session.user.email || '';

    if (!appInitialized) {
      initRafflesModule();
      appInitialized = true;
    }

    if (activeUserId !== session.user.id) {
      activeUserId = session.user.id;
      showOAuthReturnToastIfPending(session.user);
      maybeSendWelcomeEmail(session);
      await loadUserRaffles(session.user);
    }
  } else {
    activeUserId = null;
    appView?.classList.add('hidden');
    authView?.classList.remove('hidden');
    if (userEmailBadge) userEmailBadge.textContent = '';
  }
}

async function bootstrapAuth() {
  branding.initAppBranding?.();
  branding.setGlobalLoader?.(true);

  try {
    initSupportModule();
  } catch (err) {
    console.error('Error iniciando módulo de apoyo:', err);
  }

  const safetyTimer = setTimeout(() => {
    branding.setGlobalLoader?.(false);
  }, 5000);

  let hasSession = false;
  const minSplash = new Promise((resolve) => setTimeout(resolve, 1200));

  try {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error) throw error;
    hasSession = Boolean(session?.user);
    inspectAndCleanOAuthUrl();
    await Promise.all([handleSession(session), minSplash]);
  } catch (err) {
    console.error('Error verificando sesión:', err);
    inspectAndCleanOAuthUrl();
    await Promise.all([handleSession(null), minSplash]);
  } finally {
    clearTimeout(safetyTimer);
    isBootstrapping = false;
    branding.setGlobalLoader?.(false);
    if (!hasSession) {
      branding.playAuthIntro?.();
    }
  }
}

supabase.auth.onAuthStateChange((event, session) => {
  if (isBootstrapping || event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') {
    return;
  }

  if (event === 'SIGNED_IN') {
    inspectAndCleanOAuthUrl();
  }

  handleSession(session)
    .catch((err) => console.error('Error actualizando sesión:', err))
    .finally(() => {
      branding.setGlobalLoader?.(false);
      if (!session?.user) {
        branding.playAuthIntro?.();
      }
    });
});

bootstrapAuth();
