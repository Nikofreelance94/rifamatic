import { supabase, STORAGE_BUCKET, showToast, formatCurrency, formatDrawDate } from './supabaseClient.js';
import { removeImageBackground, hasTransparency, removeWhiteBackground, resizeImageIfNeeded } from './bgRemoval.js';
import { extractPaletteFromImage } from './colorExtractor.js';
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
const btnApplyMasterPalette = document.getElementById('btn-apply-master-palette');
const btnExtractColors = document.getElementById('btn-extract-colors');

const colorBg = document.getElementById('color-bg');
const colorPrimary = document.getElementById('color-primary');
const colorSecondary = document.getElementById('color-secondary');
const colorAccent = document.getElementById('color-accent');
const colorText = document.getElementById('color-text');

// Controles Logo (Fase 10)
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

  // Precarga silenciosa del preset de fuente apenas el organizador lo selecciona
  inputFontPreset?.addEventListener('change', () => {
    loadFontPreset(inputFontPreset.value);
  });

  // Paleta Maestra rápida
  btnApplyMasterPalette?.addEventListener('click', () => {
    applyPaletteToInputs(MASTER_PALETTE_DEFAULTS);
    showToast('Paleta Maestra aplicada. Guarda los cambios para conservarla.');
  });

  // Extracción manual de colores desde el logotipo (local o ya guardado)
  btnExtractColors?.addEventListener('click', async () => {
    const source = pendingLogoBlob || activeRaffle?.logo_url;
    if (!source) {
      showToast('Primero sube o guarda un logotipo para extraer sus colores.', 'warn');
      return;
    }
    await runLogoColorExtraction(source);
  });

  // ==================== FLUJO DE LOGOTIPO (FASE 10) ====================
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
  pendingLogoBlob = null;
  pendingLogoPreviewUrl = null;
  selectedRawLogoFile = null;
  pendingPrizeBlob = null;
  pendingPrizePreviewUrl = null;
  selectedRawPrizeFile = null;

  inputLogoFile.value = '';
  inputPrizeFile.value = '';
  btnLogoRemoveBg.disabled = true;
  btnLogoRemoveWhite.disabled = true;
  btnLogoRestore.classList.add('hidden');
  btnRemoveBg.disabled = true;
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
  const path = `${currentUser.id}/${activeRaffle.id}-${folderName}-${Date.now()}.png`;
  const { error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(path, blob, { contentType: 'image/png', upsert: true });

  if (error) throw error;
  const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

function buildCurrentPaletteFromForm() {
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
    bg_style: inputBgStyle ? inputBgStyle.value : (activeRaffle?.palette?.bg_style || 'radial-soft')
  };
}

/**
 * Construye un snapshot en vivo del formulario + previews locales
 * para probar tipografías, degradados y colores en Posts PNG al instante.
 */
function getLiveRaffleForCanvas() {
  if (!activeRaffle) return null;
  const parsedDate = inputDrawDate.value ? new Date(inputDrawDate.value).toISOString() : activeRaffle.draw_date;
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
    palette: buildCurrentPaletteFromForm()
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

    if (pendingLogoBlob) {
      logoUrl = await uploadAsset(pendingLogoBlob, 'logo');
    }
    if (pendingPrizeBlob) {
      prizeImageUrl = await uploadAsset(pendingPrizeBlob, 'prize');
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
      palette: buildCurrentPaletteFromForm()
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
    showToast('Diseño, tipografía y paleta guardados en la nube.');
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