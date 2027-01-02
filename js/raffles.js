import {
  supabase,
  STORAGE_BUCKET,
  showToast,
  formatCurrency,
  formatDrawDate,
  authFetch
} from './supabaseClient.js';
import {
  removeImageBackground,
  hasBorderTransparency,
  removeCornerBackground,
  resizeImageIfNeeded
} from './bgRemoval.js';
import {
  deriveFullPalette,
  extractPaletteFromImages,
  extractPaletteFromFrame
} from './colorExtractor.js';
import { initTicketsModule, loadTicketsForRaffle, getTicketsMap } from './tickets.js';
import {
  renderPost,
  renderCanvaCalibrationPreview,
  downloadCanvasPNG,
  canvasToPngFile
} from './canvasEngine.js';
import {
  DEFAULT_TEMPLATE_ID,
  DEFAULT_GRID_RECT,
  MASTER_PALETTE_DEFAULTS,
  normalizeBgStyle,
  loadFontPreset
} from './templates.js';
import { triggerCoffeeNudge } from './support.js';

const TOTAL_TICKETS = 100;

const FALLBACK_EMOJI_CATALOG = {
  'Celebración': ['🎉', '🎊', '🎁', '🎈', '🏆', '🥇', '🎟️', '🎅', '🎄', '✨'],
  'Dinero y Suerte': ['💰', '💵', '💎', '🍀', '🪙', '💳', '👑', '⚡', '🔥', '🚀'],
  'Comida y Dulces': ['🍓', '🫐', '🧁', '🍰', '🍫', '🍩', '☕', '🍕', '🍔', '🥂'],
  'Corazones y Caras': ['❤️', '💖', '🧡', '💛', '💚', '💙', '💜', '😍', '🥳', '🤩'],
  'Naturaleza': ['⭐', '🌟', '🌸', '🌻', '🦋', '🐾', '🌈', '☀️', '🌙', '🌴'],
  'Objetos y Checks': ['✅', '☑️', '✔️', '📌', '🏷️', '🛍️', '📱', '🏍️', '🚗', '🎮']
};

let currentUser = null;
let rafflesList = [];
let activeRaffle = null;
let isCollaboratorRole = false;
let dashboardFilter = 'all';
let activePostMode = 'sales';
let activeDesignMode = 'ai-studio';
let activeTabName = 'design';
let hasUnsavedDesignChanges = false;
let emojiPickerInitialized = false;

let currentCanvaWidth = 1080;
let currentCanvaHeight = 1920;

let pendingLogoBlob = null;
let pendingLogoPreviewUrl = null;
let selectedRawLogoFile = null;

let pendingPrizeBlob = null;
let pendingPrizePreviewUrl = null;
let selectedRawPrizeFile = null;

let pendingCanvaBgBlob = null;
let pendingCanvaBgPreviewUrl = null;

// Vistas
const dashboardView = document.getElementById('dashboard-view');
const workspaceView = document.getElementById('workspace-view');
const btnBackDashboard = document.getElementById('btn-back-dashboard');
const rafflesGrid = document.getElementById('raffles-grid');
const rafflesEmpty = document.getElementById('raffles-empty');

// Workspace header + acciones (Duplicar, Eliminar, Colaboradores, Enlace público)
const wsTitle = document.getElementById('workspace-raffle-title');
const wsSubtitle = document.getElementById('workspace-raffle-subtitle');
const btnDuplicateRaffle = document.getElementById('btn-duplicate-raffle');
const btnDeleteRaffle = document.getElementById('btn-delete-raffle');
const btnOpenCollaborators = document.getElementById('btn-open-collaborators');
const collaboratorBanner = document.getElementById('collaborator-role-banner');
const tabBtnDesign = document.querySelector('.tab-btn[data-tab="design"]');

const publicLinkUrlEl = document.getElementById('public-link-url');
const btnCopyPublicLink = document.getElementById('btn-copy-public-link');
const linkOpenPublicView = document.getElementById('link-open-public-view');

// Modal Colaboradores
const collabModal = document.getElementById('collaborators-modal');
const btnCloseCollabModal = document.getElementById('btn-close-collab-modal');
const collabForm = document.getElementById('collab-invite-form');
const inputCollabEmail = document.getElementById('input-collab-email');
const btnInviteCollabSubmit = document.getElementById('btn-invite-collab-submit');
const collabListEl = document.getElementById('collaborators-list');

// Formulario Datos del sorteo
const raffleForm = document.getElementById('raffle-form');
const inputTitle = document.getElementById('input-title');
const inputPrizeName = document.getElementById('input-prize-name');
const prizeCharCounter = document.getElementById('prize-char-counter');
const inputTicketPrice = document.getElementById('input-ticket-price');
const inputDrawDate = document.getElementById('input-draw-date');
const inputLotteryInfo = document.getElementById('input-lottery-info');
const inputPhoneCountry = document.getElementById('input-phone-country');
const inputPaymentPhone = document.getElementById('input-payment-phone');
const phoneValidationHint = document.getElementById('phone-validation-hint');

const modeButtons = document.querySelectorAll('.mode-option');
const aiStudioFields = document.getElementById('ai-studio-fields');
const canvaCustomFields = document.getElementById('canva-custom-fields');

const inputCoverEmoji = document.getElementById('input-cover-emoji');
const btnOpenEmojiPicker = document.getElementById('btn-open-emoji-picker');
const emojiModal = document.getElementById('emoji-modal');
const btnCloseEmojiModal = document.getElementById('btn-close-emoji-modal');
const emojiPickerHost = document.getElementById('emoji-picker-host');

const inputMarkMode = document.getElementById('input-mark-mode');
const inputFontPreset = document.getElementById('input-font-preset');
const inputBgStyle = document.getElementById('input-bg-style');
const inputPrizeSticker = document.getElementById('input-prize-sticker');
const btnExtractColors = document.getElementById('btn-extract-colors');

const colorBg = document.getElementById('color-bg');
const colorPrimary = document.getElementById('color-primary');
const colorAccent = document.getElementById('color-accent');

const inputLogoFile = document.getElementById('input-logo-file');
const logoPreview = document.getElementById('logo-preview');
const logoStatusHint = document.getElementById('logo-status-hint');
const btnLogoAiFallback = document.getElementById('btn-logo-ai-fallback');
const btnLogoRestore = document.getElementById('btn-logo-restore');
const logoBgProgressWrap = document.getElementById('logo-bg-progress-wrap');
const logoBgProgressBar = document.getElementById('logo-bg-progress-bar');
const logoBgProgressText = document.getElementById('logo-bg-progress-text');

const inputPrizeFile = document.getElementById('input-prize-file');
const prizePreview = document.getElementById('prize-preview');
const btnRemoveBg = document.getElementById('btn-remove-bg');
const bgProgressWrap = document.getElementById('bg-progress-wrap');
const bgProgressBar = document.getElementById('bg-progress-bar');
const bgProgressText = document.getElementById('bg-progress-text');

const inputCanvaBgFile = document.getElementById('input-canva-bg-file');
const btnRedetectCanvaGrid = document.getElementById('btn-redetect-canva-grid');
const canvaAiStatus = document.getElementById('canva-ai-status');
const canvaAiStatusText = document.getElementById('canva-ai-status-text');
const inputCanvaTransparentFree = document.getElementById('input-canva-transparent-free');
const canvaManualDetails = document.getElementById('canva-manual-details');
const sliderRectX = document.getElementById('slider-rect-x');
const sliderRectY = document.getElementById('slider-rect-y');
const sliderRectW = document.getElementById('slider-rect-w');
const sliderRectH = document.getElementById('slider-rect-h');
const valRectX = document.getElementById('val-rect-x');
const valRectY = document.getElementById('val-rect-y');
const valRectW = document.getElementById('val-rect-w');
const valRectH = document.getElementById('val-rect-h');
const btnResetGridRect = document.getElementById('btn-reset-grid-rect');
const btnGoPostsPreview = document.getElementById('btn-go-posts-preview');
const canvaMiniPreview = document.getElementById('canva-mini-preview');

const btnSaveRaffle = document.getElementById('btn-save-raffle');
const stickySaveBar = document.getElementById('design-sticky-save-bar');
const btnStickySave = document.getElementById('btn-sticky-save-raffle');

const postCanvas = document.getElementById('post-canvas');
const btnDownloadPng = document.getElementById('btn-download-png');
const btnSharePng = document.getElementById('btn-share-png');
const btnRefreshCanvas = document.getElementById('btn-refresh-canvas');
const btnGenerateCopy = document.getElementById('btn-generate-copy');
const aiCopyOutput = document.getElementById('ai-copy-output');
const btnCopyWhatsapp = document.getElementById('btn-copy-whatsapp');

export function initRafflesModule() {
  initTicketsModule(() => {
    if (!document.getElementById('tab-posts').classList.contains('hidden')) {
      redrawCurrentPost();
    }
  });

  raffleForm?.addEventListener('input', markDesignDirty);
  raffleForm?.addEventListener('change', markDesignDirty);
  btnStickySave?.addEventListener('click', () => raffleForm?.requestSubmit());

  document.getElementById('btn-new-raffle')?.addEventListener('click', createNewRaffle);
  document.getElementById('btn-empty-new-raffle')?.addEventListener('click', createNewRaffle);
  btnBackDashboard?.addEventListener('click', () => {
    syncUrlState(null, null);
    loadUserRaffles(currentUser);
  });
  btnDuplicateRaffle?.addEventListener('click', duplicateActiveRaffle);
  btnDeleteRaffle?.addEventListener('click', deleteActiveRaffle);

  // Filtros del Dashboard (Todas / Activas / Finalizadas)
  document.querySelectorAll('.dash-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.dash-filter-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      dashboardFilter = btn.dataset.dashFilter;
      renderDashboard();
    });
  });

  // Colaboradores
  btnOpenCollaborators?.addEventListener('click', openCollaboratorsModal);
  btnCloseCollabModal?.addEventListener('click', () => collabModal.classList.add('hidden'));
  collabModal?.addEventListener('click', (e) => {
    if (e.target === collabModal) collabModal.classList.add('hidden');
  });
  collabForm?.addEventListener('submit', inviteCollaboratorByEmail);

  btnCopyPublicLink?.addEventListener('click', async () => {
    if (!activeRaffle) return;
    const url = buildPublicShareUrl(activeRaffle.id);
    const ok = await copyTextSafe(url);
    showToast(ok ? 'Enlace con vista previa para WhatsApp copiado.' : 'No se pudo copiar.', ok ? 'success' : 'error');
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (isCollaboratorRole && btn.dataset.tab === 'design') return;
      switchTab(btn.dataset.tab);
    });
  });

  inputPrizeName?.addEventListener('input', updatePrizeCharCounter);

  inputPaymentPhone?.addEventListener('input', () => {
    const clean = inputPaymentPhone.value.replace(/\D/g, '').slice(0, 10);
    if (inputPaymentPhone.value !== clean) inputPaymentPhone.value = clean;
    updatePhoneHint();
  });

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      setDesignModeUI(btn.dataset.designMode);
      markDesignDirty();
    });
  });

  inputCoverEmoji?.addEventListener('input', (e) => {
    if (e.isComposing) return;
    const raw = inputCoverEmoji.value;
    if (!raw.trim()) return;
    const lastEmoji = extractLastGrapheme(raw);
    if (lastEmoji && inputCoverEmoji.value !== lastEmoji) inputCoverEmoji.value = lastEmoji;
  });

  inputCoverEmoji?.addEventListener('blur', () => {
    if (!inputCoverEmoji.value.trim()) inputCoverEmoji.value = '🎟️';
  });

  document.querySelectorAll('.emoji-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      inputCoverEmoji.value = chip.dataset.emoji;
      markDesignDirty();
    });
  });

  btnOpenEmojiPicker?.addEventListener('click', openEmojiModal);
  btnCloseEmojiModal?.addEventListener('click', closeEmojiModal);
  emojiModal?.addEventListener('click', (e) => {
    if (e.target === emojiModal) closeEmojiModal();
  });

  inputFontPreset?.addEventListener('change', () => loadFontPreset(inputFontPreset.value));
  btnExtractColors?.addEventListener('click', () => runCombinedColorExtraction(true));

  inputLogoFile?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    selectedRawLogoFile = file;
    btnLogoAiFallback.classList.remove('hidden');
    btnLogoRestore.classList.add('hidden');

    try {
      const alreadyTransparent = await hasBorderTransparency(file);
      if (alreadyTransparent) {
        const resized = await resizeImageIfNeeded(file, 640);
        setPendingLogo(resized);
        logoStatusHint.textContent = '✅ Tu logotipo ya tiene fondo transparente.';
        showToast('Logotipo transparente listo.');
      } else {
        logoStatusHint.textContent = '🪄 Recortando fondo sólido desde las esquinas...';
        const cleanLogo = await removeCornerBackground(file, 42);
        setPendingLogo(cleanLogo);
        btnLogoRestore.classList.remove('hidden');
        logoStatusHint.textContent = '✨ Fondo recortado automáticamente.';
        showToast('Fondo del logotipo recortado automáticamente.');
      }
      await runCombinedColorExtraction(false);
    } catch {
      const fallback = await resizeImageIfNeeded(file, 640);
      setPendingLogo(fallback);
      await runCombinedColorExtraction(false);
    }
  });

  btnLogoAiFallback?.addEventListener('click', async () => {
    if (!selectedRawLogoFile) return;
    btnLogoAiFallback.disabled = true;
    logoBgProgressWrap.classList.remove('hidden');
    logoBgProgressBar.style.width = '5%';

    try {
      const cutout = await removeImageBackground(selectedRawLogoFile, (pct, msg) => {
        logoBgProgressBar.style.width = `${pct}%`;
        logoBgProgressText.textContent = `${msg} (${pct}%)`;
      }, 640);
      setPendingLogo(cutout);
      btnLogoRestore.classList.remove('hidden');
      logoStatusHint.textContent = '✨ Recorte IA aplicado al logotipo.';
      await runCombinedColorExtraction(false);
    } catch (err) {
      showToast(`No se pudo recortar con IA: ${err.message}`, 'error');
    } finally {
      btnLogoAiFallback.disabled = false;
      setTimeout(() => logoBgProgressWrap.classList.add('hidden'), 1500);
    }
  });

  btnLogoRestore?.addEventListener('click', async () => {
    if (!selectedRawLogoFile) return;
    const original = await resizeImageIfNeeded(selectedRawLogoFile, 640);
    setPendingLogo(original);
    btnLogoRestore.classList.add('hidden');
    logoStatusHint.textContent = '↩️ Logotipo original restaurado.';
    await runCombinedColorExtraction(false);
  });

  inputPrizeFile?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    selectedRawPrizeFile = file;
    const resized = await resizeImageIfNeeded(file, 1000);
    setPendingPrize(resized);
    btnRemoveBg.disabled = false;
    await runCombinedColorExtraction(false);
  });

  btnRemoveBg?.addEventListener('click', async () => {
    if (!selectedRawPrizeFile) return;
    btnRemoveBg.disabled = true;
    bgProgressWrap.classList.remove('hidden');
    bgProgressBar.style.width = '5%';

    try {
      const cutoutBlob = await removeImageBackground(selectedRawPrizeFile, (pct, msg) => {
        bgProgressBar.style.width = `${pct}%`;
        bgProgressText.textContent = `${msg} (${pct}%)`;
      }, 1000);
      setPendingPrize(cutoutBlob);
      showToast('Fondo del premio eliminado.');
      await runCombinedColorExtraction(false);
    } catch (err) {
      showToast(`No se pudo recortar el fondo: ${err.message}`, 'error');
    } finally {
      btnRemoveBg.disabled = false;
      setTimeout(() => bgProgressWrap.classList.add('hidden'), 1800);
    }
  });

  // Asegura aceptación de cualquier formato de imagen en el input de Canva
  if (inputCanvaBgFile) {
    inputCanvaBgFile.setAttribute('accept', 'image/*');
  }

  inputCanvaBgFile?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { blob, width, height } = await compressFileKeepingAspectRatio(file);
      currentCanvaWidth = width;
      currentCanvaHeight = height;

      setPendingCanvaBg(blob);
      syncCanvaCalibratorBounds(width, height);
      applyGridRectToSliders(getCenteredDefaultGridRect(width, height));
      updateCanvaMiniCalibrator();
      markDesignDirty();
      await detectCanvaGridAndColors(blob);
    } catch (err) {
      showToast(`No se pudo procesar la imagen: ${err.message}`, 'error');
    }
  });

  btnRedetectCanvaGrid?.addEventListener('click', async () => {
    const source = pendingCanvaBgBlob || activeRaffle?.palette?.custom_bg_url;
    if (!source) {
      showToast('Primero sube tu imagen base.', 'warn');
      return;
    }
    await detectCanvaGridAndColors(source);
  });

  [sliderRectX, sliderRectY, sliderRectW, sliderRectH].forEach((slider) => {
    slider?.addEventListener('input', () => {
      syncRectSliderLabels();
      updateCanvaMiniCalibrator();
    });
  });

  inputCanvaTransparentFree?.addEventListener('change', updateCanvaMiniCalibrator);

  btnResetGridRect?.addEventListener('click', async () => {
    const centeredRect = getCenteredDefaultGridRect(currentCanvaWidth, currentCanvaHeight);
    applyGridRectToSliders(centeredRect);
    updateCanvaMiniCalibrator();
    const source = pendingCanvaBgBlob || activeRaffle?.palette?.custom_bg_url;
    if (source) await extractCanvaFrameColors(source, centeredRect);
    showToast(`Recuadro restablecido (${centeredRect.w}×${centeredRect.h} px).`);
  });

  btnGoPostsPreview?.addEventListener('click', () => switchTab('posts'));
  raffleForm?.addEventListener('submit', saveActiveRaffle);

  document.querySelectorAll('.post-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.post-mode-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activePostMode = btn.dataset.mode;
      redrawCurrentPost();
    });
  });

  btnRefreshCanvas?.addEventListener('click', redrawCurrentPost);

  btnDownloadPng?.addEventListener('click', async () => {
    if (!activeRaffle) return;
    await redrawCurrentPost();
    const slug = (inputTitle.value.trim() || activeRaffle.title || 'rifa').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const dimsTag = `${postCanvas.width}x${postCanvas.height}`;
    downloadCanvasPNG(postCanvas, `rifamatic-${slug}-${activePostMode}-${dimsTag}.png`);
    triggerCoffeeNudge('post');
    showToast(`Imagen PNG (${postCanvas.width}×${postCanvas.height}) descargada.`);
  });

  btnSharePng?.addEventListener('click', sharePostDirectly);

  btnGenerateCopy?.addEventListener('click', generateWhatsappCopy);
  btnCopyWhatsapp?.addEventListener('click', async () => {
    if (!aiCopyOutput.value.trim()) return;
    const ok = await copyTextSafe(aiCopyOutput.value);
    showToast(ok ? 'Mensaje copiado.' : 'No se pudo copiar.', ok ? 'success' : 'error');
  });
}

/* ============================================================================
 * ESTADO DE GUARDADO STICKY Y PERSISTENCIA EN URL
 * ========================================================================== */

function markDesignDirty() {
  if (isCollaboratorRole || !activeRaffle) return;
  hasUnsavedDesignChanges = true;
  if (activeTabName === 'design') {
    stickySaveBar?.classList.remove('hidden');
  }
}

function clearDesignDirty() {
  hasUnsavedDesignChanges = false;
  stickySaveBar?.classList.add('hidden');
}

function syncUrlState(raffleId = null, tabName = null) {
  const url = new URL(window.location.href);
  if (raffleId) url.searchParams.set('raffle', raffleId);
  else url.searchParams.delete('raffle');

  if (raffleId && tabName) url.searchParams.set('tab', tabName);
  else url.searchParams.delete('tab');

  window.history.replaceState({}, '', url);
}

/* ============================================================================
 * ENLACE CON OPEN GRAPH, DUPLICAR RIFA Y COLABORADORES
 * ========================================================================== */

function buildPublicShareUrl(raffleId) {
  return `${window.location.origin}/api/share?id=${raffleId}`;
}

function buildDirectReservationUrl(raffleId) {
  return `${window.location.origin}/reservar.html?id=${raffleId}`;
}

async function duplicateActiveRaffle() {
  if (!activeRaffle || isCollaboratorRole) return;
  const confirmed = window.confirm(`¿Crear una copia de "${activeRaffle.title || 'esta rifa'}" con todo su diseño y el tablero limpio (00–99)?`);
  if (!confirmed) return;

  btnDuplicateRaffle.disabled = true;
  try {
    const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const { data, error } = await supabase
      .from('raffles')
      .insert({
        user_id: currentUser.id,
        organizer_email: currentUser.email,
        title: `${activeRaffle.title || 'Rifa'} (Copia)`.slice(0, 44),
        prize_name: activeRaffle.prize_name,
        prize_image_url: activeRaffle.prize_image_url,
        logo_url: activeRaffle.logo_url,
        ticket_price: activeRaffle.ticket_price,
        draw_date: `${nextWeek}T12:00:00.000Z`,
        lottery_info: activeRaffle.lottery_info,
        payment_info: activeRaffle.payment_info,
        total_numbers: TOTAL_TICKETS,
        cover_emoji: activeRaffle.cover_emoji,
        palette: activeRaffle.palette,
        is_draft: Boolean(activeRaffle.is_draft || activeRaffle.palette?.is_draft),
        winner_number: null,
        reminder_sent: false
      })
      .select()
      .single();

    if (error) throw error;
    showToast('📑 Rifa duplicada con tablero limpio (00–99).');
    await openRaffleWorkspace(data.id);
  } catch (err) {
    showToast(`No se pudo duplicar: ${err.message}`, 'error');
  } finally {
    btnDuplicateRaffle.disabled = false;
  }
}

async function openCollaboratorsModal() {
  if (!activeRaffle || isCollaboratorRole) return;
  collabModal.classList.remove('hidden');
  inputCollabEmail.value = '';
  await refreshCollaboratorsList();
}

async function refreshCollaboratorsList() {
  if (!activeRaffle) return;
  collabListEl.innerHTML = '<p class="small muted">Cargando colaboradores...</p>';

  const { data, error } = await supabase
    .from('raffle_collaborators')
    .select('id, collaborator_email, created_at')
    .eq('raffle_id', activeRaffle.id)
    .order('created_at', { ascending: false });

  if (error) {
    collabListEl.innerHTML = `<p class="small muted">Error: ${escapeHtml(error.message)}</p>`;
    return;
  }

  if (!data || data.length === 0) {
    collabListEl.innerHTML = '<p class="small muted">Aún no has invitado colaboradores a esta rifa.</p>';
    return;
  }

  collabListEl.innerHTML = '';
  data.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'collab-row';
    row.innerHTML = `
      <span class="small">👤 ${escapeHtml(item.collaborator_email)}</span>
      <button type="button" class="btn btn-danger btn-sm">Quitar</button>
    `;
    row.querySelector('button').addEventListener('click', async () => {
      const { error: delErr } = await supabase.from('raffle_collaborators').delete().eq('id', item.id);
      if (delErr) {
        showToast(`Error quitando colaborador: ${delErr.message}`, 'error');
        return;
      }
      showToast(`Acceso revocado a ${item.collaborator_email}.`);
      await refreshCollaboratorsList();
    });
    collabListEl.appendChild(row);
  });
}

async function inviteCollaboratorByEmail(e) {
  e.preventDefault();
  if (!activeRaffle || isCollaboratorRole) return;

  const email = inputCollabEmail.value.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    showToast('Ingresa un correo electrónico válido.', 'warn');
    return;
  }
  if (email === (currentUser.email || '').toLowerCase()) {
    showToast('Ya eres el dueño de esta rifa.', 'warn');
    return;
  }

  btnInviteCollabSubmit.disabled = true;
  btnInviteCollabSubmit.textContent = 'Invitando...';

  try {
    const { error } = await supabase
      .from('raffle_collaborators')
      .insert({
        raffle_id: activeRaffle.id,
        collaborator_email: email,
        invited_by: currentUser.id
      });

    if (error) {
      if (error.code === '23505') throw new Error('Ese correo ya tiene acceso a esta rifa.');
      throw error;
    }

    let emailed = false;
    try {
      const res = await authFetch('/api/invite-collaborator', {
        method: 'POST',
        body: JSON.stringify({
          raffleId: activeRaffle.id,
          collaboratorEmail: email
        })
      });
      const info = await res.json().catch(() => ({}));
      emailed = Boolean(res.ok && (info?.sent || info?.emailed));
    } catch { /* silencioso */ }

    inputCollabEmail.value = '';
    await refreshCollaboratorsList();
    showToast(
      emailed
        ? `✅ Invitación enviada por correo a ${email}.`
        : `✅ Acceso concedido a ${email}. Pídele iniciar sesión en Rifamatic con ese correo.`
    );
  } catch (err) {
    showToast(err.message || 'No se pudo invitar.', 'error');
  } finally {
    btnInviteCollabSubmit.disabled = false;
    btnInviteCollabSubmit.textContent = 'Enviar invitación';
  }
}

/* ============================================================================
 * COMPARTIR DIRECTO (WEB SHARE API)
 * ========================================================================== */

async function sharePostDirectly() {
  const liveRaffle = getLiveRaffleForCanvas();
  if (!liveRaffle) return;

  btnSharePng.disabled = true;
  btnSharePng.textContent = '📤 Preparando...';

  try {
    await redrawCurrentPost();
    const slug = (liveRaffle.title || 'rifa').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const dimsTag = `${postCanvas.width}x${postCanvas.height}`;
    const filename = `rifamatic-${slug}-${activePostMode}-${dimsTag}.png`;
    const pngFile = await canvasToPngFile(postCanvas, filename);

    const canNativeShare =
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [pngFile] });

    if (canNativeShare) {
      const shareUrl = buildPublicShareUrl(liveRaffle.id);
      const shareText = activePostMode === 'collection'
        ? `⏰ ${liveRaffle.title} — Recordatorio: boleta sin pagar no participa.`
        : activePostMode === 'winner'
          ? `🏆 ¡Tenemos ganador en ${liveRaffle.title}!`
          : `🎟️ ${liveRaffle.title} — Aparta tu número aquí: ${shareUrl}`;

      await navigator.share({ files: [pngFile], title: liveRaffle.title, text: shareText });
      triggerCoffeeNudge('post');
    } else {
      downloadCanvasPNG(postCanvas, filename);
      triggerCoffeeNudge('post');
      showToast('Tu navegador no permite compartir directo; descargamos el PNG.', 'warn');
    }
  } catch (err) {
    if (err?.name !== 'AbortError') showToast(`No se pudo compartir: ${err.message}`, 'error');
  } finally {
    btnSharePng.disabled = false;
    btnSharePng.textContent = '📤 Compartir directo';
  }
}

async function copyTextSafe(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/* ============================================================================
 * DASHBOARD CON FILTROS (ACTIVAS / FINALIZADAS) Y "POR COBRAR" EN DINERO
 * ========================================================================== */

export function resetRafflesState() {
  currentUser = null;
  rafflesList = [];
  activeRaffle = null;
  isCollaboratorRole = false;
  clearDesignDirty();
}

export async function loadUserRaffles(user) {
  currentUser = user;

  const params = new URLSearchParams(window.location.search);
  const savedRaffleId = params.get('raffle');
  const savedTab = params.get('tab');

  showDashboard(false);

  const { data, error } = await supabase
    .from('raffles')
    .select('*, tickets(is_paid)')
    .order('created_at', { ascending: false });

  if (error) {
    showToast(`Error cargando rifas: ${error.message}`, 'error');
    return;
  }

  rafflesList = data || [];
  renderDashboard();

  if (savedRaffleId && rafflesList.some((r) => r.id === savedRaffleId)) {
    await openRaffleWorkspace(savedRaffleId, savedTab);
  } else if (savedRaffleId) {
    syncUrlState(null, null);
  }
}

function isRaffleFinished(raffle) {
  if (raffle.winner_number !== null && raffle.winner_number !== undefined) return true;
  if (!raffle.draw_date) return false;
  const todayUtc = new Date().toISOString().slice(0, 10);
  return String(raffle.draw_date).slice(0, 10) < todayUtc;
}

function renderDashboard() {
  const hasAnyRaffles = rafflesList.length > 0;
  document.getElementById('btn-new-raffle')?.classList.toggle('hidden', !hasAnyRaffles);
  document.getElementById('dashboard-filters')?.classList.toggle('hidden', !hasAnyRaffles);
  document.getElementById('admin-support-section')?.classList.toggle('hidden', !hasAnyRaffles);

  rafflesGrid.innerHTML = '';

  const filtered = rafflesList.filter((r) => {
    const finished = isRaffleFinished(r);
    if (dashboardFilter === 'active') return !finished;
    if (dashboardFilter === 'finished') return finished;
    return true;
  });

  rafflesEmpty.classList.toggle('hidden', filtered.length > 0);

  filtered.forEach((raffle) => {
    const tickets = raffle.tickets || [];
    const paidCount = tickets.filter((t) => t.is_paid).length;
    const unpaidCount = tickets.length - paidCount;
    const price = Number(raffle.ticket_price || 0);
    const revenue = paidCount * price;
    const pendingMoney = unpaidCount * price;
    const pct = Math.min(100, Math.round((paidCount / TOTAL_TICKETS) * 100));
    const isCollab = currentUser && raffle.user_id !== currentUser.id;
    const finished = isRaffleFinished(raffle);
    const displayTitle = raffle.title?.trim() || 'Borrador sin título';
    const displayPrize = raffle.prize_name?.trim() || 'Completa el premio y tu WhatsApp para activar el enlace.';
    const safeEmoji = escapeHtml(raffle.cover_emoji || '🎟️');

    const card = document.createElement('article');
    card.className = 'raffle-card';
    card.innerHTML = `
      <div class="raffle-card-head">
        <h3>${safeEmoji} ${escapeHtml(displayTitle)}</h3>
        <span class="small muted">${paidCount}/${TOTAL_TICKETS} pagadas</span>
      </div>
      <div class="card-badges">
        ${isCollab ? '<span class="role-badge collab">👥 Colaborador</span>' : ''}
        ${isRaffleDraft(raffle) ? '<span class="role-badge finished">📝 Borrador</span>' : ''}
        ${finished ? '<span class="role-badge finished">🏁 Finalizada</span>' : '<span class="role-badge active">🟢 Activa</span>'}
      </div>
      <p class="muted small" style="margin:0;">${escapeHtml(displayPrize)}</p>
      <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      <div class="row-between small">
        <span>Recaudo: <strong>${escapeHtml(formatCurrency(revenue))}</strong></span>
        <span style="color:var(--primary);">Por cobrar: <strong>${escapeHtml(formatCurrency(pendingMoney))}</strong></span>
      </div>
      <div class="small muted">📅 ${escapeHtml(formatDrawDate(raffle.draw_date))}</div>
    `;
    card.addEventListener('click', () => openRaffleWorkspace(raffle.id));
    rafflesGrid.appendChild(card);
  });
}

async function createNewRaffle() {
  if (!currentUser) return;
  const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const { data, error } = await supabase
    .from('raffles')
    .insert({
      user_id: currentUser.id,
      organizer_email: currentUser.email,
      title: '',
      prize_name: '',
      ticket_price: 10000,
      draw_date: `${futureDate}T12:00:00.000Z`,
      lottery_info: '',
      payment_info: '',
      total_numbers: TOTAL_TICKETS,
      cover_emoji: '🎟️',
      is_draft: true,
      palette: { ...MASTER_PALETTE_DEFAULTS, is_draft: true, grid_rect: { ...DEFAULT_GRID_RECT } }
    })
    .select()
    .single();

  if (error) {
    showToast(`No se pudo crear la rifa: ${error.message}`, 'error');
    return;
  }

  showToast('Borrador creado. Completa tus datos y guarda para activar el enlace.');
  await openRaffleWorkspace(data.id, 'design');
}

async function openRaffleWorkspace(raffleId, initialTab = null) {
  const { data, error } = await supabase
    .from('raffles')
    .select('*')
    .eq('id', raffleId)
    .single();

  if (error) {
    showToast(`Error abriendo rifa: ${error.message}`, 'error');
    return;
  }

  activeRaffle = data;
  isCollaboratorRole = Boolean(currentUser && data.user_id !== currentUser.id);
  clearPendingMedia();
  hydrateFormFromRaffle(data);
  applyRoleRestrictionsUI();
  await loadTicketsForRaffle(data, { isCollaborator: isCollaboratorRole });

  dashboardView.classList.add('hidden');
  workspaceView.classList.remove('hidden');
  btnBackDashboard.classList.remove('hidden');

  const validTabs = isCollaboratorRole ? ['tickets', 'posts'] : ['design', 'tickets', 'posts'];
  const targetTab = validTabs.includes(initialTab)
    ? initialTab
    : (isCollaboratorRole ? 'tickets' : 'design');

  switchTab(targetTab);
}

function applyRoleRestrictionsUI() {
  tabBtnDesign?.classList.toggle('hidden', isCollaboratorRole);
  btnDuplicateRaffle?.classList.toggle('hidden', isCollaboratorRole);
  btnDeleteRaffle?.classList.toggle('hidden', isCollaboratorRole);
  btnOpenCollaborators?.classList.toggle('hidden', isCollaboratorRole);
  collaboratorBanner?.classList.toggle('hidden', !isCollaboratorRole);
}

/* ============================================================================
 * FLUJO DE DISEÑO, CANVA (CUALQUIER FORMATO Y PROPORCIÓN), EMOJIS Y GUARDADO
 * ========================================================================== */

function getNormalizedCanvaDimensions(naturalW, naturalH) {
  const natW = Number(naturalW) || 1080;
  const natH = Number(naturalH) || 1920;
  if (natW <= 0 || natH <= 0) return { width: 1080, height: 1920 };

  const MAX_SIDE = 1920;
  const MIN_BASE = 1080;
  const longest = Math.max(natW, natH);
  const shortest = Math.min(natW, natH);

  let scale;
  if (natW === natH) {
    scale = 1080 / natW;
  } else if (longest >= MAX_SIDE) {
    scale = MAX_SIDE / longest;
  } else if (shortest < MIN_BASE) {
    scale = Math.min(MIN_BASE / shortest, MAX_SIDE / longest);
  } else {
    scale = 1;
  }

  return {
    width: Math.max(320, Math.round((natW * scale) / 2) * 2),
    height: Math.max(320, Math.round((natH * scale) / 2) * 2)
  };
}

function getMinGridSize(width = currentCanvaWidth, height = currentCanvaHeight) {
  return Math.max(120, Math.round(Math.min(width, height) * 0.18));
}

function getCenteredDefaultGridRect(width = 1080, height = 1920) {
  const minGrid = getMinGridSize(width, height);
  const size = Math.min(width * 0.88, height * 0.82, 1000);
  const safeSize = Math.max(minGrid, Math.round(size / 2) * 2);
  return {
    x: Math.round((width - safeSize) / 2),
    y: Math.round((height - safeSize) / 2),
    w: safeSize,
    h: safeSize
  };
}

function clampGridRectToCanvas(rect, width = currentCanvaWidth, height = currentCanvaHeight) {
  const minGrid = getMinGridSize(width, height);
  const fallback = getCenteredDefaultGridRect(width, height);
  const w = Math.max(minGrid, Math.min(width, Number(rect?.w) || fallback.w));
  const h = Math.max(minGrid, Math.min(height, Number(rect?.h) || fallback.h));
  const x = Math.max(0, Math.min(width - w, Number(rect?.x) ?? fallback.x));
  const y = Math.max(0, Math.min(height - h, Number(rect?.y) ?? fallback.y));
  return {
    x: Math.round(x),
    y: Math.round(y),
    w: Math.round(w),
    h: Math.round(h)
  };
}

function syncCanvaCalibratorBounds(width = 1080, height = 1920) {
  const dimLabel = document.getElementById('canva-dim-label');
  const minGrid = getMinGridSize(width, height);

  if (dimLabel) dimLabel.textContent = `Coordenadas sobre ${width}×${height} px`;

  if (canvaMiniPreview) {
    const maxPrevW = width >= height ? 280 : 220;
    const maxPrevH = 360;
    const prevScale = Math.min(maxPrevW / width, maxPrevH / height);
    canvaMiniPreview.width = Math.max(120, Math.round(width * prevScale));
    canvaMiniPreview.height = Math.max(90, Math.round(height * prevScale));
    canvaMiniPreview.style.aspectRatio = `${width} / ${height}`;
  }

  if (sliderRectX) sliderRectX.max = String(Math.max(0, width - minGrid));
  if (sliderRectY) sliderRectY.max = String(Math.max(0, height - minGrid));
  if (sliderRectW) {
    sliderRectW.min = String(minGrid);
    sliderRectW.max = String(width);
  }
  if (sliderRectH) {
    sliderRectH.min = String(minGrid);
    sliderRectH.max = String(height);
  }
}

async function openEmojiModal() {
  emojiModal.classList.remove('hidden');
  if (emojiPickerInitialized) return;
  emojiPickerInitialized = true;
  emojiPickerHost.innerHTML = '<p class="small muted">Cargando catálogo completo de emojis...</p>';

  try {
    await Promise.race([
      import('https://cdn.jsdelivr.net/npm/emoji-picker-element@1.26.3/+esm'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4500))
    ]);

    const picker = document.createElement('emoji-picker');
    picker.classList.add('dark');
    picker.addEventListener('emoji-click', (e) => {
      if (e.detail?.unicode) {
        inputCoverEmoji.value = e.detail.unicode;
        markDesignDirty();
        closeEmojiModal();
      }
    });
    emojiPickerHost.innerHTML = '';
    emojiPickerHost.appendChild(picker);
  } catch {
    renderFallbackEmojiGallery();
  }
}

function renderFallbackEmojiGallery() {
  emojiPickerHost.innerHTML = '';
  Object.entries(FALLBACK_EMOJI_CATALOG).forEach(([catName, emojis]) => {
    const section = document.createElement('div');
    section.className = 'fallback-emoji-cat';
    const title = document.createElement('h4');
    title.textContent = catName;
    section.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'fallback-emoji-grid';
    emojis.forEach((emo) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'fallback-emoji-btn';
      b.textContent = emo;
      b.addEventListener('click', () => {
        inputCoverEmoji.value = emo;
        markDesignDirty();
        closeEmojiModal();
      });
      grid.appendChild(b);
    });
    section.appendChild(grid);
    emojiPickerHost.appendChild(section);
  });
}

function closeEmojiModal() {
  emojiModal.classList.add('hidden');
}

async function detectCanvaGridAndColors(source) {
  setCanvaStatus('🔍 Detectando ubicación de la grilla y colores de tu diseño...');
  btnRedetectCanvaGrid.disabled = true;
  const fallbackRect = getCenteredDefaultGridRect(currentCanvaWidth, currentCanvaHeight);
  let detectedRect = { ...fallbackRect };
  let detectionOk = false;

  try {
    const thumbBase64 = await createThumbnailBase64(source, 768, 0.78);
    if (!thumbBase64) throw new Error('No se pudo preparar la miniatura.');

    const data = await safeFetchJson('/api/ai-detect-grid', {
      method: 'POST',
      body: JSON.stringify({
        imageBase64: thumbBase64,
        mimeType: 'image/jpeg',
        width: currentCanvaWidth,
        height: currentCanvaHeight
      })
    });

    let candidate = null;
    if (data?.found && Array.isArray(data.box_2d) && data.box_2d.length === 4) {
      const [ymin, xmin, ymax, xmax] = data.box_2d;
      candidate = {
        x: Math.round((xmin / 1000) * currentCanvaWidth),
        y: Math.round((ymin / 1000) * currentCanvaHeight),
        w: Math.round(((xmax - xmin) / 1000) * currentCanvaWidth),
        h: Math.round(((ymax - ymin) / 1000) * currentCanvaHeight)
      };
    } else if (
      Number.isFinite(Number(data?.x)) &&
      Number.isFinite(Number(data?.y)) &&
      Number.isFinite(Number(data?.w)) &&
      Number.isFinite(Number(data?.h))
    ) {
      candidate = {
        x: Math.round(Number(data.x)),
        y: Math.round(Number(data.y)),
        w: Math.round(Number(data.w)),
        h: Math.round(Number(data.h))
      };
    }

    const minGrid = getMinGridSize(currentCanvaWidth, currentCanvaHeight);
    if (
      candidate &&
      candidate.w >= minGrid &&
      candidate.h >= minGrid &&
      candidate.x >= 0 &&
      candidate.y >= 0 &&
      candidate.x + candidate.w <= currentCanvaWidth &&
      candidate.y + candidate.h <= currentCanvaHeight
    ) {
      detectedRect = candidate;
      detectionOk = true;
      applyGridRectToSliders(detectedRect);
      if (inputCanvaTransparentFree) {
        inputCanvaTransparentFree.checked = Boolean(data?.has_numbers_drawn ?? data?.hasDrawnNumbers);
      }
    }

    if (detectionOk) {
      setCanvaStatus(`✅ Grilla ubicada (${detectedRect.w}×${detectedRect.h} px sobre ${currentCanvaWidth}×${currentCanvaHeight}).`);
      showToast('✨ Grilla y colores detectados.');
    } else {
      applyGridRectToSliders(fallbackRect);
      if (canvaManualDetails) canvaManualDetails.open = true;
      setCanvaStatus('ℹ️ Ajusta los sliders manualmente si lo necesitas.');
    }
  } catch (err) {
    applyGridRectToSliders(fallbackRect);
    if (canvaManualDetails) canvaManualDetails.open = true;
    setCanvaStatus(`⚠️ Detección omitida (${err.message}). Usa el ajuste manual.`);
  } finally {
    btnRedetectCanvaGrid.disabled = false;
    updateCanvaMiniCalibrator();
    await extractCanvaFrameColors(source, detectedRect);
  }
}

async function extractCanvaFrameColors(source, excludeRect) {
  try {
    const palette = await extractPaletteFromFrame(source, excludeRect);
    applyThreeColorsToInputs(palette);
  } catch { /* silencioso */ }
}

function setCanvaStatus(msg) {
  if (!canvaAiStatus || !canvaAiStatusText) return;
  if (!msg) {
    canvaAiStatus.classList.add('hidden');
    canvaAiStatusText.textContent = '';
  } else {
    canvaAiStatusText.textContent = msg;
    canvaAiStatus.classList.remove('hidden');
  }
}

async function saveActiveRaffle(e) {
  e.preventDefault();
  if (!activeRaffle || isCollaboratorRole) return;

  const title = inputTitle.value.trim();
  const prizeDesc = inputPrizeName.value.trim();
  const phoneDigits = inputPaymentPhone.value.replace(/\D/g, '');
  const dateValue = inputDrawDate.value;
  const isCanva = activeDesignMode === 'canva-custom';

  if (!title) {
    showToast('Escribe el nombre de la rifa.', 'warn');
    inputTitle.focus();
    return;
  }
  if (!isCanva && (!prizeDesc || prizeDesc.length > 120)) {
    showToast('Escribe una descripción del premio (máximo 120 caracteres).', 'warn');
    inputPrizeName.focus();
    return;
  }
  if (phoneDigits.length !== 10) {
    showToast('El celular de Contacto y Pagos debe tener exactamente 10 dígitos.', 'warn');
    inputPaymentPhone.focus();
    return;
  }
  if (!dateValue) {
    showToast('Selecciona la fecha del sorteo.', 'warn');
    inputDrawDate.focus();
    return;
  }

  btnSaveRaffle.disabled = true;
  btnSaveRaffle.textContent = '💾 Guardando...';
  if (btnStickySave) btnStickySave.disabled = true;

  try {
    let logoUrl = activeRaffle.logo_url;
    let prizeImageUrl = activeRaffle.prize_image_url;
    let customBgUrl = activeRaffle.palette?.custom_bg_url || null;

    if (pendingLogoBlob) logoUrl = await uploadAsset(pendingLogoBlob, 'logo');
    if (pendingPrizeBlob) prizeImageUrl = await uploadAsset(pendingPrizeBlob, 'prize');
    if (pendingCanvaBgBlob) customBgUrl = await uploadAsset(pendingCanvaBgBlob, 'canva-bg');

    const updatedFields = {
      title,
      prize_name: prizeDesc,
      ticket_price: Number(inputTicketPrice.value) || 0,
      total_numbers: TOTAL_TICKETS,
      draw_date: `${dateValue}T12:00:00.000Z`,
      lottery_info: inputLotteryInfo.value.trim(),
      payment_info: phoneDigits,
      cover_emoji: extractLastGrapheme(inputCoverEmoji.value) || '🎟️',
      logo_url: logoUrl,
      prize_image_url: prizeImageUrl,
      is_draft: false,
      palette: buildCurrentPaletteFromForm({ custom_bg_url: customBgUrl, is_draft: false })
    };

    const { data, error } = await supabase
      .from('raffles')
      .update(updatedFields)
      .eq('id', activeRaffle.id)
      .select()
      .single();

    if (error) throw error;
    activeRaffle = data;
    clearPendingMedia();
    hydrateFormFromRaffle(data);
    await loadTicketsForRaffle(data, { isCollaborator: isCollaboratorRole });
    showToast('✅ Cambios guardados correctamente.');
  } catch (err) {
    showToast(`Error al guardar: ${err.message}`, 'error');
  } finally {
    btnSaveRaffle.disabled = false;
    btnSaveRaffle.textContent = '💾 Guardar cambios de la rifa';
    if (btnStickySave) btnStickySave.disabled = false;
  }
}

async function runCombinedColorExtraction(manual = false) {
  const logoSource = pendingLogoBlob || activeRaffle?.logo_url || null;
  const prizeSource = pendingPrizeBlob || activeRaffle?.prize_image_url || null;
  const sources = [logoSource, prizeSource].filter(Boolean);
  if (sources.length === 0) {
    if (manual) showToast('Sube primero el logotipo o la foto del premio.', 'warn');
    return;
  }
  try {
    const suggested = await extractPaletteFromImages(sources);
    applyThreeColorsToInputs(suggested);
    showToast('🎨 Paleta de 3 colores actualizada.');
  } catch (err) {
    if (manual) showToast(`No se pudo extraer: ${err.message}`, 'warn');
  }
}

function applyThreeColorsToInputs(palette) {
  colorBg.value = palette.bg || MASTER_PALETTE_DEFAULTS.bg;
  colorPrimary.value = palette.primary || MASTER_PALETTE_DEFAULTS.primary;
  colorAccent.value = palette.accent || MASTER_PALETTE_DEFAULTS.accent;
}

function extractLastGrapheme(str) {
  const trimmed = String(str || '').trim();
  if (!trimmed) return '';
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter('es', { granularity: 'grapheme' });
    const list = Array.from(segmenter.segment(trimmed), (s) => s.segment).filter((s) => s.trim());
    return list[list.length - 1] || '';
  }
  const chars = Array.from(trimmed);
  return chars[chars.length - 1] || '';
}

function updatePrizeCharCounter() {
  const len = inputPrizeName.value.length;
  prizeCharCounter.classList.remove('valid', 'warn');
  prizeCharCounter.textContent = `${len} / 120 caracteres`;
  if (len > 0 && len <= 120) prizeCharCounter.classList.add('valid');
}

function updatePhoneHint() {
  const digits = inputPaymentPhone.value.replace(/\D/g, '');
  if (digits.length === 10) {
    phoneValidationHint.textContent = `✅ En el afiche: Contacto/Pagos: ${digits}`;
    phoneValidationHint.style.color = 'var(--accent)';
  } else {
    phoneValidationHint.textContent = `Ingresa exactamente 10 dígitos (${digits.length}/10) · Ej: 3102000000`;
    phoneValidationHint.style.color = 'var(--muted)';
  }
}

function setDesignModeUI(mode) {
  activeDesignMode = mode === 'canva-custom' ? 'canva-custom' : 'ai-studio';
  modeButtons.forEach((btn) => btn.classList.toggle('active', btn.dataset.designMode === activeDesignMode));
  const isCanva = activeDesignMode === 'canva-custom';
  aiStudioFields?.classList.toggle('hidden', isCanva);
  canvaCustomFields?.classList.toggle('hidden', !isCanva);
  btnExtractColors?.classList.toggle('hidden', isCanva);
  if (isCanva) updateCanvaMiniCalibrator();
}

function getGridRectFromSliders() {
  return clampGridRectToCanvas({
    x: Number(sliderRectX?.value),
    y: Number(sliderRectY?.value),
    w: Number(sliderRectW?.value),
    h: Number(sliderRectH?.value)
  });
}

function applyGridRectToSliders(rect) {
  const r = clampGridRectToCanvas(rect);
  if (sliderRectX) sliderRectX.value = String(r.x);
  if (sliderRectY) sliderRectY.value = String(r.y);
  if (sliderRectW) sliderRectW.value = String(r.w);
  if (sliderRectH) sliderRectH.value = String(r.h);
  syncRectSliderLabels();
}

function syncRectSliderLabels() {
  const r = getGridRectFromSliders();
  if (valRectX) valRectX.textContent = `${r.x} px`;
  if (valRectY) valRectY.textContent = `${r.y} px`;
  if (valRectW) valRectW.textContent = `${r.w} px`;
  if (valRectH) valRectH.textContent = `${r.h} px`;
}

function updateCanvaMiniCalibrator() {
  const bgUrl = pendingCanvaBgPreviewUrl || activeRaffle?.palette?.custom_bg_url || null;
  renderCanvaCalibrationPreview(
    canvaMiniPreview,
    bgUrl,
    getGridRectFromSliders(),
    Boolean(inputCanvaTransparentFree?.checked),
    { canva_width: currentCanvaWidth, canva_height: currentCanvaHeight }
  );
}

async function safeFetchJson(url, options = {}, maxRetries = 1) {
  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await authFetch(url, options);
      const rawText = await res.text();
      let parsed = {};
      try { parsed = JSON.parse(rawText); } catch { throw new Error(`HTTP ${res.status}`); }
      if (!res.ok) {
        const msg = parsed?.error || `HTTP ${res.status}`;
        if ((res.status === 502 || res.status === 503) && attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        throw new Error(msg);
      }
      return parsed;
    } catch (err) {
      lastError = err;
      if (/failed to fetch|networkerror/i.test(err.message || '') && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      throw lastError;
    }
  }
  throw lastError;
}

async function createThumbnailBase64(source, maxSize = 768, quality = 0.78) {
  if (!source) return null;
  try {
    let img;
    if (source instanceof Blob) {
      const url = URL.createObjectURL(source);
      img = await loadImgElement(url, false);
      URL.revokeObjectURL(url);
    } else if (typeof source === 'string') {
      const sep = source.includes('?') ? '&' : '?';
      img = await loadImgElement(source.startsWith('blob:') ? source : `${source}${sep}cors=1`, !source.startsWith('blob:'));
    }
    if (!img) return null;
    const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality).split(',')[1] || null;
  } catch {
    return null;
  }
}

function loadImgElement(src, useCors) {
  return new Promise((resolve) => {
    const img = new Image();
    if (useCors) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function compressFileKeepingAspectRatio(file) {
  if (!file) throw new Error('Archivo de imagen vacío.');

  let sourceImg = null;
  let cleanupUrl = null;

  try {
    if (typeof createImageBitmap === 'function' && file.type !== 'image/svg+xml') {
      try {
        sourceImg = await createImageBitmap(file);
      } catch {
        sourceImg = null;
      }
    }

    if (!sourceImg) {
      cleanupUrl = URL.createObjectURL(file);
      sourceImg = await loadImgElement(cleanupUrl, false);
    }

    if (!sourceImg) {
      throw new Error('Tu navegador no pudo abrir este formato de imagen. Intenta guardarla como PNG o JPG.');
    }

    const srcW = sourceImg.naturalWidth || sourceImg.width || 1080;
    const srcH = sourceImg.naturalHeight || sourceImg.height || 1920;
    const { width, height } = getNormalizedCanvaDimensions(srcW, srcH);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(sourceImg, 0, 0, width, height);

    if (typeof sourceImg.close === 'function') sourceImg.close();

    const webpBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.88));
    if (webpBlob && webpBlob.type === 'image/webp') {
      return { blob: webpBlob, width, height };
    }

    const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return { blob: pngBlob, width, height };
  } finally {
    if (cleanupUrl) URL.revokeObjectURL(cleanupUrl);
  }
}

function setPendingLogo(blob) {
  if (pendingLogoPreviewUrl) URL.revokeObjectURL(pendingLogoPreviewUrl);
  pendingLogoBlob = blob;
  pendingLogoPreviewUrl = URL.createObjectURL(blob);
  logoPreview.src = pendingLogoPreviewUrl;
  logoPreview.classList.remove('hidden');
}

function setPendingPrize(blob) {
  if (pendingPrizePreviewUrl) URL.revokeObjectURL(pendingPrizePreviewUrl);
  pendingPrizeBlob = blob;
  pendingPrizePreviewUrl = URL.createObjectURL(blob);
  prizePreview.src = pendingPrizePreviewUrl;
  prizePreview.classList.remove('hidden');
}

function setPendingCanvaBg(blob) {
  if (pendingCanvaBgPreviewUrl) URL.revokeObjectURL(pendingCanvaBgPreviewUrl);
  pendingCanvaBgBlob = blob;
  pendingCanvaBgPreviewUrl = URL.createObjectURL(blob);
}

function clearPendingMedia() {
  if (pendingLogoPreviewUrl) URL.revokeObjectURL(pendingLogoPreviewUrl);
  if (pendingPrizePreviewUrl) URL.revokeObjectURL(pendingPrizePreviewUrl);
  if (pendingCanvaBgPreviewUrl) URL.revokeObjectURL(pendingCanvaBgPreviewUrl);
  pendingLogoBlob = pendingLogoPreviewUrl = selectedRawLogoFile = null;
  pendingPrizeBlob = pendingPrizePreviewUrl = selectedRawPrizeFile = null;
  pendingCanvaBgBlob = pendingCanvaBgPreviewUrl = null;
  if (inputLogoFile) inputLogoFile.value = '';
  if (inputPrizeFile) inputPrizeFile.value = '';
  if (inputCanvaBgFile) inputCanvaBgFile.value = '';
  btnLogoAiFallback?.classList.add('hidden');
  btnLogoRestore?.classList.add('hidden');
  if (btnRemoveBg) btnRemoveBg.disabled = true;
  setCanvaStatus('');
  if (canvaManualDetails) canvaManualDetails.open = false;
  if (logoStatusHint) logoStatusHint.textContent = 'Al subir un logo con fondo sólido se recorta automáticamente al instante.';
}

function hydrateFormFromRaffle(r) {
  wsTitle.textContent = r.title?.trim() || 'Borrador sin título';
  wsSubtitle.textContent = `Sorteo: ${formatDrawDate(r.draw_date)} • Boleta: ${formatCurrency(r.ticket_price)} • Tablero 00–99`;

  const shareUrl = buildPublicShareUrl(r.id);
  if (publicLinkUrlEl) publicLinkUrlEl.value = shareUrl;
  if (linkOpenPublicView) linkOpenPublicView.href = buildDirectReservationUrl(r.id);

  inputTitle.value = r.title || '';
  inputPrizeName.value = (r.prize_name || '').slice(0, 120);
  updatePrizeCharCounter();
  inputTicketPrice.value = r.ticket_price || 0;
  inputLotteryInfo.value = r.lottery_info || '';
  inputCoverEmoji.value = r.cover_emoji || '🎟️';

  inputPaymentPhone.value = String(r.payment_info || '').replace(/\D/g, '').slice(0, 10);
  updatePhoneHint();
  inputDrawDate.value = r.draw_date ? String(r.draw_date).slice(0, 10) : '';

  const p = r.palette || {};
  currentCanvaWidth = Number(p.canva_width) || 1080;
  currentCanvaHeight = Number(p.canva_height) || 1920;
  syncCanvaCalibratorBounds(currentCanvaWidth, currentCanvaHeight);

  applyThreeColorsToInputs(p);
  if (inputPhoneCountry) inputPhoneCountry.value = p.phone_country || '+57';
  if (inputMarkMode) inputMarkMode.value = p.mark_mode || 'emoji';
  if (inputFontPreset) inputFontPreset.value = p.font_preset || 'moderno';
  if (inputBgStyle) inputBgStyle.value = normalizeBgStyle(p.bg_style);
  if (inputPrizeSticker) inputPrizeSticker.checked = p.prize_sticker_outline !== false;
  if (inputCanvaTransparentFree) inputCanvaTransparentFree.checked = Boolean(p.canva_transparent_free_cells);

  applyGridRectToSliders(p.grid_rect || getCenteredDefaultGridRect(currentCanvaWidth, currentCanvaHeight));
  setDesignModeUI(p.design_mode === 'canva-custom' ? 'canva-custom' : 'ai-studio');

  if (r.logo_url) {
    logoPreview.src = r.logo_url;
    logoPreview.classList.remove('hidden');
  } else logoPreview.classList.add('hidden');

  if (r.prize_image_url) {
    prizePreview.src = r.prize_image_url;
    prizePreview.classList.remove('hidden');
  } else prizePreview.classList.add('hidden');

  syncPublicLinkVisibility(r);
  clearDesignDirty();
}

function isRaffleDraft(r) {
  if (!r) return true;
  const phone = String(r.payment_info || '').replace(/\D/g, '');
  return (
    Boolean(r.is_draft) ||
    Boolean(r.palette?.is_draft) ||
    !r.title?.trim() ||
    !r.prize_name?.trim() ||
    phone.length !== 10 ||
    phone === '3000000000'
  );
}

function syncPublicLinkVisibility(r) {
  const draft = isRaffleDraft(r);
  document.querySelector('.public-link-bar')?.classList.toggle('hidden', draft);
  document.getElementById('draft-link-notice')?.classList.toggle('hidden', !draft);
}

async function uploadAsset(blob, folderName) {
  const mime = blob.type || 'image/png';
  const ext = mime === 'image/webp' ? 'webp' : mime === 'image/jpeg' ? 'jpg' : 'png';
  const path = `${currentUser.id}/${activeRaffle.id}-${folderName}-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from(STORAGE_BUCKET).upload(path, blob, { contentType: mime, upsert: true });
  if (error) throw error;
  return supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path).data.publicUrl;
}

function buildCurrentPaletteFromForm(overrides = {}) {
  const derived = deriveFullPalette(colorBg.value, colorPrimary.value, colorAccent.value);
  return {
    ...MASTER_PALETTE_DEFAULTS,
    ...(activeRaffle?.palette || {}),
    ...derived,
    template_id: activeRaffle?.palette?.template_id || DEFAULT_TEMPLATE_ID,
    design_mode: activeDesignMode,
    mark_mode: inputMarkMode ? inputMarkMode.value : 'emoji',
    start_at_one: false,
    font_preset: inputFontPreset ? inputFontPreset.value : 'moderno',
    bg_style: inputBgStyle ? normalizeBgStyle(inputBgStyle.value) : 'spotlight-bokeh',
    prize_sticker_outline: inputPrizeSticker ? inputPrizeSticker.checked : true,
    phone_country: inputPhoneCountry ? inputPhoneCountry.value : '+57',
    custom_bg_url: activeRaffle?.palette?.custom_bg_url || null,
    canva_width: currentCanvaWidth,
    canva_height: currentCanvaHeight,
    canva_transparent_free_cells: Boolean(inputCanvaTransparentFree?.checked),
    grid_rect: getGridRectFromSliders(),
    hide_watermark: Boolean(activeRaffle?.palette?.hide_watermark),
    ...overrides
  };
}

function getLiveRaffleForCanvas() {
  if (!activeRaffle) return null;
  if (isCollaboratorRole) return activeRaffle;

  const dateVal = inputDrawDate.value;
  const isoDate = dateVal ? `${dateVal}T12:00:00.000Z` : activeRaffle.draw_date;
  const phoneDigits = inputPaymentPhone.value.replace(/\D/g, '').slice(0, 10);

  return {
    ...activeRaffle,
    title: inputTitle.value.trim() || activeRaffle.title,
    prize_name: inputPrizeName.value.trim(),
    ticket_price: Number(inputTicketPrice.value) || 0,
    total_numbers: TOTAL_TICKETS,
    draw_date: isoDate,
    lottery_info: inputLotteryInfo.value.trim(),
    payment_info: phoneDigits || activeRaffle.payment_info,
    cover_emoji: extractLastGrapheme(inputCoverEmoji.value) || '🎟️',
    logo_url: pendingLogoPreviewUrl || activeRaffle.logo_url,
    prize_image_url: pendingPrizePreviewUrl || activeRaffle.prize_image_url,
    palette: buildCurrentPaletteFromForm({
      custom_bg_url: pendingCanvaBgPreviewUrl || activeRaffle.palette?.custom_bg_url || null
    })
  };
}

async function deleteActiveRaffle() {
  if (!activeRaffle || isCollaboratorRole) return;
  if (!window.confirm(`¿Eliminar definitivamente la rifa "${activeRaffle.title || 'esta rifa'}" y todas sus boletas?`)) return;
  const { error } = await supabase.from('raffles').delete().eq('id', activeRaffle.id);
  if (error) {
    showToast(`Error al eliminar: ${error.message}`, 'error');
    return;
  }
  showToast('Rifa eliminada.');
  syncUrlState(null, null);
  await loadUserRaffles(currentUser);
}

function showDashboard(clearUrl = true) {
  workspaceView.classList.add('hidden');
  btnBackDashboard.classList.add('hidden');
  dashboardView.classList.remove('hidden');
  clearDesignDirty();
  if (clearUrl) syncUrlState(null, null);
}

function switchTab(tabName) {
  activeTabName = tabName;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const isActive = btn.dataset.tab === tabName;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
  });

  if (stickySaveBar) {
    const showSticky = tabName === 'design' && hasUnsavedDesignChanges && !isCollaboratorRole;
    stickySaveBar.classList.toggle('hidden', !showSticky);
  }

  if (activeRaffle) syncUrlState(activeRaffle.id, tabName);
  if (tabName === 'posts') redrawCurrentPost();
}

async function redrawCurrentPost() {
  const liveRaffle = getLiveRaffleForCanvas();
  if (!liveRaffle) return;
  await renderPost(activePostMode, postCanvas, liveRaffle, getTicketsMap(), {
    qrUrl: buildDirectReservationUrl(liveRaffle.id)
  });
}

async function generateWhatsappCopy() {
  const liveRaffle = getLiveRaffleForCanvas();
  if (!liveRaffle) return;
  const ticketsMap = getTicketsMap();
  const unpaidNumbers = [];
  ticketsMap.forEach((t, num) => {
    if (!t.is_paid) unpaidNumbers.push(String(num).padStart(2, '0'));
  });

  const availableCount = Math.max(0, TOTAL_TICKETS - ticketsMap.size);
  const winnerTicket = liveRaffle.winner_number != null ? ticketsMap.get(Number(liveRaffle.winner_number)) : null;
  const winnerDisplay = liveRaffle.winner_number != null ? String(Number(liveRaffle.winner_number)).padStart(2, '0') : '--';
  const contactPhone = `${liveRaffle.palette?.phone_country || '+57'} ${liveRaffle.payment_info || ''}`.trim();
  const shareUrl = buildPublicShareUrl(liveRaffle.id);

  btnGenerateCopy.disabled = true;
  btnGenerateCopy.textContent = 'Redactando...';

  try {
    const data = await safeFetchJson('/api/generate-copy', {
      method: 'POST',
      body: JSON.stringify({
        mode: activePostMode,
        title: liveRaffle.title,
        prize: liveRaffle.prize_name,
        prizeName: liveRaffle.prize_name,
        price: formatCurrency(liveRaffle.ticket_price),
        ticketPrice: liveRaffle.ticket_price,
        drawDate: formatDrawDate(liveRaffle.draw_date),
        lottery: liveRaffle.lottery_info,
        lotteryInfo: liveRaffle.lottery_info,
        paymentInfo: contactPhone,
        availableCount,
        unpaidNumbers,
        winnerNumber: winnerDisplay,
        winnerName: winnerTicket?.buyer_name || null,
        publicUrl: shareUrl
      })
    });
    aiCopyOutput.value = data.copy || data.text || '';
    showToast('Mensaje generado con Gemini.');
  } catch {
    if (activePostMode === 'collection') {
      aiCopyOutput.value = `⚠️ ¡Aviso importante! Nuestra rifa "${liveRaffle.title}" juega el ${formatDrawDate(liveRaffle.draw_date)}.\nRecuerda: ¡Boleta sin pagar no participa!\n📲 Confirma tu pago al ${contactPhone}.`;
    } else if (activePostMode === 'winner') {
      aiCopyOutput.value = `🏆 ¡Tenemos ganador en ${liveRaffle.title}!\n🎉 Número ganador: #${winnerDisplay} — ${winnerTicket?.buyer_name || 'Por confirmar'}.\n¡Gracias a todos por participar!`;
    } else {
      aiCopyOutput.value = `🎟️ ¡${liveRaffle.title}! Participa por: ${liveRaffle.prize_name}\n💰 Valor: ${formatCurrency(liveRaffle.ticket_price)} el número (00 al 99).\n📅 Juega el ${formatDrawDate(liveRaffle.draw_date)} (${liveRaffle.lottery_info || 'Lotería oficial'}).\n🔗 Elige y aparta tus números aquí: ${shareUrl}\n🔥 ¡Quedan solo ${availableCount} disponibles!`;
    }
    showToast('Plantilla de mensaje lista.', 'warn');
  } finally {
    btnGenerateCopy.disabled = false;
    btnGenerateCopy.textContent = '✨ Redactar con IA';
  }
}

function escapeHtml(str = '') {
  return String(str ?? '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[m]));
}
