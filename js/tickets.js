import { supabase, showToast, formatCurrency, formatDrawDate } from './supabaseClient.js';
import { renderReceiptCard, canvasToPngFile, downloadCanvasPNG } from './canvasEngine.js';
import { triggerCoffeeNudge } from './support.js';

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
let isCurrentModalSavedPaid = false;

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

// Modal de boleta + comprobante
const modal = document.getElementById('ticket-modal');
const modalTitle = document.getElementById('modal-ticket-title');
const modalForm = document.getElementById('ticket-modal-form');
const modalNumberInput = document.getElementById('modal-ticket-number');
const modalBuyerName = document.getElementById('modal-buyer-name');
const modalBuyerContact = document.getElementById('modal-buyer-contact');
const modalIsPaid = document.getElementById('modal-is-paid');
const btnRelease = document.getElementById('btn-release-ticket');
const btnSendReceipt = document.getElementById('btn-send-receipt');
const btnDoneModal = document.getElementById('btn-done-modal');
const paidConfirmationBox = document.getElementById('modal-paid-confirmation');
const btnCloseModal = document.getElementById('btn-close-modal');

// Modal Apartadas por cobrar (agrupado por comprador)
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

  const ticketFilterBtns = document.querySelectorAll('#tab-tickets .filter-btn');
  ticketFilterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      ticketFilterBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeFilter = btn.dataset.filter;
      renderTicketsGrid();
    });
  });

  searchInput?.addEventListener('input', (e) => {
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

  // Modal Apartadas por cobrar agrupadas
  btnOpenPendingBuyers?.addEventListener('click', openPendingBuyersModal);
  btnClosePendingModal?.addEventListener('click', () => pendingModal.classList.add('hidden'));
  pendingModal?.addEventListener('click', (e) => {
    if (e.target === pendingModal) pendingModal.classList.add('hidden');
  });

  // Botón Comprobante digital PNG (solo visible tras guardar como pagada)
  modalIsPaid?.addEventListener('change', () => {
    isCurrentModalSavedPaid = false;
    updateReceiptButtonVisibility();
  });
  modalBuyerName?.addEventListener('input', () => {
    isCurrentModalSavedPaid = false;
    updateReceiptButtonVisibility();
  });
  btnSendReceipt?.addEventListener('click', sendDigitalReceiptForCurrentModal);
  btnDoneModal?.addEventListener('click', closeTicketModal);

  btnCloseModal?.addEventListener('click', closeTicketModal);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeTicketModal();
  });

  modalForm?.addEventListener('submit', async (e) => {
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
    if (isBatch) exitMultiSelectMode(false);
    renderTicketsUI();
    if (onTicketsChangedCallback) onTicketsChangedCallback(ticketsMap);

    if (isPaid) {
      batchNumbersInModal = isBatch ? targetNums : null;
      isCurrentModalSavedPaid = true;
      updateReceiptButtonVisibility();
      showToast('✅ Guardado como PAGADO. Pulsa "🎟️ Enviar comprobante" para compartirlo.');
    } else {
      closeTicketModal();
      showToast(isBatch ? `${rows.length} boletas apartadas para ${buyerName}.` : `Boleta #${String(targetNums[0]).padStart(2, '0')} actualizada.`);
    }
  });

  btnRelease?.addEventListener('click', async () => {
    if (!currentRaffle) return;
    const ticketNumber = Number(modalNumberInput.value);
    const existing = ticketsMap.get(ticketNumber);
    if (!existing) return;

    const { error } = await supabase.from('tickets').delete().eq('id', existing.id);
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

  btnSaveWinner?.addEventListener('click', async () => {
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
    if (winnerNumber !== null) {
      triggerCoffeeNudge('winner');
    }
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
 * COBRO 1 A 1 AGRUPADO POR COMPRADOR (FASE 15)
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
    : `${buyers.length} persona(s) · ${totalUnpaidTickets} boleta(s) · Por cobrar: ${formatCurrency(totalUnpaidTickets * price)}`;

  pendingBuyersList.innerHTML = '';

  if (buyers.length === 0) {
    pendingBuyersList.innerHTML = '<p class="muted small" style="text-align:center;padding:1.5rem 0;">Todas las boletas apartadas están pagadas 🎉</p>';
  } else {
    buyers.forEach((buyer) => {
      const sorted = buyer.numbers.sort((a, b) => a - b);
      const formattedNums = sorted.map((n) => `#${String(n).padStart(2, '0')}`).join(', ');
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
        const msg = `¡Hola ${buyer.name}! 😊 Te escribo con mucho cariño para recordarte tu participación en nuestra rifa "${currentRaffle.title}" (juega el ${formatDrawDate(currentRaffle.draw_date)}).\n\nTienes ${sorted.length === 1 ? 'apartado el número' : 'apartados los números'}: ${formattedNums}.\n💰 Total pendiente: ${formatCurrency(totalDue)}.\n\nApenas realices tu pago me envías el comprobante para dejarte confirmado(a). ¡Mucha suerte! 🍀`;
        const ok = await copyTextWithFallback(msg);
        showToast(ok ? `Mensaje de cobro para ${buyer.name} copiado.` : 'No se pudo copiar el mensaje.', ok ? 'success' : 'error');
      });

      pendingBuyersList.appendChild(row);
    });
  }

  pendingModal.classList.remove('hidden');
}

/* ============================================================================
 * COMPROBANTE DIGITAL PNG (FASE 15 + FASE 17)
 * ========================================================================== */

function updateReceiptButtonVisibility() {
  const showReceipt = Boolean(
    isCurrentModalSavedPaid &&
    modalIsPaid?.checked &&
    modalBuyerName?.value.trim().length > 0
  );
  btnSendReceipt?.classList.toggle('hidden', !showReceipt);
  btnDoneModal?.classList.toggle('hidden', !showReceipt);
  paidConfirmationBox?.classList.toggle('hidden', !showReceipt);
}

async function sendDigitalReceiptForCurrentModal() {
  if (!currentRaffle) return;
  const buyerName = modalBuyerName.value.trim();
  if (!buyerName) return;

  btnSendReceipt.disabled = true;
  btnSendReceipt.textContent = '🎟️ Generando...';

  try {
    const normalized = buyerName.toLowerCase();
    const numsSet = new Set();

    ticketsMap.forEach((t) => {
      if (t.is_paid && (t.buyer_name || '').trim().toLowerCase() === normalized) {
        numsSet.add(t.ticket_number);
      }
    });

    if (Array.isArray(batchNumbersInModal) && batchNumbersInModal.length > 0) {
      batchNumbersInModal.forEach((n) => numsSet.add(n));
    } else if (modalNumberInput.value !== '') {
      numsSet.add(Number(modalNumberInput.value));
    }

    const paidNumbers = Array.from(numsSet).sort((a, b) => a - b);
    const offscreen = document.createElement('canvas');
    await renderReceiptCard(offscreen, currentRaffle, buyerName, paidNumbers);

    const slug = buyerName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const filename = `comprobante-${slug}.png`;
    const file = await canvasToPngFile(offscreen, filename);

    const canShare =
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] });

    if (canShare) {
      const numsText = paidNumbers.map((n) => `#${String(n).padStart(2, '0')}`).join(', ');
      await navigator.share({
        files: [file],
        title: `Comprobante — ${currentRaffle.title}`,
        text: `🎟️ ¡Pago confirmado, ${buyerName}! Tus números en "${currentRaffle.title}": ${numsText}. ¡Mucha suerte!`
      });
      triggerCoffeeNudge('receipt');
    } else {
      downloadCanvasPNG(offscreen, filename);
      showToast('Comprobante PNG descargado listo para enviar por WhatsApp.');
      triggerCoffeeNudge('receipt');
    }
  } catch (err) {
    if (err?.name !== 'AbortError') {
      showToast(`Error generando comprobante: ${err.message}`, 'error');
    }
  } finally {
    btnSendReceipt.disabled = false;
    btnSendReceipt.textContent = '🎟️ Enviar comprobante';
  }
}

/* ============================================================================
 * SELECCIÓN MÚLTIPLE, COPIADO Y GRILLA
 * ========================================================================== */

function exitMultiSelectMode(rerender = true) {
  multiSelectActive = false;
  selectedNumbers.clear();
  updateMultiSelectUI();
  if (rerender) renderTicketsGrid();
}

function toggleTicketSelection(num) {
  if (selectedNumbers.has(num)) selectedNumbers.delete(num);
  else selectedNumbers.add(num);
  updateMultiSelectUI();
  renderTicketsGrid();
}

function updateMultiSelectUI() {
  btnMultiSelect?.classList.toggle('active', multiSelectActive);
  multiSelectBar?.classList.toggle('hidden', !multiSelectActive);
  document.getElementById('tab-tickets')?.classList.toggle('has-multi-bar', multiSelectActive);

  if (!multiSelectActive) return;

  const count = selectedNumbers.size;
  const total = count * Number(currentRaffle?.ticket_price || 0);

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
  isCurrentModalSavedPaid = false;

  const previewList = sorted.slice(0, 6).map((n) => `#${String(n).padStart(2, '0')}`).join(', ');
  const suffix = sorted.length > 6 ? ` +${sorted.length - 6}` : '';

  modalTitle.textContent = `Asignar ${sorted.length} boleta${sorted.length === 1 ? '' : 's'} (${previewList}${suffix})`;
  modalNumberInput.value = '';
  modalBuyerName.value = '';
  modalBuyerContact.value = '';
  modalIsPaid.checked = false;

  btnRelease.classList.add('hidden');
  updateReceiptButtonVisibility();
  modal.classList.remove('hidden');

  if (window.matchMedia('(min-width: 768px)').matches) {
    modalBuyerName.focus();
  }
}

async function releaseSelectedTicketsBatch() {
  if (!currentRaffle) return;
  const occupiedNums = Array.from(selectedNumbers).filter((n) => ticketsMap.has(n)).sort((a, b) => a - b);
  if (occupiedNums.length === 0) return;

  const listStr = occupiedNums.map((n) => `#${String(n).padStart(2, '0')}`).join(', ');
  if (!window.confirm(`¿Liberar ${occupiedNums.length} boleta(s) ocupada(s): ${listStr}?`)) return;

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
  showToast(copied ? `Lista de ${available.length} números disponibles copiada.` : 'No se pudo copiar.', copied ? 'success' : 'error');
}

async function copyTextWithFallback(text) {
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
  winnerPreviewName.textContent = !ticket
    ? `Número #${numStr} no fue vendido (disponible).`
    : `#${numStr} — ${ticket.buyer_name} (${ticket.is_paid ? 'PAGADO ✅' : 'APARTADA SIN PAGAR ⚠️'})`;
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
      if (multiSelectActive) toggleTicketSelection(num);
      else openSingleTicketModal(num);
    });
    ticketsGrid.appendChild(btn);
  }
}

function openSingleTicketModal(num) {
  batchNumbersInModal = null;
  const ticket = ticketsMap.get(num);
  isCurrentModalSavedPaid = Boolean(ticket?.is_paid);

  modalTitle.textContent = `Boleta #${String(num).padStart(2, '0')}`;
  modalNumberInput.value = num;
  modalBuyerName.value = ticket?.buyer_name || '';
  modalBuyerContact.value = ticket?.buyer_contact || '';
  modalIsPaid.checked = Boolean(ticket?.is_paid);

  btnRelease.classList.toggle('hidden', !ticket);
  updateReceiptButtonVisibility();
  modal.classList.remove('hidden');

  if (window.matchMedia('(min-width: 768px)').matches) {
    modalBuyerName.focus();
  }
}

function closeTicketModal() {
  batchNumbersInModal = null;
  isCurrentModalSavedPaid = false;
  modal.classList.add('hidden');
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}
