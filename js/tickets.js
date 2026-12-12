import { supabase, showToast, formatCurrency, formatDrawDate } from './supabaseClient.js';
import { renderReceiptCard, canvasToPngFile, downloadCanvasPNG } from './canvasEngine.js';

const TOTAL_TICKETS = 100;

let currentRaffle = null;
let isCollaboratorView = false;
let ticketsMap = new Map();
let activeFilter = 'all';
let searchTerm = '';
let onTicketsChangedCallback = null;

let multiSelectActive = false;
const selectedNumbers = new Set();
let batchNumbersInModal = null;

const ticketsGrid = document.getElementById('tickets-grid');
const statAvailable = document.getElementById('stat-available');
const statPending = document.getElementById('stat-pending');
const statPaid = document.getElementById('stat-paid');
const statRevenue = document.getElementById('stat-revenue');
const searchInput = document.getElementById('ticket-search');

const btnMultiSelect = document.getElementById('btn-multi-select');
const btnCopyAvailable = document.getElementById('btn-copy-available');
const btnOpenPendingBuyers = document.getElementById('btn-open-pending-buyers');
const multiSelectBar = document.getElementById('multi-select-bar');
const multiSelectSummary = document.getElementById('multi-select-summary');
const btnMultiAssign = document.getElementById('btn-multi-assign');
const btnMultiRelease = document.getElementById('btn-multi-release');
const btnMultiClear = document.getElementById('btn-multi-clear');

// Modal de boleta + comprobante digital
const modal = document.getElementById('ticket-modal');
const modalTitle = document.getElementById('modal-ticket-title');
const modalForm = document.getElementById('ticket-modal-form');
const modalNumberInput = document.getElementById('modal-ticket-number');
const modalBuyerName = document.getElementById('modal-buyer-name');
const modalBuyerContact = document.getElementById('modal-buyer-contact');
const modalIsPaid = document.getElementById('modal-is-paid');
const btnRelease = document.getElementById('btn-release-ticket');
const btnSendReceipt = document.getElementById('btn-send-receipt');
const btnCloseModal = document.getElementById('btn-close-modal');

// Modal Pendientes por cobrar (agrupado por comprador)
const pendingModal = document.getElementById('pending-buyers-modal');
const btnClosePendingModal = document.getElementById('btn-close-pending-modal');
const pendingBuyersList = document.getElementById('pending-buyers-list');
const pendingBuyersTotalEl = document.getElementById('pending-buyers-total');

const winnerBar = document.querySelector('.winner-bar');
const winnerInput = document.getElementById('input-winner-number');
const btnSaveWinner = document.getElementById('btn-save-winner');
const winnerPreviewName = document.getElementById('winner-preview-name');

let listenersBound = false;

export function initTicketsModule(onChange) {
  onTicketsChangedCallback = onChange;
  if (listenersBound) return;
  listenersBound = true;

  document.querySelectorAll('.filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeFilter = btn.dataset.filter;
      renderTicketsGrid();
    });
  });

  searchInput.addEventListener('input', (e) => {
    searchTerm = e.target.value.trim().toLowerCase();
    renderTicketsGrid();
  });

  btnMultiSelect?.addEventListener('click', () => {
    if (multiSelectActive) exitMultiSelectMode();
    else {
      multiSelectActive = true;
      selectedNumbers.clear();
      updateMultiSelectUI();
      renderTicketsGrid();
    }
  });

  btnMultiClear?.addEventListener('click', exitMultiSelectMode);
  btnMultiAssign?.addEventListener('click', openBatchTicketModal);
  btnMultiRelease?.addEventListener('click', releaseSelectedTicketsBatch);
  btnCopyAvailable?.addEventListener('click', copyAvailableTickets);

  // Pendientes por cobrar agrupados
  btnOpenPendingBuyers?.addEventListener('click', openPendingBuyersModal);
  btnClosePendingModal?.addEventListener('click', () => pendingModal.classList.add('hidden'));
  pendingModal?.addEventListener('click', (e) => {
    if (e.target === pendingModal) pendingModal.classList.add('hidden');
  });

  // Comprobante digital PNG
  modalIsPaid.addEventListener('change', updateReceiptButtonVisibility);
  modalBuyerName.addEventListener('input', updateReceiptButtonVisibility);
  btnSendReceipt?.addEventListener('click', sendDigitalReceiptForCurrentModal);

  btnCloseModal.addEventListener('click', closeTicketModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeTicketModal();
  });

  modalForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentRaffle) return;

    const buyerName = modalBuyerName.value.trim();
    const buyerContact = modalBuyerContact.value.trim();
    const isPaid = modalIsPaid.checked;

    if (!buyerName) {
      showToast('Escribe el nombre del comprador.', 'warn');
      return;
    }

    const nowIso = new Date().toISOString();
    const isBatch = Array.isArray(batchNumbersInModal) && batchNumbersInModal.length > 0;
    const targetNums = isBatch ? batchNumbersInModal : [Number(modalNumberInput.value)];

    const rows = targetNums.map((num) => ({
      raffle_id: currentRaffle.id,
      ticket_number: num,
      buyer_name: buyerName,
      buyer_contact: buyerContact || null,
      is_paid: isPaid,
      updated_at: nowIso
    }));

    const { data, error } = await supabase
      .from('tickets')
      .upsert(rows, { onConflict: 'raffle_id,ticket_number' })
      .select();

    if (error) {
      showToast(`Error guardando boleta(s): ${error.message}`, 'error'); return; }  (data \vert{}\vert{} []).forEach((saved) => ticketsMap.set(saved.ticket_number, saved)); if (isBatch) exitMultiSelectMode(false); renderTicketsUI(); if (onTicketsChangedCallback) onTicketsChangedCallback(ticketsMap);  if (isPaid) { batchNumbersInModal = isBatch ? targetNums : null; updateReceiptButtonVisibility(); showToast('✅ Guardado como PAGADO. Pulsa "🎟️ Enviar comprobante" para enviarlo al cliente.'); } else { closeTicketModal(); showToast(isBatch ? `${rows.length} boletas apartadas para ${buyerName}.` : `Boleta #${String(targetNums[0]).padStart(2, '0')} actualizada.`);
    }
  });

  btnRelease.addEventListener('click', async () => {
    if (!currentRaffle) return;
    const ticketNumber = Number(modalNumberInput.value);
    const existing = ticketsMap.get(ticketNumber);
    if (!existing) return;

    const { error } = await supabase.from('tickets').delete().eq('id', existing.id);
    if (error) {
      showToast(`No se pudo liberar: ${error.message}`, 'error'); return; }  ticketsMap.delete(ticketNumber); closeTicketModal(); renderTicketsUI(); showToast(`Número #${String(ticketNumber).padStart(2, '0')} liberado.`);
    if (onTicketsChangedCallback) onTicketsChangedCallback(ticketsMap);
  });

  btnSaveWinner.addEventListener('click', async () => {
    if (!currentRaffle || isCollaboratorView) return;
    const raw = winnerInput.value.trim();
    const winnerNumber = raw === '' ? null : Number(raw);

    if (winnerNumber !== null && (winnerNumber < 0 || winnerNumber > 99)) {
      showToast('El número ganador debe estar entre 00 y 99.', 'warn');
      return;
    }

    const { error } = await supabase
      .from('raffles')
      .update({ winner_number: winnerNumber })
      .eq('id', currentRaffle.id);

    if (error) {
      showToast(`Error guardando ganador: ${error.message}`, 'error');
      return;
    }

    currentRaffle.winner_number = winnerNumber;
    updateWinnerPreview();
    showToast('Número ganador guardado.');
    if (onTicketsChangedCallback) onTicketsChangedCallback(ticketsMap);
  });
}

export async function loadTicketsForRaffle(raffle, { isCollaborator = false } = {}) {
  currentRaffle = raffle;
  isCollaboratorView = Boolean(isCollaborator);
  ticketsMap = new Map();
  exitMultiSelectMode(false);

  if (winnerBar) winnerBar.classList.toggle('hidden', isCollaboratorView);

  const { data, error } = await supabase
    .from('tickets')
    .select('*')
    .eq('raffle_id', raffle.id)
    .order('ticket_number', { ascending: true });

  if (error) {
    showToast(`Error cargando boletas: ${error.message}`, 'error');
    return ticketsMap;
  }

  (data || []).forEach((t) => {
    if (t.ticket_number >= 0 && t.ticket_number <= 99) {
      ticketsMap.set(t.ticket_number, t);
    }
  });

  winnerInput.value = raffle.winner_number ?? '';
  winnerInput.min = '0';
  winnerInput.max = '99';
  renderTicketsUI();
  return ticketsMap;
}

export function getTicketsMap() {
  return ticketsMap;
}

/* ============================================================================
 * COBRO 1 A 1 AGRUPADO POR COMPRADOR
 * ========================================================================== */

function openPendingBuyersModal() {
  if (!currentRaffle) return;
  const price = Number(currentRaffle.ticket_price || 0);
  const grouped = new Map();

  ticketsMap.forEach((t) => {
    if (t.is_paid) return;
    const displayName = (t.buyer_name || 'Sin nombre').trim();
    const key = displayName.toLowerCase();
    if (!grouped.has(key)) {
      grouped.set(key, { name: displayName, numbers: [] });
    }
    grouped.get(key).numbers.push(t.ticket_number);
  });

  const buyers = Array.from(grouped.values()).sort((a, b) => b.numbers.length - a.numbers.length);
  const totalUnpaidTickets = buyers.reduce((acc, b) => acc + b.numbers.length, 0);

  pendingBuyersTotalEl.textContent = totalUnpaidTickets === 0
    ? '¡Excelente! No tienes pagos pendientes.'
    : `${buyers.length} persona(s) ·${totalUnpaidTickets} boleta(s) · Por cobrar: ${formatCurrency(totalUnpaidTickets * price)}`;  pendingBuyersList.innerHTML = '';  if (buyers.length === 0) { pendingBuyersList.innerHTML = '<p class="muted small" style="text-align:center;padding:1.5rem 0;">Todas las boletas apartadas están pagadas 🎉</p>'; } else { buyers.forEach((buyer) => { const sorted = buyer.numbers.sort((a, b) => a - b); const formattedNums = sorted.map((n) => `#${String(n).padStart(2, '0')}`).join(', ');
      const totalDue = sorted.length * price;

      const row = document.createElement('div');
      row.className = 'pending-buyer-row';
      row.innerHTML = `
        <div class="pending-buyer-info">
          <strong>${escapeHtml(buyer.name)}</strong>
          <span class="small muted">${formattedNums}</span>
          <span class="small" style="color:var(--primary);font-weight:600;">Total pendiente: ${formatCurrency(totalDue)}</span>
        </div>
        <button type="button" class="btn btn-primary btn-sm">📋 Copiar cobro</button>
      `;

      row.querySelector('button').addEventListener('click', async () => {
        const msg = `¡Hola ${buyer.name}! 😊 Te escribo con mucho cariño para recordarte tu participación en nuestra rifa "${currentRaffle.title}" (juega el ${formatDrawDate(currentRaffle.draw_date)}).\n\nTienes ${sorted.length === 1 ? 'apartado el número' : 'apartados los números'}: ${formatted
