import { supabase, showToast, formatCurrency } from './supabaseClient.js';

const TOTAL_TICKETS = 100;

let currentRaffle = null;
let ticketsMap = new Map();
let activeFilter = 'all';
let searchTerm = '';
let onTicketsChangedCallback = null;

// Estado de selección múltiple (Fase 14)
let multiSelectActive = false;
const selectedNumbers = new Set();
let batchNumbersInModal = null;

const ticketsGrid = document.getElementById('tickets-grid');
const statAvailable = document.getElementById('stat-available');
const statPending = document.getElementById('stat-pending');
const statPaid = document.getElementById('stat-paid');
const statRevenue = document.getElementById('stat-revenue');
const searchInput = document.getElementById('ticket-search');

// Botones operativos (Fase 14)
const btnMultiSelect = document.getElementById('btn-multi-select');
const btnCopyAvailable = document.getElementById('btn-copy-available');
const multiSelectBar = document.getElementById('multi-select-bar');
const multiSelectSummary = document.getElementById('multi-select-summary');
const btnMultiAssign = document.getElementById('btn-multi-assign');
const btnMultiRelease = document.getElementById('btn-multi-release');
const btnMultiClear = document.getElementById('btn-multi-clear');

// Modal compartido (individual y lote)
const modal = document.getElementById('ticket-modal');
const modalTitle = document.getElementById('modal-ticket-title');
const modalForm = document.getElementById('ticket-modal-form');
const modalNumberInput = document.getElementById('modal-ticket-number');
const modalBuyerName = document.getElementById('modal-buyer-name');
const modalBuyerContact = document.getElementById('modal-buyer-contact');
const modalIsPaid = document.getElementById('modal-is-paid');
const btnRelease = document.getElementById('btn-release-ticket');
const btnCloseModal = document.getElementById('btn-close-modal');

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

  // Toggle selección múltiple
  btnMultiSelect?.addEventListener('click', () => {
    if (multiSelectActive) {
      exitMultiSelectMode();
    } else {
      multiSelectActive = true;
      selectedNumbers.clear();
      updateMultiSelectUI();
      renderTicketsGrid();
    }
  });

  btnMultiClear?.addEventListener('click', exitMultiSelectMode);
  btnMultiAssign?.addEventListener('click', openBatchTicketModal);
  btnMultiRelease?.addEventListener('click', releaseSelectedTicketsBatch);

  // Botón copiar disponibles
  btnCopyAvailable?.addEventListener('click', copyAvailableTickets);

  btnCloseModal.addEventListener('click', closeTicketModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeTicketModal();
  });

  // Guardado individual o en lote (una sola consulta upsert)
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
      showToast(`Error guardando boleta(s): ${error.message}`, 'error');
      return;
    }

    (data || []).forEach((saved) => ticketsMap.set(saved.ticket_number, saved));
    closeTicketModal();

    if (isBatch) {
      exitMultiSelectMode(false);
      showToast(`${rows.length} boletas asignadas a ${buyerName}.`);
    } else {
      showToast(`Boleta #${String(targetNums[0]).padStart(2, '0')} actualizada.`);
    }

    renderTicketsUI();
    if (onTicketsChangedCallback) onTicketsChangedCallback(ticketsMap);
  });

  // Liberar individual
  btnRelease.addEventListener('click', async () => {
    if (!currentRaffle) return;
    const ticketNumber = Number(modalNumberInput.value);
    const existing = ticketsMap.get(ticketNumber);
    if (!existing) return;

    const { error } = await supabase
      .from('tickets')
      .delete()
      .eq('id', existing.id);

    if (error) {
      showToast(`No se pudo liberar: ${error.message}`, 'error');
      return;
    }

    ticketsMap.delete(ticketNumber);
    closeTicketModal();
    renderTicketsUI();
    showToast(`Número #${String(ticketNumber).padStart(2, '0')} liberado.`);
    if (onTicketsChangedCallback) onTicketsChangedCallback(ticketsMap);
  });

  btnSaveWinner.addEventListener('click', async () => {
    if (!currentRaffle) return;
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

export async function loadTicketsForRaffle(raffle) {
  currentRaffle = raffle;
  ticketsMap = new Map();
  exitMultiSelectMode(false);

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
 * SELECCIÓN MÚLTIPLE Y COPIADO DE DISPONIBLES (FASE 14)
 * ========================================================================== */

function exitMultiSelectMode(rerender = true) {
  multiSelectActive = false;
  selectedNumbers.clear();
  updateMultiSelectUI();
  if (rerender) renderTicketsGrid();
}

function toggleTicketSelection(num) {
  if (selectedNumbers.has(num)) {
    selectedNumbers.delete(num);
  } else {
    selectedNumbers.add(num);
  }
  updateMultiSelectUI();
  renderTicketsGrid();
}

function updateMultiSelectUI() {
  btnMultiSelect?.classList.toggle('active', multiSelectActive);
  multiSelectBar?.classList.toggle('hidden', !multiSelectActive);
  document.getElementById('tab-tickets')?.classList.toggle('has-multi-bar', multiSelectActive);

  if (!multiSelectActive) return;

  const count = selectedNumbers.size;
  const price = Number(currentRaffle?.ticket_price || 0);
  const total = count * price;

  if (multiSelectSummary) {
    multiSelectSummary.textContent = count === 0
      ? 'Toca los números en el tablero para seleccionarlos'
      : `${count} boleta${count === 1 ? '' : 's'} seleccionada${count === 1 ? '' : 's'} · Total: ${formatCurrency(total)}`;
  }

  if (btnMultiAssign) btnMultiAssign.disabled = count === 0;

  const occupiedSelected = Array.from(selectedNumbers).filter((n) => ticketsMap.has(n));
  if (btnMultiRelease) {
    btnMultiRelease.classList.toggle('hidden', occupiedSelected.length === 0);
    btnMultiRelease.disabled = occupiedSelected.length === 0;
  }
}

function openBatchTicketModal() {
  if (selectedNumbers.size === 0) return;
  const sorted = Array.from(selectedNumbers).sort((a, b) => a - b);
  batchNumbersInModal = sorted;

  const previewList = sorted.slice(0, 6).map((n) => `#${String(n).padStart(2, '0')}`).join(', ');
  const suffix = sorted.length > 6 ? ` +${sorted.length - 6}` : '';

  modalTitle.textContent = `Asignar ${sorted.length} boleta${sorted.length === 1 ? '' : 's'} (${previewList}${suffix})`;
  modalNumberInput.value = '';
  modalBuyerName.value = '';
  modalBuyerContact.value = '';
  modalIsPaid.checked = false;

  btnRelease.classList.add('hidden');
  modal.classList.remove('hidden');
  modalBuyerName.focus();
}

async function releaseSelectedTicketsBatch() {
  if (!currentRaffle) return;
  const occupiedNums = Array.from(selectedNumbers)
    .filter((n) => ticketsMap.has(n))
    .sort((a, b) => a - b);

  if (occupiedNums.length === 0) return;

  const listStr = occupiedNums.map((n) => `#${String(n).padStart(2, '0')}`).join(', ');
  const confirmed = window.confirm(`¿Liberar ${occupiedNums.length} boleta(s) ocupada(s): ${listStr}?`);
  if (!confirmed) return;

  const { error } = await supabase
    .from('tickets')
    .delete()
    .eq('raffle_id', currentRaffle.id)
    .in('ticket_number', occupiedNums);

  if (error) {
    showToast(`No se pudieron liberar: ${error.message}`, 'error');
    return;
  }

  occupiedNums.forEach((n) => ticketsMap.delete(n));
  exitMultiSelectMode(false);
  renderTicketsUI();
  showToast(`${occupiedNums.length} boleta(s) liberada(s).`);
  if (onTicketsChangedCallback) onTicketsChangedCallback(ticketsMap);
}

async function copyAvailableTickets() {
  const available = [];
  for (let i = 0; i < TOTAL_TICKETS; i++) {
    if (!ticketsMap.has(i)) available.push(String(i).padStart(2, '0'));
  }

  if (available.length === 0) {
    showToast('¡Todos los números están agotados!', 'warn');
    return;
  }

  const text = `Disponibles (${available.length}): ${available.join(', ')}`;
  const copied = await copyTextWithFallback(text);

  if (copied) {
    showToast(`Lista de ${available.length} números disponibles copiada.`);
  } else {
    showToast('No se pudo acceder al portapapeles.', 'error');
  }
}

async function copyTextWithFallback(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Usa respaldo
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
 * RENDER DE MÉTRICAS, GRILLA Y MODAL INDIVIDUAL
 * ========================================================================== */

function renderTicketsUI() {
  updateMetrics();
  updateWinnerPreview();
  renderTicketsGrid();
}

function updateMetrics() {
  if (!currentRaffle) return;
  let paid = 0;
  let pending = 0;

  ticketsMap.forEach((t) => {
    if (t.is_paid) paid++;
    else pending++;
  });

  const available = Math.max(0, TOTAL_TICKETS - paid - pending);
  const revenue = paid * Number(currentRaffle.ticket_price || 0);

  statAvailable.textContent = available;
  statPending.textContent = pending;
  statPaid.textContent = paid;
  statRevenue.textContent = formatCurrency(revenue);
}

function updateWinnerPreview() {
  if (!currentRaffle || currentRaffle.winner_number === null || currentRaffle.winner_number === undefined) {
    winnerPreviewName.textContent = 'Sin ganador asignado';
    return;
  }
  const num = Number(currentRaffle.winner_number);
  const ticket = ticketsMap.get(num);
  const numStr = String(num).padStart(2, '0');

  if (!ticket) {
    winnerPreviewName.textContent = `Número #${numStr} no fue vendido (disponible).`;
  } else {
    const status = ticket.is_paid ? 'PAGADO ✅' : 'PENDIENTE DE PAGO ⚠️';
    winnerPreviewName.textContent = `#${numStr} — ${ticket.buyer_name} (${status})`;
  }
}

function renderTicketsGrid() {
  if (!currentRaffle) return;
  ticketsGrid.innerHTML = '';

  for (let num = 0; num < TOTAL_TICKETS; num++) {
    const ticket = ticketsMap.get(num);
    const numStr = String(num).padStart(2, '0');
    const status = !ticket ? 'available' : ticket.is_paid ? 'paid' : 'pending';

    if (activeFilter !== 'all' && activeFilter !== status) continue;
    if (searchTerm) {
      const matchNum = numStr.includes(searchTerm);
      const matchName = ticket?.buyer_name?.toLowerCase().includes(searchTerm);
      if (!matchNum && !matchName) continue;
    }

    const isSelected = multiSelectActive && selectedNumbers.has(num);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `ticket-cell ${status}${isSelected ? ' selected' : ''}`;
    btn.innerHTML = `
      ${isSelected ? '<span class="t-check" aria-hidden="true">✓</span>' : ''}
      <span class="t-num">${numStr}</span>
      <span class="t-buyer">${ticket ? (ticket.is_paid ? '✅ ' : '⏳ ') + escapeHtml(ticket.buyer_name) : 'Libre'}</span>
    `;
    btn.addEventListener('click', () => {
      if (multiSelectActive) {
        toggleTicketSelection(num);
      } else {
        openSingleTicketModal(num);
      }
    });
    ticketsGrid.appendChild(btn);
  }
}

function openSingleTicketModal(num) {
  batchNumbersInModal = null;
  const ticket = ticketsMap.get(num);
  modalTitle.textContent = `Boleta #${String(num).padStart(2, '0')}`;
  modalNumberInput.value = num;
  modalBuyerName.value = ticket?.buyer_name || '';
  modalBuyerContact.value = ticket?.buyer_contact || '';
  modalIsPaid.checked = Boolean(ticket?.is_paid);

  btnRelease.classList.toggle('hidden', !ticket);
  modal.classList.remove('hidden');
  modalBuyerName.focus();
}

function closeTicketModal() {
  batchNumbersInModal = null;
  modal.classList.add('hidden');
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}
