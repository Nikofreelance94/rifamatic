import { supabase, STORAGE_BUCKET, showToast, formatCurrency, formatDrawDate } from './supabaseClient.js';
import { processPrizeImage, resizeImageIfNeeded } from './bgRemoval.js';
import { initTicketsModule, loadTicketsForRaffle, getTicketsMap } from './tickets.js';
import { renderPost, downloadCanvasPNG } from './canvasEngine.js';
import { DEFAULT_TEMPLATE_ID, MASTER_PALETTE_DEFAULTS } from './templates.js';

let currentUser = null;
let rafflesList = [];
let activeRaffle = null;
let activePostMode = 'sales';

// Archivos pendientes de subida al guardar
let pendingLogoBlob = null;
let pendingPrizeBlob = null;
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
const btnApplyMasterPalette = document.getElementById('btn-apply-master-palette');

const colorBg = document.getElementById('color-bg');
const colorPrimary = document.getElementById('color-primary');
const colorSecondary = document.getElementById('color-secondary');
const colorAccent = document.getElementById('color-accent');
const colorText = document.getElementById('color-text');

const inputLogoFile = document.getElementById('input-logo-file');
const logoPreview = document.getElementById('logo-preview');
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

  // Pestañas del espacio de trabajo
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Chips de emoji
  document.querySelectorAll('.emoji-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      inputCoverEmoji.value = chip.dataset.emoji;
    });
  });

  // Botón rápido: Paleta Maestra (#E2C530 / #003C38)
  btnApplyMasterPalette?.addEventListener('click', () => {
    colorBg.value = MASTER_PALETTE_DEFAULTS.bg;
    colorPrimary.value = MASTER_PALETTE_DEFAULTS.primary;
    colorSecondary.value = MASTER_PALETTE_DEFAULTS.secondary;
    colorAccent.value = MASTER_PALETTE_DEFAULTS.accent;
    colorText.value = MASTER_PALETTE_DEFAULTS.text;
    showToast('Paleta Maestra aplicada. Guarda los cambios para conservarla.');
  });

  // Carga local de Logo
  inputLogoFile.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    pendingLogoBlob = await resizeImageIfNeeded(file, 600);
    logoPreview.src = URL.createObjectURL(pendingLogoBlob);
    logoPreview.classList.remove('hidden');
  });

  // Carga local de Foto del Premio
  inputPrizeFile.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    selectedRawPrizeFile = file;
    pendingPrizeBlob = await resizeImageIfNeeded(file, 1000);
    prizePreview.src = URL.createObjectURL(pendingPrizeBlob);
    prizePreview.classList.remove('hidden');
    btnRemoveBg.disabled = false;
  });

  // Quitar fondo con IA (carga diferida)
  btnRemoveBg.addEventListener('click', async () => {
    if (!selectedRawPrizeFile) return;
    btnRemoveBg.disabled = true;
    bgProgressWrap.classList.remove('hidden');
    bgProgressBar.style.width = '5%';

    try {
      const cutoutBlob = await processPrizeImage(selectedRawPrizeFile, (pct, msg) => {
        bgProgressBar.style.width = `${pct}%`;
        bgProgressText.textContent = `${msg} (${pct}%)`;
      });
      pendingPrizeBlob = cutoutBlob;
      prizePreview.src = URL.createObjectURL(cutoutBlob);
      prizePreview.classList.remove('hidden');
      showToast('Fondo eliminado con éxito. Guarda la rifa para conservar el PNG.');
    } catch (err) {
      showToast(`No se pudo recortar el fondo: ${err.message}`, 'error');
    } finally {
      btnRemoveBg.disabled = false;
      setTimeout(() => bgProgressWrap.classList.add('hidden'), 1800);
    }
  });

  // Guardar diseño de la rifa
  raffleForm.addEventListener('submit', saveActiveRaffle);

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
    const slug = activeRaffle.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadCanvasPNG(postCanvas, `rifamatic-${slug}-${activePostMode}-9x16.png`);
    showToast('Imagen PNG (1080×1920) descargada.');
  });

  // Botón opcional de copy para WhatsApp
  btnGenerateCopy.addEventListener('click', generateWhatsappCopy);
  btnCopyWhatsapp.addEventListener('click', async () => {
    if (!aiCopyOutput.value.trim()) return;
    await navigator.clipboard.writeText(aiCopyOutput.value);
    showToast('Mensaje copiado al portapapeles.');
  });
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

  showToast('Rifa creada con la plantilla maestra 9:16.');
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
  pendingLogoBlob = null;
  pendingPrizeBlob = null;
  selectedRawPrizeFile = null;
  inputLogoFile.value = '';
  inputPrizeFile.value = '';
  btnRemoveBg.disabled = true;

  hydrateFormFromRaffle(data);
  await loadTicketsForRaffle(data);

  dashboardView.classList.add('hidden');
  workspaceView.classList.remove('hidden');
  btnBackDashboard.classList.remove('hidden');
  switchTab('design');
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
  colorBg.value = p.bg || MASTER_PALETTE_DEFAULTS.bg;
  colorPrimary.value = p.primary || MASTER_PALETTE_DEFAULTS.primary;
  colorSecondary.value = p.secondary || MASTER_PALETTE_DEFAULTS.secondary;
  colorAccent.value = p.accent || MASTER_PALETTE_DEFAULTS.accent;
  colorText.value = p.text || MASTER_PALETTE_DEFAULTS.text;

  if (inputMarkMode) {
    inputMarkMode.value = p.mark_mode === 'tint-fill' ? 'tint-fill' : 'emoji';
  }
  if (inputStartAtOne) {
    inputStartAtOne.value = p.start_at_one ? 'true' : 'false';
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
      pendingLogoBlob = null;
    }
    if (pendingPrizeBlob) {
      prizeImageUrl = await uploadAsset(pendingPrizeBlob, 'prize');
      pendingPrizeBlob = null;
    }

    // Merge seguro: preserva template_id, contact_text y claves reservadas (custom_bg_url, grid_rect)
    const mergedPalette = {
      ...MASTER_PALETTE_DEFAULTS,
      ...(activeRaffle.palette || {}),
      bg: colorBg.value,
      primary: colorPrimary.value,
      secondary: colorSecondary.value,
      accent: colorAccent.value,
      text: colorText.value,
      template_id: activeRaffle.palette?.template_id || DEFAULT_TEMPLATE_ID,
      mark_mode: inputMarkMode ? inputMarkMode.value : (activeRaffle.palette?.mark_mode || 'emoji'),
      start_at_one: inputStartAtOne ? inputStartAtOne.value === 'true' : Boolean(activeRaffle.palette?.start_at_one)
    };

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
      palette: mergedPalette
    };

    const { data, error } = await supabase
      .from('raffles')
      .update(updatedFields)
      .eq('id', activeRaffle.id)
      .select()
      .single();

    if (error) throw error;

    activeRaffle = data;
    hydrateFormFromRaffle(data);
    await loadTicketsForRaffle(data);
    showToast('Diseño y datos guardados en la nube.');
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
  if (!activeRaffle) return;
  await renderPost(activePostMode, postCanvas, activeRaffle, getTicketsMap());
}

async function generateWhatsappCopy() {
  if (!activeRaffle) return;
  const ticketsMap = getTicketsMap();
  const startAtOne = Boolean(activeRaffle.palette?.start_at_one);
  const unpaidNumbers = [];

  ticketsMap.forEach((t, num) => {
    if (!t.is_paid) {
      unpaidNumbers.push(startAtOne ? String(num + 1) : String(num).padStart(2, '0'));
    }
  });

  const availableCount = Math.max(0, activeRaffle.total_numbers - ticketsMap.size);
  const winnerTicket = activeRaffle.winner_number != null ? ticketsMap.get(Number(activeRaffle.winner_number)) : null;
  const winnerDisplay = activeRaffle.winner_number != null
    ? (startAtOne ? String(Number(activeRaffle.winner_number) + 1) : String(activeRaffle.winner_number).padStart(2, '0'))
    : '--';

  btnGenerateCopy.disabled = true;
  btnGenerateCopy.textContent = 'Redactando...';

  try {
    const res = await fetch('/api/generate-copy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: activePostMode,
        title: activeRaffle.title,
        prize: activeRaffle.prize_name,
        price: formatCurrency(activeRaffle.ticket_price),
        drawDate: formatDrawDate(activeRaffle.draw_date),
        lottery: activeRaffle.lottery_info,
        paymentInfo: activeRaffle.payment_info,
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
      aiCopyOutput.value = `🎟️ ¡${activeRaffle.title}! Participa por: ${activeRaffle.prize_name}.\n💰 Valor: ${formatCurrency(activeRaffle.ticket_price)} el número.\n📅 Juega el ${formatDrawDate(activeRaffle.draw_date)} (${activeRaffle.lottery_info || 'Lotería oficial'}).\n🔥 ¡Quedan solo ${availableCount} números disponibles! Escríbeme para apartar el tuyo.`;
    } else if (activePostMode === 'collection') {
      aiCopyOutput.value = `⏰ ¡Atención! Nuestra rifa "${activeRaffle.title}" juega el ${formatDrawDate(activeRaffle.draw_date)}.\nRecuerda: ¡boleta sin pagar no juega!\n💳 Medios de pago: ${activeRaffle.payment_info || 'Escríbeme por interno'}.\nNúmeros pendientes: ${unpaidNumbers.join(', ') || 'Ninguno'}.`;
    } else {
      aiCopyOutput.value = `🏆 ¡Tenemos ganador en ${activeRaffle.title}!\n🎉 Número ganador: #${winnerDisplay} — ${winnerTicket?.buyer_name || 'Por confirmar'}.\n¡Gracias a todos por participar!`;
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