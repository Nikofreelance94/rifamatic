import { supabase, STORAGE_BUCKET, showToast, formatCurrency, formatDrawDate } from './supabaseClient.js';
import { removeImageBackground, hasTransparency, removeWhiteBackground, resizeImageIfNeeded } from './bgRemoval.js';
import { extractPaletteFromImage, getContrastRatio, lightenHex, darkenHex } from './colorExtractor.js';
import { initTicketsModule, loadTicketsForRaffle, getTicketsMap } from './tickets.js';
import { renderPost, downloadCanvasPNG } from './canvasEngine.js';
import { DEFAULT_TEMPLATE_ID, MASTER_PALETTE_DEFAULTS, loadFontPreset } from './templates.js';

let currentUser = null;
let rafflesList = [];
let activeRaffle = null;
let activePostMode = 'sales';

// Estado temporal de archivos y previews locales antes de subir a Storage
let pendingLogoBlob = null;
let pendingLogoPreviewUrl = null;
let selectedRawLogoFile = null;

let pendingPrizeBlob = null;
let pendingPrizePreviewUrl = null;
let selectedRawPrizeFile = null;

// Estado temporal de Fase 11 (IA Niveles 1, 2 y 3)
let pendingAiBgBlob = null;
let pendingAiBgPreviewUrl = null;
let aiBgRemoved = false;
let liveAiOverlayPaths = [];
let liveAiBgGenerations = 0;
let aiUndoSnapshot = null;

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

// Formulario Diseño
const raffleForm = document.getElementById('raffle-form');
const inputTitle = document.getElementById('input-title');
const inputPrizeName = document.getElementById('input-prize-name');
const inputTicketPrice = document.getElementById('input-ticket-price');
const inputDrawDate = document.getElementById('input-draw-date');
const inputTotalNumbers = document.getElementById('input-total-numbers');
const inputLotteryInfo = document.getElementById('input-lottery-info');
const inputPaymentInfo = document.getElementById('input-payment-info');
const inputCoverEmoji = document.getElementById('input-cover-emoji');
const inputMarkMode = document.getElementById('input-mark-mode');
const inputStartAtOne = document.getElementById('input-start-at-one');
const inputFontPreset = document.getElementById('input-font-preset');
const inputBgStyle = document.getElementById('input-bg-style');
const inputOverlayMode = document.getElementById('input-overlay-mode');
const btnApplyMasterPalette = document.getElementById('btn-apply-master-palette');
const btnExtractColors = document.getElementById('btn-extract-colors');

// Controles Fase 11 (IA Director de Arte + Fondo 9:16)
const btnAiArtDirector = document.getElementById('btn-ai-art-director');
const btnAiUndo = document.getElementById('btn-ai-undo');
const aiArtStatus = document.getElementById('ai-art-status');
const inputAiBgPrompt = document.getElementById('input-ai-bg-prompt');
const btnAiGenerateBg = document.getElementById('btn-ai-generate-bg');
const btnAiRemoveBg = document.getElementById('btn-ai-remove-bg');
const aiBgCounter = document.getElementById('ai-bg-counter');

const colorBg = document.getElementById('color-bg');
const colorPrimary = document.getElementById('color-primary');
const colorSecondary = document.getElementById('color-secondary');
const colorAccent = document.getElementById('color-accent');
const colorText = document.getElementById('color-text');

// Controles Logo
const inputLogoFile = document.getElementById('input-logo-file');
const logoPreview = document.getElementById('logo-preview');
const logoStatusHint = document.getElementById('logo-status-hint');
const btnLogoRemoveBg = document.getElementById('btn-logo-remove-bg');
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
const btnSaveRaffle = document.getElementById('btn-save-raffle');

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

  document.querySelectorAll('.emoji-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      inputCoverEmoji.value = chip.dataset.emoji;
    });
  });

  inputFontPreset?.addEventListener('change', () => {
    loadFontPreset(inputFontPreset.value);
  });

  btnApplyMasterPalette?.addEventListener('click', () => {
    applyPaletteToInputs(MASTER_PALETTE_DEFAULTS);
    showToast('Paleta Maestra aplicada. Guarda los cambios para conservarla.');
  });

  btnExtractColors?.addEventListener('click', async () => {
    const source = pendingLogoBlob || activeRaffle?.logo_url;
    if (!source) {
      showToast('Primero sube o guarda un logotipo para extraer sus colores.', 'warn');
      return;
    }
    await runLogoColorExtraction(source);
  });

  // ==================== FASE 11: DIRECCIÓN DE ARTE IA (NIVELES 1 Y 2) ====================
  btnAiArtDirector?.addEventListener('click', runAiArtDirector);
  btnAiUndo?.addEventListener('click', undoAiArtDirection);

  // ==================== FASE 11: FONDO TEMÁTICO IA 9:16 (NIVEL 3) ====================
  btnAiGenerateBg?.addEventListener('click', runAiBackgroundGenerator);
  btnAiRemoveBg?.addEventListener('click', removeAiBackground);

  // ==================== FLUJO DE LOGOTIPO ====================
  inputLogoFile.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    selectedRawLogoFile = file;
    const resized = await resizeImageIfNeeded(file, 600);
    setPendingLogo(resized);

    btnLogoRestore.classList.add('hidden');
    btnLogoRemoveBg.disabled = false;
    btnLogoRemoveWhite.disabled = false;

    try {
      const alreadyTransparent = await hasTransparency(file);
      if (alreadyTransparent) {
        logoStatusHint.textContent = '✅ Tu logotipo ya tiene fondo transparente (PNG limpio).';
        showToast('Tu logotipo ya tiene transparencia: no necesitas ejecutar la IA.');
        await runLogoColorExtraction(resized);
      } else {
        logoStatusHint.textContent = 'Fondo sólido detectado: usa "Quitar fondo IA" o "Quitar fondo blanco".';
      }
    } catch {
      logoStatusHint.textContent = 'Logotipo cargado. Puedes limpiar el fondo si lo deseas.';
    }
  });

  btnLogoRemoveBg?.addEventListener('click', async () => {
    if (!selectedRawLogoFile) return;
    btnLogoRemoveBg.disabled = true;
    btnLogoRemoveWhite.disabled = true;
    logoBgProgressWrap.classList.remove('hidden');
    logoBgProgressBar.style.width = '5%';

    try {
      const cutoutBlob = await removeImageBackground(selectedRawLogoFile, (pct, msg) => {
        logoBgProgressBar.style.width = `${pct}%`;
        logoBgProgressText.textContent = `${msg} (${pct}%)`;
      }, 600);

      setPendingLogo(cutoutBlob);
      btnLogoRestore.classList.remove('hidden');
      logoStatusHint.textContent = '✨ Fondo del logo recortado con IA.';
      showToast('Fondo del logotipo eliminado con IA.');
      await runLogoColorExtraction(cutoutBlob);
    } catch (err) {
      showToast(`No se pudo recortar el logo: ${err.message}`, 'error');
    } finally {
      btnLogoRemoveBg.disabled = false;
      btnLogoRemoveWhite.disabled = false;
      setTimeout(() => logoBgProgressWrap.classList.add('hidden'), 1600);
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
      await runLogoColorExtraction(cleanBlob);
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
  });

  // ==================== FLUJO DE PREMIO ====================
  inputPrizeFile.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    selectedRawPrizeFile = file;
    const resized = await resizeImageIfNeeded(file, 1000);
    setPendingPrize(resized);
    btnRemoveBg.disabled = false;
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
      showToast('Fondo del premio eliminado. Guarda la rifa para conservar el PNG.');
    } catch (err) {
      showToast(`No se pudo recortar el fondo: ${err.message}`, 'error');
    } finally {
      btnRemoveBg.disabled = false;
      setTimeout(() => bgProgressWrap.classList.add('hidden'), 1800);
    }
  });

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

  btnGenerateCopy.addEventListener('click', generateWhatsappCopy);
  btnCopyWhatsapp.addEventListener('click', async () => {
    if (!aiCopyOutput.value.trim()) return;
    await navigator.clipboard.writeText(aiCopyOutput.value);
    showToast('Mensaje copiado al portapapeles.');
  });
}

/* ============================================================================
 * LÓGICA DE FASE 11: DIRECTOR DE ARTE (NIVEL 1+2) Y FONDO TEMÁTICO (NIVEL 3)
 * ========================================================================== */

async function runAiArtDirector() {
  if (!activeRaffle) return;

  btnAiArtDirector.disabled = true;
  btnAiArtDirector.textContent = '✨ Analizando diseño...';
  aiArtStatus.textContent = 'Enviando contexto visual y datos a Gemini...';
  aiArtStatus.classList.remove('hidden');

  // Guardar snapshot previo para permitir "Deshacer IA"
  const previousSnapshot = captureFormSnapshot();

  try {
    const logoSource = pendingLogoBlob || activeRaffle.logo_url;
    const prizeSource = pendingPrizeBlob || activeRaffle.prize_image_url;

    const [logoThumbBase64, prizeThumbBase64] = await Promise.all([
      createThumbnailBase64(logoSource, 256, 0.7),
      createThumbnailBase64(prizeSource, 256, 0.7)
    ]);

    const res = await fetch('/api/ai-art-director', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: inputTitle.value.trim(),
        prize_name: inputPrizeName.value.trim(),
        ticket_price: Number(inputTicketPrice.value) || 0,
        lottery_info: inputLotteryInfo.value.trim(),
        palette: buildCurrentPaletteFromForm(),
        logoThumbBase64,
        prizeThumbBase64
      })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Error llamando al Director de Arte IA');

    // Red de seguridad de contraste en cliente antes de aplicar
    const verifiedPalette = ensureSafePaletteContrast(data.palette);

    aiUndoSnapshot = previousSnapshot;
    btnAiUndo?.classList.remove('hidden');

    if (data.suggested_title) inputTitle.value = data.suggested_title;
    if (data.suggested_prize_lines) inputPrizeName.value = data.suggested_prize_lines;
    if (data.cover_emoji) inputCoverEmoji.value = data.cover_emoji;
    applyPaletteToInputs(verifiedPalette);

    if (inputFontPreset && data.font_preset) {
      inputFontPreset.value = data.font_preset;
      loadFontPreset(data.font_preset);
    }

    // Conserva 'ai-image' si el usuario ya tenía un fondo IA activo
    if (inputBgStyle && inputBgStyle.value !== 'ai-image' && data.bg_style) {
      inputBgStyle.value = data.bg_style;
    }

    if (Array.isArray(data.ai_overlay_paths) && data.ai_overlay_paths.length > 0) {
      liveAiOverlayPaths = data.ai_overlay_paths;
      if (inputOverlayMode) inputOverlayMode.value = 'ai';
    }

    if (inputAiBgPrompt && data.suggested_bg_prompt) {
      inputAiBgPrompt.value = data.suggested_bg_prompt;
    }

    aiArtStatus.textContent = `✅ Optimización aplicada (${liveAiOverlayPaths.length} adornos IA). Ve a "Posts PNG" para ver el resultado o guarda cambios.`;
    showToast('✨ Diseño optimizado con Gemini. Puedes deshacer si lo prefieres.');
  } catch (err) {
    aiArtStatus.textContent = `⚠️ ${err.message}`;
    showToast(`No se pudo optimizar con IA: ${err.message}`, 'error');
  } finally {
    btnAiArtDirector.disabled = false;
    btnAiArtDirector.textContent = '✨ Optimizar diseño con IA';
  }
}

function captureFormSnapshot() {
  return {
    title: inputTitle.value,
    prize_name: inputPrizeName.value,
    cover_emoji: inputCoverEmoji.value,
    bg: colorBg.value,
    primary: colorPrimary.value,
    secondary: colorSecondary.value,
    accent: colorAccent.value,
    text: colorText.value,
    font_preset: inputFontPreset?.value || 'moderno',
    bg_style: inputBgStyle?.value || 'radial-soft',
    overlay_mode: inputOverlayMode?.value || 'default',
    ai_overlay_paths: [...liveAiOverlayPaths],
    ai_bg_prompt: inputAiBgPrompt?.value || ''
  };
}

function undoAiArtDirection() {
  if (!aiUndoSnapshot) return;
  const s = aiUndoSnapshot;
  inputTitle.value = s.title;
  inputPrizeName.value = s.prize_name;
  inputCoverEmoji.value = s.cover_emoji;
  applyPaletteToInputs(s);
  if (inputFontPreset) inputFontPreset.value = s.font_preset;
  if (inputBgStyle) inputBgStyle.value = s.bg_style;
  if (inputOverlayMode) inputOverlayMode.value = s.overlay_mode;
  liveAiOverlayPaths = [...s.ai_overlay_paths];
  if (inputAiBgPrompt) inputAiBgPrompt.value = s.ai_bg_prompt;

  aiUndoSnapshot = null;
  btnAiUndo?.classList.add('hidden');
  aiArtStatus.textContent = '↩️ Se restauró tu versión anterior.';
  showToast('Cambios de IA revertidos.');
}

async function runAiBackgroundGenerator() {
  if (!activeRaffle) return;

  if (liveAiBgGenerations >= 3) {
    showToast(`Aviso de cuota: ya generaste ${liveAiBgGenerations} fondos IA en esta rifa.`, 'warn');
  }

  btnAiGenerateBg.disabled = true;
  btnAiGenerateBg.textContent = '🎨 Generando fondo 9:16...';

  try {
    const res = await fetch('/api/ai-generate-bg', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: inputTitle.value.trim(),
        prize_name: inputPrizeName.value.trim(),
        customPrompt: inputAiBgPrompt?.value.trim() || '',
        palette: {
          bg: colorBg.value,
          primary: colorPrimary.value,
          secondary: colorSecondary.value
        }
      })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Error generando fondo temático');

    const compressedBlob = await compressBase64To9x16Blob(data.data, data.mimeType || 'image/png', 1080, 1920);
    setPendingAiBg(compressedBlob);
    aiBgRemoved = false;
    liveAiBgGenerations++;
    updateAiBgControlsUI();

    if (inputBgStyle) inputBgStyle.value = 'ai-image';

    const kb = Math.round(compressedBlob.size / 1024);
    showToast(`🎨 Fondo IA listo (${kb} KB). Abre "Posts PNG" para verlo y guarda la rifa.`);
  } catch (err) {
    showToast(`Error generando fondo IA: ${err.message}`, 'error');
  } finally {
    btnAiGenerateBg.disabled = false;
    btnAiGenerateBg.textContent = '🎨 Generar fondo temático IA';
  }
}

function removeAiBackground() {
  if (pendingAiBgPreviewUrl) URL.revokeObjectURL(pendingAiBgPreviewUrl);
  pendingAiBgBlob = null;
  pendingAiBgPreviewUrl = null;
  aiBgRemoved = true;

  if (inputBgStyle && inputBgStyle.value === 'ai-image') {
    inputBgStyle.value = 'radial-soft';
  }
  updateAiBgControlsUI();
  showToast('Fondo IA retirado (vuelve a degradado circular suave). Guarda cambios para confirmar.');
}

function setPendingAiBg(blob) {
  if (pendingAiBgPreviewUrl) URL.revokeObjectURL(pendingAiBgPreviewUrl);
  pendingAiBgBlob = blob;
  pendingAiBgPreviewUrl = URL.createObjectURL(blob);
}

function updateAiBgControlsUI() {
  const hasAnyAiBg = Boolean(pendingAiBgPreviewUrl || (!aiBgRemoved && activeRaffle?.palette?.ai_bg_url));
  btnAiRemoveBg?.classList.toggle('hidden', !hasAnyAiBg);

  if (aiBgCounter) {
    aiBgCounter.textContent = liveAiBgGenerations >= 3
      ? `⚠️ Fondos IA generados en esta rifa: ${liveAiBgGenerations} (cuida tu cuota diaria de Gemini)`
      : `Fondos IA generados en esta rifa: ${liveAiBgGenerations}`;
    aiBgCounter.classList.toggle('ai-counter-warn', liveAiBgGenerations >= 3);
  }
}

/**
 * Red de seguridad en cliente: garantiza contraste >= 4.5:1 entre bg/primary y primary/text.
 */
function ensureSafePaletteContrast(pal) {
  let bg = pal?.bg || MASTER_PALETTE_DEFAULTS.bg;
  let primary = pal?.primary || MASTER_PALETTE_DEFAULTS.primary;
  const secondary = pal?.secondary || MASTER_PALETTE_DEFAULTS.secondary;
  const accent = pal?.accent || primary;

  // Asegurar contraste entre primary y su texto en franjas
  const whiteContrast = getContrastRatio(primary, '#FFFFFF');
  const darkContrast = getContrastRatio(primary, '#0F172A');
  const text = whiteContrast >= darkContrast ? '#FFFFFF' : '#0F172A';

  // Asegurar contraste mínimo entre fondo (bg) y color principal (primary)
  let guard = 0;
  while (getContrastRatio(bg, primary) < 4.3 && guard < 8) {
    if (text === '#FFFFFF') {
      // primary es oscuro: aclarar bg
      bg = lightenHex(bg, 14);
    } else {
      // primary es claro: oscurecer bg
      bg = darkenHex(bg, 16);
    }
    guard++;
  }

  return { bg, primary, secondary, accent, text };
}

/**
 * Genera una miniatura JPEG comprimida (máx. 256 px, calidad 0.7) sin prefijo data:...
 * para enviar a Gemini sin inflar el payload de Vercel.
 */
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

/**
 * Convierte base64 del fondo IA (SVG vectorial o imagen raster) en Blob exacto 1080x1920
 * comprimido a WebP (con respaldo JPEG) listo para Canvas y Supabase Storage.
 */
async function compressBase64To9x16Blob(base64Data, mimeType, targetW = 1080, targetH = 1920) {
  const dataUrl = `data:${mimeType};base64,${base64Data}`;
  const img = await loadImgElement(dataUrl, false);
  if (!img) {
    throw new Error('No se pudo renderizar el fondo vectorial devuelto por la IA.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');

  const srcW = img.naturalWidth || img.width || targetW;
  const srcH = img.naturalHeight || img.height || targetH;
  const scale = Math.max(targetW / srcW, targetH / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const dx = (targetW - drawW) / 2;
  const dy = (targetH - drawH) / 2;
  ctx.drawImage(img, dx, dy, drawW, drawH);

  const webpBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.88));
  if (webpBlob && webpBlob.type === 'image/webp') return webpBlob;
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
}
/* ============================================================================
 * HELPERS DE MEDIA, CRUD Y VISTA PREVIA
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

function applyPaletteToInputs(palette) {
  colorBg.value = palette.bg || MASTER_PALETTE_DEFAULTS.bg;
  colorPrimary.value = palette.primary || MASTER_PALETTE_DEFAULTS.primary;
  colorSecondary.value = palette.secondary || MASTER_PALETTE_DEFAULTS.secondary;
  colorAccent.value = palette.accent || MASTER_PALETTE_DEFAULTS.accent;
  colorText.value = palette.text || MASTER_PALETTE_DEFAULTS.text;
}

async function runLogoColorExtraction(source) {
  try {
    const suggested = await extractPaletteFromImage(source);
    applyPaletteToInputs(suggested);
    showToast('🪄 Paleta armónica extraída de tu logotipo. Puedes ajustarla manualmente.');
  } catch (err) {
    showToast(`No se pudieron extraer colores: ${err.message}`, 'warn');
  }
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
    const pct = Math.min(100, Math.round((paidCount / raffle.total_numbers) * 100));
    const revenue = paidCount * Number(raffle.ticket_price || 0);

    const card = document.createElement('article');
    card.className = 'raffle-card';
    card.innerHTML = `
      <div class="raffle-card-head">
        <h3>${raffle.cover_emoji} ${escapeHtml(raffle.title)}</h3>
        <span class="small muted">${paidCount}/${raffle.total_numbers} pagadas</span>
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
      prize_name: 'Premio especial por definir',
      ticket_price: 10000,
      draw_date: defaultDate,
      lottery_info: 'Últimas dos cifras Lotería de Boyacá',
      payment_info: 'Nequi / Daviplata: 300 000 0000',
      total_numbers: 100,
      cover_emoji: '🎟️',
      palette: { ...MASTER_PALETTE_DEFAULTS }
    })
    .select()
    .single();

  if (error) {
    showToast(`No se pudo crear la rifa: ${error.message}`, 'error');
    return;
  }

  showToast('Rifa creada con identidad inteligente 9:16.');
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
  if (pendingAiBgPreviewUrl) URL.revokeObjectURL(pendingAiBgPreviewUrl);

  pendingLogoBlob = null;
  pendingLogoPreviewUrl = null;
  selectedRawLogoFile = null;
  pendingPrizeBlob = null;
  pendingPrizePreviewUrl = null;
  selectedRawPrizeFile = null;
  pendingAiBgBlob = null;
  pendingAiBgPreviewUrl = null;
  aiBgRemoved = false;
  aiUndoSnapshot = null;

  inputLogoFile.value = '';
  inputPrizeFile.value = '';
  btnLogoRemoveBg.disabled = true;
  btnLogoRemoveWhite.disabled = true;
  btnLogoRestore.classList.add('hidden');
  btnRemoveBg.disabled = true;
  btnAiUndo?.classList.add('hidden');
  aiArtStatus?.classList.add('hidden');
  logoStatusHint.textContent = 'Sube tu logo. Si tiene fondo, puedes quitarlo con IA o filtro blanco.';
}

function hydrateFormFromRaffle(r) {
  wsTitle.textContent = r.title;
  wsSubtitle.textContent = `Sorteo: ${formatDrawDate(r.draw_date)} • Boleta: ${formatCurrency(r.ticket_price)}`;

  inputTitle.value = r.title || '';
  inputPrizeName.value = r.prize_name || '';
  inputTicketPrice.value = r.ticket_price || 0;
  inputTotalNumbers.value = String(r.total_numbers || 100);
  inputLotteryInfo.value = r.lottery_info || '';
  inputPaymentInfo.value = r.payment_info || '';
  inputCoverEmoji.value = r.cover_emoji || '🎟️';

  if (r.draw_date) {
    const dt = new Date(r.draw_date);
    const localISO = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    inputDrawDate.value = localISO;
  }

  const p = r.palette || {};
  applyPaletteToInputs(p);

  if (inputMarkMode) {
    inputMarkMode.value = p.mark_mode === 'tint-fill' ? 'tint-fill' : 'emoji';
  }
  if (inputStartAtOne) {
    inputStartAtOne.value = p.start_at_one ? 'true' : 'false';
  }
  if (inputFontPreset) {
    inputFontPreset.value = p.font_preset || 'moderno';
  }
  if (inputBgStyle) {
    inputBgStyle.value = p.bg_style || 'radial-soft';
  }
  if (inputOverlayMode) {
    inputOverlayMode.value = p.overlay_mode || 'default';
  }
  if (inputAiBgPrompt) {
    inputAiBgPrompt.value = p.ai_bg_prompt || '';
  }

  liveAiOverlayPaths = Array.isArray(p.ai_overlay_paths) ? [...p.ai_overlay_paths] : [];
  liveAiBgGenerations = Number(p.ai_bg_generations) || 0;
  updateAiBgControlsUI();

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

/**
 * Sube un archivo a Supabase Storage detectando automáticamente MIME y extensión (.webp / .jpg / .png).
 */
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
  const persistedAiBgUrl = aiBgRemoved ? null : (activeRaffle?.palette?.ai_bg_url || null);
  return {
    ...MASTER_PALETTE_DEFAULTS,
    ...(activeRaffle?.palette || {}),
    bg: colorBg.value,
    primary: colorPrimary.value,
    secondary: colorSecondary.value,
    accent: colorAccent.value,
    text: colorText.value,
    template_id: activeRaffle?.palette?.template_id || DEFAULT_TEMPLATE_ID,
    mark_mode: inputMarkMode ? inputMarkMode.value : (activeRaffle?.palette?.mark_mode || 'emoji'),
    start_at_one: inputStartAtOne ? inputStartAtOne.value === 'true' : Boolean(activeRaffle?.palette?.start_at_one),
    font_preset: inputFontPreset ? inputFontPreset.value : (activeRaffle?.palette?.font_preset || 'moderno'),
    bg_style: inputBgStyle ? inputBgStyle.value : (activeRaffle?.palette?.bg_style || 'radial-soft'),
    overlay_mode: inputOverlayMode ? inputOverlayMode.value : (activeRaffle?.palette?.overlay_mode || 'default'),
    ai_overlay_paths: liveAiOverlayPaths,
    ai_bg_url: persistedAiBgUrl,
    ai_bg_prompt: inputAiBgPrompt ? inputAiBgPrompt.value.trim() : (activeRaffle?.palette?.ai_bg_prompt || ''),
    ai_bg_generations: liveAiBgGenerations,
    ...overrides
  };
}

function getLiveRaffleForCanvas() {
  if (!activeRaffle) return null;
  const parsedDate = inputDrawDate.value ? new Date(inputDrawDate.value).toISOString() : activeRaffle.draw_date;
  const liveAiBgUrl = pendingAiBgPreviewUrl || (aiBgRemoved ? null : activeRaffle.palette?.ai_bg_url || null);

  return {
    ...activeRaffle,
    title: inputTitle.value.trim() || activeRaffle.title,
    prize_name: inputPrizeName.value.trim(),
    ticket_price: Number(inputTicketPrice.value) || 0,
    total_numbers: Number(inputTotalNumbers.value) || 100,
    draw_date: parsedDate,
    lottery_info: inputLotteryInfo.value.trim(),
    payment_info: inputPaymentInfo.value.trim(),
    cover_emoji: inputCoverEmoji.value.trim() || '🎟️',
    logo_url: pendingLogoPreviewUrl || activeRaffle.logo_url,
    prize_image_url: pendingPrizePreviewUrl || activeRaffle.prize_image_url,
    palette: buildCurrentPaletteFromForm({ ai_bg_url: liveAiBgUrl })
  };
}

async function saveActiveRaffle(e) {
  e.preventDefault();
  if (!activeRaffle) return;

  btnSaveRaffle.disabled = true;
  btnSaveRaffle.textContent = 'Guardando...';

  try {
    let logoUrl = activeRaffle.logo_url;
    let prizeImageUrl = activeRaffle.prize_image_url;
    let aiBgUrl = aiBgRemoved ? null : (activeRaffle.palette?.ai_bg_url || null);

    if (pendingLogoBlob) {
      logoUrl = await uploadAsset(pendingLogoBlob, 'logo');
    }
    if (pendingPrizeBlob) {
      prizeImageUrl = await uploadAsset(pendingPrizeBlob, 'prize');
    }
    if (pendingAiBgBlob) {
      aiBgUrl = await uploadAsset(pendingAiBgBlob, 'ai-bg');
    }

    const updatedFields = {
      title: inputTitle.value.trim(),
      prize_name: inputPrizeName.value.trim(),
      ticket_price: Number(inputTicketPrice.value) || 0,
      total_numbers: Number(inputTotalNumbers.value) || 100,
      draw_date: new Date(inputDrawDate.value).toISOString(),
      lottery_info: inputLotteryInfo.value.trim(),
      payment_info: inputPaymentInfo.value.trim(),
      cover_emoji: inputCoverEmoji.value.trim() || '🎟️',
      logo_url: logoUrl,
      prize_image_url: prizeImageUrl,
      palette: buildCurrentPaletteFromForm({ ai_bg_url: aiBgUrl })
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
    showToast('Diseño, dirección de arte IA y fondo guardados en la nube.');
  } catch (err) {
    showToast(`Error al guardar: ${err.message}`, 'error');
  } finally {
    btnSaveRaffle.disabled = false;
    btnSaveRaffle.textContent = '💾 Guardar cambios de la rifa';
  }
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
  const startAtOne = Boolean(liveRaffle.palette?.start_at_one);
  const unpaidNumbers = [];

  ticketsMap.forEach((t, num) => {
    if (!t.is_paid) {
      unpaidNumbers.push(startAtOne ? String(num + 1) : String(num).padStart(2, '0'));
    }
  });

  const availableCount = Math.max(0, liveRaffle.total_numbers - ticketsMap.size);
  const winnerTicket = liveRaffle.winner_number != null ? ticketsMap.get(Number(liveRaffle.winner_number)) : null;
  const winnerDisplay = liveRaffle.winner_number != null
    ? (startAtOne ? String(Number(liveRaffle.winner_number) + 1) : String(liveRaffle.winner_number).padStart(2, '0'))
    : '--';

  btnGenerateCopy.disabled = true;
  btnGenerateCopy.textContent = 'Redactando...';

  try {
    const res = await fetch('/api/generate-copy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: activePostMode,
        title: liveRaffle.title,
        prize: liveRaffle.prize_name,
        price: formatCurrency(liveRaffle.ticket_price),
        drawDate: formatDrawDate(liveRaffle.draw_date),
        lottery: liveRaffle.lottery_info,
        paymentInfo: liveRaffle.payment_info,
        availableCount,
        unpaidNumbers,
        winnerNumber: winnerDisplay,
        winnerName: winnerTicket?.buyer_name || null
      })
    });

    if (!res.ok) throw new Error('Endpoint IA no configurado');
    const data = await res.json();
    aiCopyOutput.value = data.copy;
    showToast('Mensaje generado con Gemini.');
  } catch {
    if (activePostMode === 'sales') {
      aiCopyOutput.value = `🎟️ ¡${liveRaffle.title}! Participa por: ${liveRaffle.prize_name}.\n💰 Valor: ${formatCurrency(liveRaffle.ticket_price)} el número.\n📅 Juega el ${formatDrawDate(liveRaffle.draw_date)} (${liveRaffle.lottery_info || 'Lotería oficial'}).\n🔥 ¡Quedan solo ${availableCount} números disponibles! Escríbeme para apartar el tuyo.`;
    } else if (activePostMode === 'collection') {
      aiCopyOutput.value = `⏰ ¡Atención! Nuestra rifa "${liveRaffle.title}" juega el ${formatDrawDate(liveRaffle.draw_date)}.\nRecuerda: ¡boleta sin pagar no juega!\n💳 Medios de pago: ${liveRaffle.payment_info || 'Escríbeme por interno'}.\nNúmeros pendientes: ${unpaidNumbers.join(', ') || 'Ninguno'}.`;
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
