import { supabase, showToast } from './supabaseClient.js';
import { initRafflesModule, loadUserRaffles, resetRafflesState } from './raffles.js';
import { initAppBranding, setGlobalLoader, playAuthIntro } from './branding.js';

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

toggleBtn.addEventListener('click', () => {
  isRegisterMode = !isRegisterMode;
  modeTitle.textContent = isRegisterMode ? 'Crear cuenta de organizador' : 'Iniciar sesión';
  submitBtn.textContent = isRegisterMode ? 'Registrarme gratis' : 'Entrar al panel';
  toggleText.textContent = isRegisterMode ? '¿Ya tienes cuenta?' : '¿Aún no tienes cuenta?';
  toggleBtn.textContent = isRegisterMode ? 'Inicia sesión' : 'Crear cuenta gratis';
});

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = emailInput.value.trim();
  const password = passwordInput.value;

  if (!email || password.length < 6) {
    showToast('Ingresa un correo válido y contraseña de al menos 6 caracteres.', 'warn');
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = isRegisterMode ? 'Creando cuenta...' : 'Verificando...';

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
    submitBtn.disabled = false;
    submitBtn.textContent = isRegisterMode ? 'Registrarme gratis' : 'Entrar al panel';
  }
});

logoutBtn.addEventListener('click', async () => {
  await supabase.auth.signOut();
  resetRafflesState();
  showToast('Sesión cerrada.');
});

async function handleSession(session) {
  if (session?.user) {
    authView.classList.add('hidden');
    appView.classList.remove('hidden');
    userEmailBadge.textContent = session.user.email;

    if (!appInitialized) {
      initRafflesModule();
      appInitialized = true;
    }
    await loadUserRaffles(session.user);
  } else {
    appView.classList.add('hidden');
    authView.classList.remove('hidden');
    userEmailBadge.textContent = '';
  }
}

async function bootstrapAuth() {
  initAppBranding();
  setGlobalLoader(true);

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
    setGlobalLoader(false);
    if (!hasSession) {
      playAuthIntro();
    }
  }
}

supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'INITIAL_SESSION') return;
  handleSession(session).finally(() => {
    setGlobalLoader(false);
    if (!session?.user) {
      playAuthIntro();
    }
  });
});

bootstrapAuth();
