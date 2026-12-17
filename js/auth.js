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

let isRegisterMode = false;
let appInitialized = false;
let isBootstrapping = true;
let activeUserId = null;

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
    showToast(err.message || 'Error de autenticación.', 'error');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = isRegisterMode ? 'Registrarme gratis' : 'Entrar al panel';
    }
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

    // Evita recargar el dashboard si ya estamos en la sesión de este mismo usuario
    if (activeUserId !== session.user.id) {
      activeUserId = session.user.id;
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
  initSupportModule();

  branding.initAppBranding?.();
  branding.setGlobalLoader?.(true);

  let hasSession = false;
  const minSplash = new Promise((resolve) => setTimeout(resolve, 1400));

  try {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error) throw error;
    hasSession = Boolean(session?.user);
    await Promise.all([handleSession(session), minSplash]);
  } catch (err) {
    console.error('Error verificando sesión:', err);
    await Promise.all([handleSession(null), minSplash]);
  } finally {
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
