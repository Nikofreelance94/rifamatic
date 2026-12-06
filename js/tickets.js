import { supabase, showToast, formatCurrency } from './supabaseClient.js';

let currentRaffle = null;
let ticketsMap = new Map();
let activeFilter = 'all';
let searchTerm = '';
let onTicketsChangedCallback = null;

const ticketsGrid = document.getElementById('tickets-grid');
const statAvailable = document.getElementById('stat-available');
const statPending = document.getElementById('stat-pending');
const statPaid = document.getElementById('stat-paid');
const statRevenue = document.getElementById('stat-revenue');
const searchInput = document.getElementById('ticket-search');

// Modal
const modal = document.getElementById('ticket-modal');
const modalTitle = document.getElementById('modal-ticket-title');
const modalForm = document.getElementById('ticket-modal-form');
const modalNumberInput = document.getElementById('modal-ticket-number');
const modalBuyerName = document.getElementById('modal-buyer-name');
const modalBuyerContact = document.getElementById('modal-buyer-contact');
const modalIsPaid = document.getElementById('modal-is-paid');
const btnRelease = document.getElementById('btn-release-ticket');
const btnCloseModal = document.getElementById('btn-close-modal');

// Ganador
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

  btnCloseModal.addEventListener('click', closeTicketModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeTicketModal();
  });

  modalForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentRaffle) return;

    const ticketNumber = Number(modalNumberInput.value);
    const buyerName = modalBuyerName.value.trim();
    const buyerContact = modalBuyerContact.value.trim();
    const isPaid = modalIsPaid.checked;

    if (!buyerName) {
      showToast('Escribe el nombre del comprador.', 'warn');
      return;
    }

    const payload = {
      raffle_id: currentRaffle.id,
      ticket_number: ticketNumber,
      buyer_name: buyerName,
      buyer_contact: buyerContact || null,
      is_paid: isPaid,
      updated_at: new Date().toISOString()
    };

    const { data, error } = await supabase
      .from('tickets')
      .upsert(payload, { onConflict: 'raffle_id,ticket_number' })
      .select()
      .single();

    if (error) {
      showToast(`Error guardando boleta: ${error.message}`, 'error');
      return;
    }

    ticketsMap.set(ticketNumber, data);
    closeTicketModal();
    renderTicketsUI();
    showToast(`Boleta #${String(ticketNumber).padStart(2, '0')} actualizada.`);
    if (onTicketsChangedCallback) onTicketsChangedCallback(ticketsMap);
  });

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

    if (winnerNumber !== null && (winnerNumber < 0 || winnerNumber >= currentRaffle.total_numbers)) {
      showToast(`El número debe estar entre 0 y ${currentRaffle.total_numbers - 1}.`, 'warn');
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

  const { data, error } = await supabase
    .from('tickets')
    .select('*')
    .eq('raffle_id', raffle.id)
    .order('ticket_number', { ascending: true });

  if (error) {
    showToast(`Error cargando boletas: ${error.message}`, 'error');
    return ticketsMap;
  }

  (data || []).forEach((t) => ticketsMap.set(t.ticket_number, t));
  winnerInput.value = raffle.winner_number ?? '';
  winnerInput.max = raffle.total_numbers - 1;
  renderTicketsUI();
  return ticketsMap;
}

export function getTicketsMap() {
  return ticketsMap;
}

function renderTicketsUI() {
  updateMetrics();
  updateWinnerPreview();
  renderTicketsGrid();
}

function updateMetrics() {
  if (!currentRaffle) return;
  const total = currentRaffle.total_numbers;
  let paid = 0;
  let pending = 0;

  ticketsMap.forEach((t) => {
    if (t.is_paid) paid++;
    else pending++;
  });

  const available = Math.max(0, total - paid - pending);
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

  const total = currentRaffle.total_numbers;
  const padLen = total > 100 ? 3 : 2;

  for (let num = 0; num < total; num++) {
    const ticket = ticketsMap.get(num);
    const numStr = String(num).padStart(padLen, '0');
    const status = !ticket ? 'available' : ticket.is_paid ? 'paid' : 'pending';

    if (activeFilter !== 'all' && activeFilter !== status) continue;
    if (searchTerm) {
      const matchNum = numStr.includes(searchTerm);
      const matchName = ticket?.buyer_name?.toLowerCase().includes(searchTerm);
      if (!matchNum && !matchName) continue;
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `ticket-cell ${status}`;
    btn.innerHTML = `
      <span class="t-num">${numStr}</span>
      <span class="t-buyer">${ticket ? (ticket.is_paid ? '✅ ' : '⏳ ') + escapeHtml(ticket.buyer_name) : 'Libre'}</span>
    `;
    btn.addEventListener('click', () => openTicketModal(num));
    ticketsGrid.appendChild(btn);
  }
}

function openTicketModal(num) {
  const ticket = ticketsMap.get(num);
  const padLen = currentRaffle.total_numbers > 100 ? 3 : 2;

  modalTitle.textContent = `Boleta #${String(num).padStart(padLen, '0')}`;
  modalNumberInput.value = num;
  modalBuyerName.value = ticket?.buyer_name || '';
  modalBuyerContact.value = ticket?.buyer_contact || '';
  modalIsPaid.checked = Boolean(ticket?.is_paid);

  btnRelease.classList.toggle('hidden', !ticket);
  modal.classList.remove('hidden');
  modalBuyerName.focus();
}

function closeTicketModal() {
  modal.classList.add('hidden');
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}