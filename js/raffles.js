import { supabase, STORAGE_BUCKET, showToast, formatCurrency, formatDrawDate } from './supabaseClient.js';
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
  normalizeGridRect,
  loadFontPreset
} from './templates.js';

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
let activePostMode = 'sales';
let activeDesignMode = 'ai-studio';
let emojiPickerInitialized = false;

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

// Workspace header + barra de enlace público (Fase 14)
const wsTitle = document.getElementById('workspace-raffle-title');
const wsSubtitle = document.getElementById('workspace-raffle-subtitle');
const btnDeleteRaffle = document.getElementById('btn-delete-raffle');
const publicLinkUrlEl = document.getElementById('public-link-url');
const btnCopyPublicLink = document.getElementById('btn-copy-public-link');
const linkOpenPublicView = document.getElementById('link-open-public-view');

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

// Modo de diseño y bloques condicionales
const modeButtons = document.querySelectorAll('.mode-option');
const aiStudioFields = document.getElementById('ai-studio-fields');
const canvaCustomFields = document.getElementById('canva-custom-fields');

// Controles compartidos y 3 colores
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

// Controles Logo
const inputLogoFile = document.getElementById('input-logo-file');
const logoPreview = document.getElementById('logo-preview');
const logoStatusHint = document.getElementById('logo-status-hint');
const btnLogoAiFallback = document.getElementById('btn-logo-ai-fallback');
const btnLogoRestore = document.getElementById('btn-logo-restore');
const logoBgProgressWrap = document.getElementById('logo-bg-progress-wrap');
const logoBgProgressBar = document.getElementById('logo-bg-progress-bar');
const logoBgProgressText = document.getElementById('logo-bg-progress-text');

// Controles Premio
const inputPrizeFile = document.getElementById('input-prize-file');
const prizePreview = document.getElementById('prize-preview');
const btnRemoveBg = document.getElementById('btn-remove-bg');
const bgProgressWrap = document.getElementById('bg-progress-wrap');
const bgProgressBar = document.getElementById('bg-progress-bar');
const bgProgressText = document.getElementById('bg-progress-text');

// Controles Modo Canva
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

// Posts Canvas & Copy WhatsApp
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

  document.getElementById('btn-new-raffle').addEventListener('click', createNewRaffle);
  document.getElementById('btn-empty-new-raffle').addEventListener('click', createNewRaffle);
  btnBackDashboard.addEventListener('click', showDashboard);
  btnDeleteRaffle.addEventListener('click', deleteActiveRaffle);

  // Copiar enlace público de reserva (Fase 14)
  btnCopyPublicLink?.addEventListener('click', async () => {
    if (!activeRaffle) return;
    const url = buildPublicReservationUrl(activeRaffle.id);
    const ok = await copyTextSafe(url);
    showToast(ok ? 'Enlace público de reserva copiado.' : 'No se pudo copiar el enlace.', ok ? 'success' : 'error');
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  inputPrizeName.addEventListener('input', updatePrizeCharCounter);

  inputPaymentPhone.addEventListener('input', () => {
    const clean = inputPaymentPhone.value.replace(/\D/g, '').slice(0, 10);
    if (inputPaymentPhone.value !== clean) inputPaymentPhone.value = clean;
    updatePhoneHint();
  });

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => setDesignModeUI(btn.dataset.designMode));
  });

  // Emoji libre + catálogo completo
  inputCoverEmoji.addEventListener('input', (e) => {
    if (e.isComposing) return;
    const raw = inputCoverEmoji.value;
    if (!raw.trim()) return;
    const lastEmoji = extractLastGrapheme(raw);
    if (lastEmoji && inputCoverEmoji.value !== lastEmoji) {
      inputCoverEmoji.value = lastEmoji;
    }
  });

  inputCoverEmoji.addEventListener('blur', () => {
    if (!inputCoverEmoji.value.trim()) inputCoverEmoji.value = '🎟️';
  });

  document.querySelectorAll('.emoji-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      inputCoverEmoji.value = chip.dataset.emoji;
    });
  });

  btnOpenEmojiPicker?.addEventListener('click', openEmojiModal);
  btnCloseEmojiModal?.addEventListener('click', closeEmojiModal);
  emojiModal?.addEventListener('click', (e) => {
    if (e.target === emojiModal) closeEmojiModal();
  });

  inputFontPreset?.addEventListener('change', () => {
    loadFontPreset(inputFontPreset.value);
  });

  btnExtractColors?.addEventListener('click', () => runCombinedColorExtraction(true));

  // Logo: detección perimetral + varita mágica BFS
  inputLogoFile.addEventListener('change', async (e) => {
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
        logoStatusHint.textContent = '✨ Fondo recortado automáticamente. Si es una foto compleja, usa "Probar recorte IA".';
        showToast('Fondo del logotipo recortado automáticamente.');
      }
      await runCombinedColorExtraction(false);
    } catch {
      const fallback = await resizeImageIfNeeded(file, 640);
      setPendingLogo(fallback);
      logoStatusHint.textContent = 'Logo cargado. Puedes probar el recorte IA si lo necesitas.';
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
      showToast('Recorte IA aplicado al logotipo.');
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
    showToast('Logotipo original restaurado.');
    await runCombinedColorExtraction(false);
  });

  // Premio: subida + IA + extracción 3 colores
  inputPrizeFile.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    selectedRawPrizeFile = file;
    const resized = await resizeImageIfNeeded(file, 1000);
    setPendingPrize(resized);
    btnRemoveBg.disabled = false;
    await runCombinedColorExtraction(false);
  });

  btnRemoveBg.addEventListener('click', async () => {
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
      showToast('Fondo del premio eliminado. Paleta actualizada.');
      await runCombinedColorExtraction(false);
    } catch (err) {
      showToast(`No se pudo recortar el fondo: ${err.message}`, 'error');
    } finally {
      btnRemoveBg.disabled = false;
      setTimeout(() => bgProgressWrap.classList.add('hidden'), 1800);
    }
  });

  // Modo Canva: detección Visión IA + 3 colores del marco
  inputCanvaBgFile?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressFileTo9x16Blob(file, 1080, 1920);
      setPendingCanvaBg(compressed);
      updateCanvaMiniCalibrator();
      await detectCanvaGridAndColors(compressed);
    } catch (err) {
      showToast(`No se pudo procesar la imagen de Canva: ${err.message}`, 'error');
    }
  });

  btnRedetectCanvaGrid?.addEventListener('click', async () => {
    const source = pendingCanvaBgBlob || activeRaffle?.palette?.custom_bg_url;
    if (!source) {
      showToast('Primero sube tu imagen base de Canva (9:16).', 'warn');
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
    applyGridRectToSliders(DEFAULT_GRID_RECT);
    updateCanvaMiniCalibrator();
    const source = pendingCanvaBgBlob || activeRaffle?.palette?.custom_bg_url;
    if (source) await extractCanvaFrameColors(source, DEFAULT_GRID_RECT);
    showToast('Recuadro restablecido al centro 1000×1000.');
  });

  btnGoPostsPreview?.addEventListener('click', () => switchTab('posts'));

  raffleForm.addEventListener('submit', saveActiveRaffle);

  document.querySelectorAll('.post-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.post-mode-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activePostMode = btn.dataset.mode;
      redrawCurrentPost();
    });
  });

  btnRefreshCanvas.addEventListener('click', redrawCurrentPost);

  btnDownloadPng.addEventListener('click', async () => {
    if (!activeRaffle) return;
    await redrawCurrentPost();
    const slug = (inputTitle.value.trim() || activeRaffle.title).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadCanvasPNG(postCanvas, `rifamatic-${slug}-${activePostMode}-9x16.png`);
    showToast('Imagen PNG (1080×1920) descargada.');
  });

  // Compartir directo sin pasar por galería — Web Share API (Fase 14)
  btnSharePng?.addEventListener('click', sharePostDirectly);

  btnGenerateCopy.addEventListener('click', generateWhatsappCopy);
  btnCopyWhatsapp.addEventListener('click', async () => {
    if (!aiCopyOutput.value.trim()) return;
    const ok = await copyTextSafe(aiCopyOutput.value);
    showToast(ok ? 'Mensaje copiado al portapapeles.' : 'No se pudo copiar.', ok ? 'success' : 'error');
  });
}

/* ============================================================================
 * COMPARTIR DIRECTO (WEB SHARE API) Y ENLACE PÚBLICO (FASE 14)
 * ========================================================================== */

function buildPublicReservationUrl(raffleId) {
  return `${window.location.origin}/reservar.html?id=${raffleId}`;
}

async function sharePostDirectly() {
  const liveRaffle = getLiveRaffleForCanvas();
  if (!liveRaffle) return;

  btnSharePng.disabled = true;
  btnSharePng.textContent = '📤 Preparando...';

  try {
    await redrawCurrentPost();
    const slug = (liveRaffle.title || 'rifa').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const filename = `rifamatic-${slug}-${activePostMode}-9x16.png`;
    const pngFile = await canvasToPngFile(postCanvas, filename);

    const canNativeShare =
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [pngFile] });

    if (canNativeShare) {
      const publicUrl = buildPublicReservationUrl(liveRaffle.id);
      const shareText = activePostMode === 'sales'
        ? `🎟️ ${liveRaffle.title} — Aparta tu número aquí: ${publicUrl}`
        : activePostMode === 'collection'
          ? `⏰ ${liveRaffle.title} — Recordatorio: boleta sin pagar no participa.`
          : `🏆 ¡Tenemos ganador en ${liveRaffle.title}!`;

      await navigator.share({
        files: [pngFile],
        title: liveRaffle.title,
        text: shareText
      });
    } else {
      downloadCanvasPNG(postCanvas, filename);
      showToast('Tu navegador no permite compartir directo; descargamos el PNG para que lo subas.', 'warn');
    }
  } catch (err) {
    if (err?.name !== 'AbortError') {
      showToast(`No se pudo compartir: ${err.message}`, 'error');
    }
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
  } catch {
    // Fallback
  }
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
 * CATÁLOGO COMPLETO DE EMOJIS
 * ========================================================================== */

async function openEmojiModal() {
  emojiModal.classList.remove('hidden');
  if (emojiPickerInitialized) return;
  emojiPickerInitialized = true;

  emojiPickerHost.innerHTML = '<p class="small muted">Cargando catálogo completo de emojis...</p>';

  try {
    await Promise.race([
      import('https://cdn.jsdelivr.net/npm/emoji-picker-element@1/+esm'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4500))
    ]);

    const picker = document.createElement('emoji-picker');
    picker.classList.add('dark');
    picker.addEventListener('emoji-click', (e) => {
      const chosen = e.detail?.unicode;
      if (chosen) {
        inputCoverEmoji.value = chosen;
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
    section.innerHTML = `<h4>${catName}</h4>`;

    const grid = document.createElement('div');
    grid.className = 'fallback-emoji-grid';

    emojis.forEach((emo) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'fallback-emoji-btn';
      b.textContent = emo;
      b.addEventListener('click', () => {
        inputCoverEmoji.value = emo;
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

/* ============================================================================
 * MODO CANVA: DETECCIÓN DE GRILLA CON VISIÓN IA + EXTRACCIÓN DEL MARCO
 * ========================================================================== */

async function detectCanvaGridAndColors(source) {
  setCanvaStatus('🔍 Detectando ubicación de la grilla y colores de tu diseño...');
  btnRedetectCanvaGrid.disabled = true;

  let detectedRect = { ...DEFAULT_GRID_RECT };
  let detectionOk = false;

  try {
    const thumbBase64 = await createThumbnailBase64(source, 768, 0.78);
    if (!thumbBase64) throw new Error('No se pudo preparar la miniatura para analizar.');

    const data = await safeFetchJson('/api/ai-detect-grid', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: thumbBase64 })
    });

    if (data?.found && Array.isArray(data.box_2d) && data.box_2d.length === 4) {
      const [ymin, xmin, ymax, xmax] = data.box_2d;
      const candidate = {
        x: Math.round((xmin / 1000) * 1080),
        y: Math.round((ymin / 1000) * 1920),
        w: Math.round(((xmax - xmin) / 1000) * 1080),
        h: Math.round(((ymax - ymin) / 1000) * 1920)
      };

      const isCoherent =
        candidate.w >= 260 &&
        candidate.h >= 260 &&
        candidate.x >= 0 &&
        candidate.y >= 0 &&
        candidate.x + candidate.w <= 1080 &&
        candidate.y + candidate.h <= 1920;

      if (isCoherent) {
        detectedRect = candidate;
        detectionOk = true;
        applyGridRectToSliders(detectedRect);
        if (inputCanvaTransparentFree) {
          inputCanvaTransparentFree.checked = Boolean(data.has_numbers_drawn);
        }
      }
    }

    if (detectionOk) {
      setCanvaStatus(
        `✅ Grilla ubicada (${detectedRect.w}×${detectedRect.h} px)${data.has_numbers_drawn ? ' · Números ya dibujados detectados' : ' · Recuadro vacío detectado'}.`
      );
      showToast('✨ Grilla y colores de tu diseño Canva detectados.');
    } else {
      applyGridRectToSliders(DEFAULT_GRID_RECT);
      if (canvaManualDetails) canvaManualDetails.open = true;
      setCanvaStatus('ℹ️ No se detectó una tabla exacta. Ajusta los sliders manualmente si lo necesitas.');
      showToast('Usamos el centro 1000×1000 por defecto. Puedes afinarlo en "Ajuste fino manual".', 'warn');
    }
  } catch (err) {
    applyGridRectToSliders(DEFAULT_GRID_RECT);
    if (canvaManualDetails) canvaManualDetails.open = true;
    setCanvaStatus(`⚠️ Detección automática omitida (${err.message}). Usa el ajuste manual abajo.`);
    showToast('No se pudo contactar la Visión IA; puedes ajustar la grilla manualmente.', 'warn');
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
  } catch {
    // Silencioso
  }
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

/* ============================================================================
 * GUARDADO RÁPIDO Y PREDECIBLE
 * ========================================================================== */

async function saveActiveRaffle(e) {
  e.preventDefault();
  if (!activeRaffle) return;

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

  if (!isCanva && (prizeDesc.length < 100 || prizeDesc.length > 120)) {
    showToast(`La descripción del premio debe tener entre 100 y 120 caracteres (tienes ${prizeDesc.length}).`, 'warn');
    inputPrizeName.focus();
    return;
  }

  if (phoneDigits.length !== 10) {
    showToast('El celular de Contacto y Pagos debe tener exactamente 10 dígitos numéricos.', 'warn');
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

  try {
    let logoUrl = activeRaffle.logo_url;
    let prizeImageUrl = activeRaffle.prize_image_url;
    let customBgUrl = activeRaffle.palette?.custom_bg_url || null;

    if (pendingLogoBlob) {
      logoUrl = await uploadAsset(pendingLogoBlob, 'logo');
    }
    if (pendingPrizeBlob) {
      prizeImageUrl = await uploadAsset(pendingPrizeBlob, 'prize');
    }
    if (pendingCanvaBgBlob) {
      customBgUrl = await uploadAsset(pendingCanvaBgBlob, 'canva-bg');
    }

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
      palette: buildCurrentPaletteFromForm({ custom_bg_url: customBgUrl })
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
    await loadTicketsForRaffle(data);
    showToast('✅ Cambios guardados correctamente.');
  } catch (err) {
    showToast(`Error al guardar: ${err.message}`, 'error');
  } finally {
    btnSaveRaffle.disabled = false;
    btnSaveRaffle.textContent = '💾 Guardar cambios de la rifa';
  }
}

/* ============================================================================
 * HELPERS DE EXTRACCIÓN, VALIDACIÓN, CALIBRADOR Y CRUD
 * ========================================================================== */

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
    const label = sources.length === 2 ? 'Logo + Premio' : (logoSource ? 'Logo' : 'Premio');
    showToast(`🎨 Paleta de 3 colores extraída (${label}).`);
  } catch (err) {
    if (manual) showToast(`No se pudo extraer la paleta: ${err.message}`, 'warn');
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

  if (len >= 100 && len <= 120) {
    prizeCharCounter.textContent = `✅ ${len} / 120 caracteres · Ideal para 6 renglones equilibrados`;
    prizeCharCounter.classList.add('valid');
  } else if (len < 100) {
    const missing = 100 - len;
    prizeCharCounter.textContent = `⚠️ ${len} / 120 caracteres · Faltan ${missing} para el rango ideal (100–120)`;
    prizeCharCounter.classList.add('warn');
  } else {
    prizeCharCounter.textContent = `${len} / 120 caracteres`;
  }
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

  modeButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.designMode === activeDesignMode);
  });

  const isCanva = activeDesignMode === 'canva-custom';
  aiStudioFields?.classList.toggle('hidden', isCanva);
  canvaCustomFields?.classList.toggle('hidden', !isCanva);
  btnExtractColors?.classList.toggle('hidden', isCanva);

  if (isCanva) {
    updateCanvaMiniCalibrator();
  }
}

function getGridRectFromSliders() {
  return normalizeGridRect({
    x: Number(sliderRectX?.value),
    y: Number(sliderRectY?.value),
    w: Number(sliderRectW?.value),
    h: Number(sliderRectH?.value)
  });
}

function applyGridRectToSliders(rect) {
  const r = normalizeGridRect(rect);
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
    Boolean(inputCanvaTransparentFree?.checked)
  );
}

async function safeFetchJson(url, options, maxRetries = 1) {
  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, options);
      const rawText = await res.text();
      let parsed = {};
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new Error(`HTTP ${res.status}: ${rawText.slice(0, 120)}`);
      }
      if (!res.ok) {
        const msg = parsed?.error || `HTTP ${res.status}`;
        const isTransient = res.status === 502 || res.status === 503 || /high demand|overloaded/i.test(msg);
        if (isTransient && attempt < maxRetries) {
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
      const src = source.startsWith('blob:') ? source : `${source}${sep}cors=1`;
      img = await loadImgElement(src, !source.startsWith('blob:'));
    }
    if (!img) return null;

    const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    return dataUrl.split(',')[1] || null;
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

async function compressFileTo9x16Blob(file, targetW = 1080, targetH = 1920) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImgElement(url, false);
    if (!img) throw new Error('No se pudo leer la imagen seleccionada.');

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');

    const srcW = img.naturalWidth || img.width || targetW;
    const srcH = img.naturalHeight || img.height || targetH;
    const scale = Math.max(targetW / srcW, targetH / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    ctx.drawImage(img, (targetW - drawW) / 2, (targetH - drawH) / 2, drawW, drawH);

    const webpBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.88));
    if (webpBlob && webpBlob.type === 'image/webp') return webpBlob;
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  } finally {
    URL.revokeObjectURL(url);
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

export function resetRafflesState() {
  currentUser = null;
  rafflesList = [];
  activeRaffle = null;
}

export async function loadUserRaffles(user) {
  currentUser = user;
  showDashboard();

  const { data, error } = await supabase
    .from('raffles')
    .select('*, tickets(is_paid)')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) {
    showToast(`Error cargando rifas: ${error.message}`, 'error');
    return;
  }

  rafflesList = data || [];
  renderDashboard();
}

function renderDashboard() {
  rafflesGrid.innerHTML = '';
  rafflesEmpty.classList.toggle('hidden', rafflesList.length > 0);

  rafflesList.forEach((raffle) => {
    const tickets = raffle.tickets || [];
    const paidCount = tickets.filter((t) => t.is_paid).length;
    const soldCount = tickets.length;
    const pct = Math.min(100, Math.round((paidCount / TOTAL_TICKETS) * 100));
    const revenue = paidCount * Number(raffle.ticket_price || 0);

    const card = document.createElement('article');
    card.className = 'raffle-card';
    card.innerHTML = `
      <div class="raffle-card-head">
        <h3>${raffle.cover_emoji} ${escapeHtml(raffle.title)}</h3>
        <span class="small muted">${paidCount}/${TOTAL_TICKETS} pagadas</span>
      </div>
      <p class="muted small">${escapeHtml(raffle.prize_name)}</p>
      <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      <div class="row-between small">
        <span>Recaudo: <strong>${formatCurrency(revenue)}</strong></span>
        <span class="muted">Apartadas: ${soldCount - paidCount}</span>
      </div>
      <div class="small muted">📅 ${formatDrawDate(raffle.draw_date)}</div>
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
      title: 'Nueva Rifa',
      prize_name: 'Gran premio especial listo para entregar al ganador oficial. Participa hoy mismo y asegura tus números favoritos.',
      ticket_price: 10000,
      draw_date: `${futureDate}T12:00:00.000Z`,
      lottery_info: 'Dos últimas cifras Lotería de Boyacá',
      payment_info: '3000000000',
      total_numbers: TOTAL_TICKETS,
      cover_emoji: '🎟️',
      palette: { ...MASTER_PALETTE_DEFAULTS, grid_rect: { ...DEFAULT_GRID_RECT } }
    })
    .select()
    .single();

  if (error) {
    showToast(`No se pudo crear la rifa: ${error.message}`, 'error');
    return;
  }

  showToast('Rifa creada (tablero 00–99). Personaliza y guarda.');
  await openRaffleWorkspace(data.id);
}

async function openRaffleWorkspace(raffleId) {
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
  clearPendingMedia();
  hydrateFormFromRaffle(data);
  await loadTicketsForRaffle(data);

  dashboardView.classList.add('hidden');
  workspaceView.classList.remove('hidden');
  btnBackDashboard.classList.remove('hidden');
  switchTab('design');
}

function clearPendingMedia() {
  if (pendingLogoPreviewUrl) URL.revokeObjectURL(pendingLogoPreviewUrl);
  if (pendingPrizePreviewUrl) URL.revokeObjectURL(pendingPrizePreviewUrl);
  if (pendingCanvaBgPreviewUrl) URL.revokeObjectURL(pendingCanvaBgPreviewUrl);

  pendingLogoBlob = null;
  pendingLogoPreviewUrl = null;
  selectedRawLogoFile = null;
  pendingPrizeBlob = null;
  pendingPrizePreviewUrl = null;
  selectedRawPrizeFile = null;
  pendingCanvaBgBlob = null;
  pendingCanvaBgPreviewUrl = null;

  inputLogoFile.value = '';
  inputPrizeFile.value = '';
  if (inputCanvaBgFile) inputCanvaBgFile.value = '';
  btnLogoAiFallback?.classList.add('hidden');
  btnLogoRestore?.classList.add('hidden');
  btnRemoveBg.disabled = true;
  setCanvaStatus('');
  if (canvaManualDetails) canvaManualDetails.open = false;
  logoStatusHint.textContent = 'Al subir un logo con fondo sólido se recorta automáticamente al instante.';
}

function hydrateFormFromRaffle(r) {
  wsTitle.textContent = r.title;
  wsSubtitle.textContent = `Sorteo: ${formatDrawDate(r.draw_date)} • Boleta: ${formatCurrency(r.ticket_price)} • Tablero 00–99`;

  // Actualiza barra de enlace público de reserva (Fase 14)
  const publicUrl = buildPublicReservationUrl(r.id);
  if (publicLinkUrlEl) publicLinkUrlEl.value = publicUrl;
  if (linkOpenPublicView) linkOpenPublicView.href = publicUrl;

  inputTitle.value = r.title || '';
  inputPrizeName.value = (r.prize_name || '').slice(0, 120);
  updatePrizeCharCounter();

  inputTicketPrice.value = r.ticket_price || 0;
  inputLotteryInfo.value = r.lottery_info || '';
  inputCoverEmoji.value = r.cover_emoji || '🎟️';

  const cleanPhone = String(r.payment_info || '').replace(/\D/g, '').slice(0, 10);
  inputPaymentPhone.value = cleanPhone;
  updatePhoneHint();

  inputDrawDate.value = r.draw_date ? String(r.draw_date).slice(0, 10) : '';

  const p = r.palette || {};
  applyThreeColorsToInputs(p);

  if (inputPhoneCountry) inputPhoneCountry.value = p.phone_country || '+57';
  if (inputMarkMode) inputMarkMode.value = p.mark_mode === 'tint-fill' ? 'tint-fill' : 'emoji';
  if (inputFontPreset) inputFontPreset.value = p.font_preset || 'moderno';
  if (inputBgStyle) inputBgStyle.value = normalizeBgStyle(p.bg_style);
  if (inputPrizeSticker) inputPrizeSticker.checked = p.prize_sticker_outline !== false;
  if (inputCanvaTransparentFree) inputCanvaTransparentFree.checked = Boolean(p.canva_transparent_free_cells);

  applyGridRectToSliders(p.grid_rect || DEFAULT_GRID_RECT);
  setDesignModeUI(p.design_mode === 'canva-custom' ? 'canva-custom' : 'ai-studio');

  if (r.logo_url) {
    logoPreview.src = r.logo_url;
    logoPreview.classList.remove('hidden');
  } else {
    logoPreview.classList.add('hidden');
  }

  if (r.prize_image_url) {
    prizePreview.src = r.prize_image_url;
    prizePreview.classList.remove('hidden');
  } else {
    prizePreview.classList.add('hidden');
  }
}

async function uploadAsset(blob, folderName) {
  const mime = blob.type || 'image/png';
  const ext = mime === 'image/webp' ? 'webp' : mime === 'image/jpeg' ? 'jpg' : 'png';
  const path = `${currentUser.id}/${activeRaffle.id}-${folderName}-${Date.now()}.${ext}`;
  const { error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(path, blob, { contentType: mime, upsert: true });

  if (error) throw error;
  const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path);
  return data.publicUrl;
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
    canva_transparent_free_cells: Boolean(inputCanvaTransparentFree?.checked),
    grid_rect: getGridRectFromSliders(),
    // Preserva bandera de marca de agua sin exponerla en el formulario
    hide_watermark: Boolean(activeRaffle?.palette?.hide_watermark),
    ...overrides
  };
}

function getLiveRaffleForCanvas() {
  if (!activeRaffle) return null;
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
  if (!activeRaffle) return;
  const confirmed = window.confirm(`¿Eliminar definitivamente la rifa "${activeRaffle.title}" y todas sus boletas?`);
  if (!confirmed) return;

  const { error } = await supabase.from('raffles').delete().eq('id', activeRaffle.id);
  if (error) {
    showToast(`Error al eliminar: ${error.message}`, 'error');
    return;
  }

  showToast('Rifa eliminada.');
  await loadUserRaffles(currentUser);
}

function showDashboard() {
  workspaceView.classList.add('hidden');
  btnBackDashboard.classList.add('hidden');
  dashboardView.classList.remove('hidden');
}

function switchTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const isActive = btn.dataset.tab === tabName;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  });

  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
  });

  if (tabName === 'posts') {
    redrawCurrentPost();
  }
}

async function redrawCurrentPost() {
  const liveRaffle = getLiveRaffleForCanvas();
  if (!liveRaffle) return;
  await renderPost(activePostMode, postCanvas, liveRaffle, getTicketsMap());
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
  const winnerDisplay = liveRaffle.winner_number != null
    ? String(Number(liveRaffle.winner_number)).padStart(2, '0')
    : '--';
  const contactPhone = `${liveRaffle.palette?.phone_country || '+57'} ${liveRaffle.payment_info || ''}`.trim();
  const publicUrl = buildPublicReservationUrl(liveRaffle.id);

  btnGenerateCopy.disabled = true;
  btnGenerateCopy.textContent = 'Redactando...';

  try {
    const data = await safeFetchJson('/api/generate-copy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: activePostMode,
        title: liveRaffle.title,
        prize: liveRaffle.prize_name,
        price: formatCurrency(liveRaffle.ticket_price),
        drawDate: formatDrawDate(liveRaffle.draw_date),
        lottery: liveRaffle.lottery_info,
        paymentInfo: contactPhone,
        availableCount,
        unpaidNumbers,
        winnerNumber: winnerDisplay,
        winnerName: winnerTicket?.buyer_name || null
      })
    });
    aiCopyOutput.value = data.copy;
    showToast('Mensaje generado con Gemini.');
  } catch {
    if (activePostMode === 'sales') {
      aiCopyOutput.value = `🎟️ ¡${liveRaffle.title}! Participa por: ${liveRaffle.prize_name}\n💰 Valor: ${formatCurrency(liveRaffle.ticket_price)} el número (00 al 99).\n📅 Juega el ${formatDrawDate(liveRaffle.draw_date)} (${liveRaffle.lottery_info || 'Lotería oficial'}).\n📲 Contacto/Pagos: ${contactPhone}\n🔗 Elige y aparta tus números aquí: ${publicUrl}\n🔥 ¡Quedan solo ${availableCount} disponibles!`;
    } else if (activePostMode === 'collection') {
      aiCopyOutput.value = `⚠️ ¡Aviso importante! Nuestra rifa "${liveRaffle.title}" juega el ${formatDrawDate(liveRaffle.draw_date)}.\nRecuerda: ¡Boleta sin pagar no participa!\n📲 Confirma tu pago al ${contactPhone}.`;
    } else {
      aiCopyOutput.value = `🏆 ¡Tenemos ganador en ${liveRaffle.title}!\n🎉 Número ganador: #${winnerDisplay} — ${winnerTicket?.buyer_name || 'Por confirmar'}.\n¡Gracias a todos por participar!`;
    }
    showToast('Plantilla de mensaje lista.', 'warn');
  } finally {
    btnGenerateCopy.disabled = false;
    btnGenerateCopy.textContent = '✨ Redactar con IA';
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}
