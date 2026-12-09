import { supabase, STORAGE_BUCKET, showToast, formatCurrency, formatDrawDate } from './supabaseClient.js';
import { removeImageBackground, hasTransparency, removeWhiteBackground, resizeImageIfNeeded } from './bgRemoval.js';
import { extractPaletteFromImages } from './colorExtractor.js';
import { initTicketsModule, loadTicketsForRaffle, getTicketsMap } from './tickets.js';
import { renderPost, renderCanvaCalibrationPreview, downloadCanvasPNG } from './canvasEngine.js';
import { DEFAULT_TEMPLATE_ID, DEFAULT_GRID_RECT, MASTER_PALETTE_DEFAULTS, normalizeGridRect, loadFontPreset } from './templates.js';

const TOTAL_TICKETS = 100;

let currentUser = null;
let rafflesList = [];
let activeRaffle = null;
let activePostMode = 'sales';
let activeDesignMode = 'ai-studio';

// Medios temporales locales antes de subir a Supabase Storage
let pendingLogoBlob = null;
let pendingLogoPreviewUrl = null;
let selectedRawLogoFile = null;

let pendingPrizeBlob = null;
let pendingPrizePreviewUrl = null;
let selectedRawPrizeFile = null;

let pendingCanvaBgBlob = null;
let pendingCanvaBgPreviewUrl = null;

// Estado en memoria para IA y deshacer tras guardar
let liveAiOverlayPaths = [];
let liveAiBgGenerations = 0;
let lastPreAiSaveSnapshot = null;

// Vistas
const dashboardView = document.getElementById('dashboard-view');
const workspaceView = document.getElementById('workspace-view');
const btnBackDashboard = document.getElementById('btn-back-dashboard');
const rafflesGrid = document.getElementById('raffles-grid');
const rafflesEmpty = document.getElementById('raffles-empty');

// Workspace header
const wsTitle = document.getElementById('workspace-raffle-title');
const wsSubtitle = document.getElementById('workspace-raffle-subtitle');
const btnDeleteRaffle = document.getElementById('btn-delete-raffle');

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

// Identidad y controles compartidos
const inputCoverEmoji = document.getElementById('input-cover-emoji');
const inputMarkMode = document.getElementById('input-mark-mode');
const inputFontPreset = document.getElementById('input-font-preset');
const inputBgStyle = document.getElementById('input-bg-style');
const inputOverlayMode = document.getElementById('input-overlay-mode');
const btnExtractColors = document.getElementById('btn-extract-colors');

const colorBg = document.getElementById('color-bg');
const colorPrimary = document.getElementById('color-primary');
const colorSecondary = document.getElementById('color-secondary');
const colorAccent = document.getElementById('color-accent');
const colorText = document.getElementById('color-text');

// Controles Logo
const inputLogoFile = document.getElementById('input-logo-file');
const logoPreview = document.getElementById('logo-preview');
const logoStatusHint = document.getElementById('logo-status-hint');
const btnLogoRemoveWhite = document.getElementById('btn-logo-remove-white');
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
const inputCanvaTransparentFree = document.getElementById('input-canva-transparent-free');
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

// Guardado y estado IA
const aiSaveStatus = document.getElementById('ai-save-status');
const aiSaveStatusText = document.getElementById('ai-save-status-text');
const btnSaveRaffle = document.getElementById('btn-save-raffle');
const btnAiUndo = document.getElementById('btn-ai-undo');

// Posts Canvas & IA Copy
const postCanvas = document.getElementById('post-canvas');
const btnDownloadPng = document.getElementById('btn-download-png');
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

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Contador en tiempo real de descripción (100-120 caracteres)
  inputPrizeName.addEventListener('input', updatePrizeCharCounter);

  // Filtro en vivo de teléfono (solo 10 dígitos numéricos)
  inputPaymentPhone.addEventListener('input', () => {
    const clean = inputPaymentPhone.value.replace(/\D/g, '').slice(0, 10);
    if (inputPaymentPhone.value !== clean) inputPaymentPhone.value = clean;
    updatePhoneHint();
  });

  // Selector de modo de diseño (IA vs Canva)
  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => setDesignModeUI(btn.dataset.designMode));
  });

  // Selector libre de cualquier emoji del teléfono/PC con Intl.Segmenter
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

  inputFontPreset?.addEventListener('change', () => {
    loadFontPreset(inputFontPreset.value);
  });

  // Re-extraer paleta combinada (Logo + Premio)
  btnExtractColors?.addEventListener('click', () => runCombinedColorExtraction(true));

  // ==================== LOGO: LIMPIEZA AUTOMÁTICA AL SUBIR ====================
  inputLogoFile.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    selectedRawLogoFile = file;
    const resized = await resizeImageIfNeeded(file, 600);
    setPendingLogo(resized);

    btnLogoRemoveWhite.classList.remove('hidden');
    btnLogoRestore.classList.add('hidden');

    try {
      const alreadyTransparent = await hasTransparency(file);
      if (alreadyTransparent) {
        logoStatusHint.textContent = '✅ Tu logotipo ya tiene fondo transparente (PNG limpio).';
        showToast('Logotipo transparente detectado. Extrayendo paleta...');
        await runCombinedColorExtraction(false);
      } else {
        logoStatusHint.textContent = '✨ Detectamos fondo sólido: quitando fondo automáticamente con IA...';
        await autoRemoveLogoBackground(file);
      }
    } catch {
      logoStatusHint.textContent = 'Logotipo cargado. Puedes usar "Quitar fondo blanco" si lo deseas.';
      await runCombinedColorExtraction(false);
    }
  });

  btnLogoRemoveWhite?.addEventListener('click', async () => {
    if (!selectedRawLogoFile) return;
    btnLogoRemoveWhite.disabled = true;
    try {
      const cleanBlob = await removeWhiteBackground(selectedRawLogoFile, 42);
      setPendingLogo(cleanBlob);
      btnLogoRestore.classList.remove('hidden');
      logoStatusHint.textContent = '⬜ Fondo blanco removido instantáneamente.';
      showToast('Fondo blanco eliminado del logotipo.');
      await runCombinedColorExtraction(false);
    } catch (err) {
      showToast(`Error removiendo fondo blanco: ${err.message}`, 'error');
    } finally {
      btnLogoRemoveWhite.disabled = false;
    }
  });

  btnLogoRestore?.addEventListener('click', async () => {
    if (!selectedRawLogoFile) return;
    const original = await resizeImageIfNeeded(selectedRawLogoFile, 600);
    setPendingLogo(original);
    btnLogoRestore.classList.add('hidden');
    logoStatusHint.textContent = '↩️ Logotipo original restaurado.';
    showToast('Logotipo original restaurado.');
    await runCombinedColorExtraction(false);
  });

  // ==================== PREMIO: SUBIDA + IA + EXTRACCIÓN COMBINADA ====================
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

  // ==================== MODO CANVA: SUBIDA + CALIBRADOR EN VIVO ====================
  inputCanvaBgFile?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressFileTo9x16Blob(file, 1080, 1920);
      setPendingCanvaBg(compressed);
      const kb = Math.round(compressed.size / 1024);
      showToast(`Diseño base de Canva listo (${kb} KB). Calibra el recuadro y guarda.`);
      updateCanvaMiniCalibrator();
    } catch (err) {
      showToast(`No se pudo procesar la imagen de Canva: ${err.message}`, 'error');
    }
  });

  [sliderRectX, sliderRectY, sliderRectW, sliderRectH].forEach((slider) => {
    slider?.addEventListener('input', () => {
      syncRectSliderLabels();
      updateCanvaMiniCalibrator();
    });
  });

  inputCanvaTransparentFree?.addEventListener('change', updateCanvaMiniCalibrator);

  btnResetGridRect?.addEventListener('click', () => {
    applyGridRectToSliders(DEFAULT_GRID_RECT);
    updateCanvaMiniCalibrator();
    showToast('Recuadro restablecido al centro 1000×1000.');
  });

  btnGoPostsPreview?.addEventListener('click', () => switchTab('posts'));

  // ==================== GUARDADO AUTOMÁTICO Y DESHACER IA ====================
  raffleForm.addEventListener('submit', saveActiveRaffle);
  btnAiUndo?.addEventListener('click', restorePreAiVersion);

  // Selector de tipo de post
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

  btnGenerateCopy.addEventListener('click', generateWhatsappCopy);
  btnCopyWhatsapp.addEventListener('click', async () => {
    if (!aiCopyOutput.value.trim()) return;
    await navigator.clipboard.writeText(aiCopyOutput.value);
    showToast('Mensaje copiado al portapapeles.');
  });
}

/* ============================================================================
 * AUTOMATIZACIÓN DE LOGOTIPO, EMOJI Y EXTRACCIÓN COMBINADA
 * ========================================================================== */

async function autoRemoveLogoBackground(file) {
  logoBgProgressWrap.classList.remove('hidden');
  logoBgProgressBar.style.width = '5%';
  btnLogoRemoveWhite.disabled = true;

  try {
    const cutoutBlob = await removeImageBackground(file, (pct, msg) => {
      logoBgProgressBar.style.width = `${pct}%`;
      logoBgProgressText.textContent = `${msg} (${pct}%)`;
    }, 600);

    setPendingLogo(cutoutBlob);
    btnLogoRestore.classList.remove('hidden');
    logoStatusHint.textContent = '✨ Fondo del logo eliminado automáticamente con IA.';
    showToast('Fondo del logotipo limpiado automáticamente.');
    await runCombinedColorExtraction(false);
  } catch (err) {
    logoStatusHint.textContent = 'No se pudo recortar con IA. Prueba "Quitar fondo blanco".';
    showToast(`Recorte automático del logo omitido: ${err.message}`, 'warn');
    await runCombinedColorExtraction(false);
  } finally {
    btnLogoRemoveWhite.disabled = false;
    setTimeout(() => logoBgProgressWrap.classList.add('hidden'), 1600);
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
    applyPaletteToInputs(suggested);
    const label = sources.length === 2 ? 'Logo + Premio' : (logoSource ? 'Logo' : 'Premio');
    showToast(`🎨 Paleta personalizada extraída (${label}). Puedes ajustarla manualmente.`);
  } catch (err) {
    if (manual) showToast(`No se pudo extraer la paleta: ${err.message}`, 'warn');
  }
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

  btnSaveRaffle.textContent = isCanva
    ? '💾 Guardar diseño de Canva'
    : '💾 Guardar y generar diseño con IA';

  if (isCanva) {
    updateCanvaMiniCalibrator();
  }
}

/* ============================================================================
 * GUARDADO CON PIPELINE AUTOMÁTICO DE IA (TOLERANTE A FALLOS)
 * ========================================================================== */

async function saveActiveRaffle(e) {
  e.preventDefault();
  if (!activeRaffle) return;

  const title = inputTitle.value.trim();
  const prizeDesc = inputPrizeName.value.trim();
  const phoneDigits = inputPaymentPhone.value.replace(/\D/g, '');
  const isCanva = activeDesignMode === 'canva-custom';

  if (!title) {
    showToast('Escribe el nombre de la rifa.', 'warn');
    inputTitle.focus();
    return;
  }

  // En modo IA exigimos el rango ideal 100-120 caracteres para los 6 renglones del marco fijo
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

  if (!inputDrawDate.value) {
    showToast('Selecciona la fecha y hora del sorteo.', 'warn');
    inputDrawDate.focus();
    return;
  }

  btnSaveRaffle.disabled = true;
  setSaveBanner('Preparando archivos...');

  // Snapshot previo en memoria para botón "Restaurar versión previa"
  const preSaveSnapshot = {
    prize_name: activeRaffle.prize_name,
    palette: JSON.parse(JSON.stringify(activeRaffle.palette || {}))
  };

  const aiWarnings = [];

  try {
    let logoUrl = activeRaffle.logo_url;
    let prizeImageUrl = activeRaffle.prize_image_url;
    let customBgUrl = activeRaffle.palette?.custom_bg_url || null;
    let aiBgUrl = activeRaffle.palette?.ai_bg_url || null;
    let finalPrizeDesc = prizeDesc;
    let finalOverlayPaths = [...liveAiOverlayPaths];
    let finalOverlayMode = inputOverlayMode ? inputOverlayMode.value : (activeRaffle.palette?.overlay_mode || 'ai');
    let aiChangedSomething = false;

    // 1. Subir imágenes locales pendientes a Supabase Storage
    if (pendingLogoBlob) {
      setSaveBanner('Subiendo logotipo...');
      logoUrl = await uploadAsset(pendingLogoBlob, 'logo');
    }
    if (pendingPrizeBlob) {
      setSaveBanner('Subiendo foto del premio...');
      prizeImageUrl = await uploadAsset(pendingPrizeBlob, 'prize');
    }
    if (pendingCanvaBgBlob) {
      setSaveBanner('Subiendo diseño base de Canva...');
      customBgUrl = await uploadAsset(pendingCanvaBgBlob, 'canva-bg');
    }

    const currentFormPalette = buildCurrentPaletteFromForm({
      custom_bg_url: customBgUrl,
      ai_bg_url: aiBgUrl
    });

    // 2. Pipeline automático de IA solo en modo "Diseño IA Rifamatic"
    if (!isCanva) {
      setSaveBanner('✨ Ejecutando Dirección de Arte con Gemini (adornos y 6 renglones)...');
      btnSaveRaffle.textContent = '✨ Aplicando Dirección de Arte IA...';

      const [logoThumbBase64, prizeThumbBase64] = await Promise.all([
        createThumbnailBase64(pendingLogoBlob || logoUrl, 160, 0.6),
        createThumbnailBase64(pendingPrizeBlob || prizeImageUrl, 160, 0.6)
      ]);

      const commonAiPayload = {
        title,
        prize_name: prizeDesc,
        ticket_price: Number(inputTicketPrice.value) || 0,
        lottery_info: inputLotteryInfo.value.trim(),
        phone_country: inputPhoneCountry.value || '+57',
        font_preset: currentFormPalette.font_preset,
        palette: {
          bg: currentFormPalette.bg,
          primary: currentFormPalette.primary,
          secondary: currentFormPalette.secondary,
          accent: currentFormPalette.accent,
          text: currentFormPalette.text
        },
        logoThumbBase64,
        prizeThumbBase64
      };

      // 2A. Nivel 1+2: Pulido en 6 renglones + adornos vectoriales Path2D
      try {
        const artData = await safeFetchJson('/api/ai-art-director', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(commonAiPayload)
        });

        if (artData?.suggested_prize_lines) {
          finalPrizeDesc = artData.suggested_prize_lines;
          aiChangedSomething = true;
        }
        if (Array.isArray(artData?.ai_overlay_paths) && artData.ai_overlay_paths.length > 0) {
          finalOverlayPaths = artData.ai_overlay_paths;
          if (finalOverlayMode !== 'none') finalOverlayMode = 'ai';
          aiChangedSomething = true;
        }
      } catch (artErr) {
        aiWarnings.push(`Adornos IA: ${artErr.message}`);
      }

      // 2B. Nivel 3: Fondo vectorial SVG 9:16 -> WebP (si bg_style === 'ai-image')
      if (currentFormPalette.bg_style === 'ai-image') {
        setSaveBanner('🎨 Generando fondo vectorial 9:16 con Gemini...');
        btnSaveRaffle.textContent = '🎨 Generando fondo vectorial IA...';

        try {
          const bgData = await safeFetchJson('/api/ai-generate-bg', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(commonAiPayload)
          });

          const compressedWebp = await compressBase64To9x16Blob(
            bgData.data,
            bgData.mimeType || 'image/svg+xml',
            1080,
            1920
          );
          setSaveBanner('Subiendo fondo temático optimizado...');
          aiBgUrl = await uploadAsset(compressedWebp, 'ai-bg');
          liveAiBgGenerations++;
          aiChangedSomething = true;
        } catch (bgErr) {
          aiWarnings.push(`Fondo IA: ${bgErr.message}`);
        }
      }
    }

    // 3. Guardar definitivamente en Supabase (incluso si la IA falló)
    setSaveBanner('Guardando rifa en la nube...');
    btnSaveRaffle.textContent = '💾 Guardando en Supabase...';

    const finalPalette = buildCurrentPaletteFromForm({
      custom_bg_url: customBgUrl,
      ai_bg_url: aiBgUrl,
      ai_overlay_paths: finalOverlayPaths,
      overlay_mode: finalOverlayMode,
      ai_bg_generations: liveAiBgGenerations
    });

    const updatedFields = {
      title,
      prize_name: finalPrizeDesc,
      ticket_price: Number(inputTicketPrice.value) || 0,
      total_numbers: TOTAL_TICKETS,
      draw_date: new Date(inputDrawDate.value).toISOString(),
      lottery_info: inputLotteryInfo.value.trim(),
      payment_info: phoneDigits,
      cover_emoji: extractLastGrapheme(inputCoverEmoji.value) || '🎟️',
      logo_url: logoUrl,
      prize_image_url: prizeImageUrl,
      palette: finalPalette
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

    if (aiChangedSomething) {
      lastPreAiSaveSnapshot = preSaveSnapshot;
      btnAiUndo?.classList.remove('hidden');
    } else {
      btnAiUndo?.classList.add('hidden');
    }

    if (aiWarnings.length > 0) {
      showToast(`Rifa guardada, pero hubo avisos de IA: ${aiWarnings.join(' | ')}`, 'warn');
    } else if (isCanva) {
      showToast('Diseño de Canva y calibración guardados correctamente.');
    } else {
      showToast('✨ Rifa guardada y diseño optimizado automáticamente con IA.');
    }
  } catch (err) {
    showToast(`Error al guardar: ${err.message}`, 'error');
  } finally {
    btnSaveRaffle.disabled = false;
    setDesignModeUI(activeDesignMode);
    setSaveBanner('');
  }
}

async function restorePreAiVersion() {
  if (!activeRaffle || !lastPreAiSaveSnapshot) return;
  btnAiUndo.disabled = true;

  try {
    const { data, error } = await supabase
      .from('raffles')
      .update({
        prize_name: lastPreAiSaveSnapshot.prize_name,
        palette: {
          ...(activeRaffle.palette || {}),
          ai_overlay_paths: lastPreAiSaveSnapshot.palette.ai_overlay_paths || [],
          overlay_mode: lastPreAiSaveSnapshot.palette.overlay_mode || 'default',
          ai_bg_url: lastPreAiSaveSnapshot.palette.ai_bg_url || null,
          bg_style: lastPreAiSaveSnapshot.palette.bg_style || 'radial-soft'
        }
      })
      .eq('id', activeRaffle.id)
      .select()
      .single();

    if (error) throw error;

    activeRaffle = data;
    lastPreAiSaveSnapshot = null;
    btnAiUndo.classList.add('hidden');
    hydrateFormFromRaffle(data);
    showToast('↩️ Versión previa restaurada correctamente.');
  } catch (err) {
    showToast(`No se pudo restaurar: ${err.message}`, 'error');
  } finally {
    btnAiUndo.disabled = false;
  }
}

function setSaveBanner(message) {
  if (!aiSaveStatus || !aiSaveStatusText) return;
  if (!message) {
    aiSaveStatus.classList.add('hidden');
    aiSaveStatusText.textContent = '';
  } else {
    aiSaveStatusText.textContent = message;
    aiSaveStatus.classList.remove('hidden');
  }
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
        const isTransient = res.status === 502 || res.status === 503 || /high demand|overloaded|temporarily/i.test(msg);
        if (isTransient && attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        if (/high demand|overloaded/i.test(msg)) {
          throw new Error('Gemini tiene alta demanda temporal; intenta guardar de nuevo en unos segundos.');
        }
        throw new Error(msg);
      }

      return parsed;
    } catch (err) {
      lastError = err;
      const isNetworkDrop = /failed to fetch|networkerror|load failed/i.test(err.message || '');
      if (isNetworkDrop && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      throw lastError;
    }
  }

  throw lastError;
}

/* ============================================================================
 * HELPERS DE CALIBRADOR CANVA, MINIATURAS Y COMPRESIÓN 9:16
 * ========================================================================== */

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

async function createThumbnailBase64(source, maxSize = 256, quality = 0.7) {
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

async function compressBase64To9x16Blob(base64Data, mimeType, targetW = 1080, targetH = 1920) {
  const dataUrl = `data:${mimeType};base64,${base64Data}`;
  const img = await loadImgElement(dataUrl, false);
  if (!img) throw new Error('No se pudo rasterizar el fondo vectorial devuelto por la IA.');
  return renderImageTo9x16Blob(img, targetW, targetH);
}

async function compressFileTo9x16Blob(file, targetW = 1080, targetH = 1920) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImgElement(url, false);
    if (!img) throw new Error('No se pudo leer la imagen seleccionada.');
    return await renderImageTo9x16Blob(img, targetW, targetH);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function renderImageTo9x16Blob(img, targetW = 1080, targetH = 1920) {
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
}

/* ============================================================================
 * CRUD DE RIFAS, MEDIA Y VISTA PREVIA
 * ========================================================================== */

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

function applyPaletteToInputs(palette) {
  colorBg.value = palette.bg || MASTER_PALETTE_DEFAULTS.bg;
  colorPrimary.value = palette.primary || MASTER_PALETTE_DEFAULTS.primary;
  colorSecondary.value = palette.secondary || MASTER_PALETTE_DEFAULTS.secondary;
  colorAccent.value = palette.accent || MASTER_PALETTE_DEFAULTS.accent;
  colorText.value = palette.text || MASTER_PALETTE_DEFAULTS.text;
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
  const defaultDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const { data, error } = await supabase
    .from('raffles')
    .insert({
      user_id: currentUser.id,
      organizer_email: currentUser.email,
      title: 'Nueva Rifa',
      prize_name: 'Gran premio especial listo para entregar al ganador oficial. Participa hoy mismo y asegura tus números favoritos.',
      ticket_price: 10000,
      draw_date: defaultDate,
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
  lastPreAiSaveSnapshot = null;
  btnAiUndo?.classList.add('hidden');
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
  btnLogoRemoveWhite?.classList.add('hidden');
  btnLogoRestore?.classList.add('hidden');
  btnRemoveBg.disabled = true;
  logoStatusHint.textContent = 'Al subir tu logo se quita el fondo automáticamente si no es transparente.';
}

function hydrateFormFromRaffle(r) {
  wsTitle.textContent = r.title;
  wsSubtitle.textContent = `Sorteo: ${formatDrawDate(r.draw_date)} • Boleta: ${formatCurrency(r.ticket_price)} • Tablero 00–99`;

  inputTitle.value = r.title || '';
  inputPrizeName.value = (r.prize_name || '').slice(0, 120);
  updatePrizeCharCounter();

  inputTicketPrice.value = r.ticket_price || 0;
  inputLotteryInfo.value = r.lottery_info || '';
  inputCoverEmoji.value = r.cover_emoji || '🎟️';

  const cleanPhone = String(r.payment_info || '').replace(/\D/g, '').slice(0, 10);
  inputPaymentPhone.value = cleanPhone;
  updatePhoneHint();

  if (r.draw_date) {
    const dt = new Date(r.draw_date);
    const localISO = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    inputDrawDate.value = localISO;
  }

  const p = r.palette || {};
  applyPaletteToInputs(p);

  if (inputPhoneCountry) inputPhoneCountry.value = p.phone_country || '+57';
  if (inputMarkMode) inputMarkMode.value = p.mark_mode === 'tint-fill' ? 'tint-fill' : 'emoji';
  if (inputFontPreset) inputFontPreset.value = p.font_preset || 'moderno';
  if (inputBgStyle) inputBgStyle.value = p.bg_style || 'ai-image';
  if (inputOverlayMode) inputOverlayMode.value = p.overlay_mode || 'ai';
  if (inputCanvaTransparentFree) inputCanvaTransparentFree.checked = Boolean(p.canva_transparent_free_cells);

  applyGridRectToSliders(p.grid_rect || DEFAULT_GRID_RECT);

  liveAiOverlayPaths = Array.isArray(p.ai_overlay_paths) ? [...p.ai_overlay_paths] : [];
  liveAiBgGenerations = Number(p.ai_bg_generations) || 0;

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
  return {
    ...MASTER_PALETTE_DEFAULTS,
    ...(activeRaffle?.palette || {}),
    bg: colorBg.value,
    primary: colorPrimary.value,
    secondary: colorSecondary.value,
    accent: colorAccent.value,
    text: colorText.value,
    template_id: activeRaffle?.palette?.template_id || DEFAULT_TEMPLATE_ID,
    design_mode: activeDesignMode,
    mark_mode: inputMarkMode ? inputMarkMode.value : 'emoji',
    start_at_one: false,
    font_preset: inputFontPreset ? inputFontPreset.value : 'moderno',
    bg_style: inputBgStyle ? inputBgStyle.value : 'ai-image',
    overlay_mode: inputOverlayMode ? inputOverlayMode.value : 'ai',
    ai_overlay_paths: liveAiOverlayPaths,
    ai_bg_url: activeRaffle?.palette?.ai_bg_url || null,
    ai_bg_generations: liveAiBgGenerations,
    phone_country: inputPhoneCountry ? inputPhoneCountry.value : '+57',
    custom_bg_url: activeRaffle?.palette?.custom_bg_url || null,
    canva_transparent_free_cells: Boolean(inputCanvaTransparentFree?.checked),
    grid_rect: getGridRectFromSliders(),
    ...overrides
  };
}

function getLiveRaffleForCanvas() {
  if (!activeRaffle) return null;
  const parsedDate = inputDrawDate.value ? new Date(inputDrawDate.value).toISOString() : activeRaffle.draw_date;
  const phoneDigits = inputPaymentPhone.value.replace(/\D/g, '').slice(0, 10);

  return {
    ...activeRaffle,
    title: inputTitle.value.trim() || activeRaffle.title,
    prize_name: inputPrizeName.value.trim(),
    ticket_price: Number(inputTicketPrice.value) || 0,
    total_numbers: TOTAL_TICKETS,
    draw_date: parsedDate,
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
      aiCopyOutput.value = `🎟️ ¡${liveRaffle.title}! Participa por: ${liveRaffle.prize_name}\n💰 Valor: ${formatCurrency(liveRaffle.ticket_price)} el número (00 al 99).\n📅 Juega el ${formatDrawDate(liveRaffle.draw_date)} (${liveRaffle.lottery_info || 'Lotería oficial'}).\n📲 Contacto/Pagos: ${contactPhone}\n🔥 ¡Quedan solo ${availableCount} números disponibles!`;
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
export function formatDrawDate(isoDate) {
  if (!isoDate) return 'Sin fecha';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return 'Sin fecha';

  return date.toLocaleDateString('es-CO', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  });
}
