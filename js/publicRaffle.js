import { supabase, formatCurrency, formatDrawDate, showToast } from './supabaseClient.js';
import { getBestTextOnBg } from './colorExtractor.js';
import { resolveRaffleDesign } from './templates.js';

const TOTAL_TICKETS = 100;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const loadingEl = document.getElementById('public-loading');
const notFoundEl = document.getElementById('public-not-found');
const contentEl = document.getElementById('public-content');
const btnRefresh = document.getElementById('btn-public-refresh');

const pubLogo = document.getElementById('pub-logo');
const pubPrizeImg = document.getElementById('pub-prize-img');
const pubTitle = document.getElementById('pub-title');
const pubPrizeName = document.getElementById('pub-prize-name');
const pubPrice = document.getElementById('pub-price');
const pubDate = document.getElementById('pub-date');
const pubLottery = document.getElementById('pub-lottery');
const pubAvailableCount = document.getElementById('pub-available-count');
const pubWinnerBanner = document.getElementById('pub-winner-banner');
const pubGrid = document.getElementById('public-tickets-grid');

const reserveBar = document.getElementById('public-reserve-bar');
const pubSelectedList = document.getElementById('pub-selected-list');
const pubSelectedTotal = document.getElementById('pub-selected-total');
const btnPubClear = document.getElementById('btn-pub-clear');
const btnPubWhatsapp = document.getElementById('btn-pub-whatsapp');

let raffleId = null;
let publicRaffle = null;
let occupiedSet = new Set();
const selectedSet = new Set();
let publicLoaderAnim = null;

function stopPublicLoader() {
  if (publicLoaderAnim && typeof publicLoaderAnim.destroy === 'function') {
    publicLoaderAnim.destroy();
    publicLoaderAnim = null;
  }
}

init();

function init() {
  const params = new URLSearchParams(window.location.search);
  raffleId = (params.get('id') || '').trim();

  if (!raffleId || !UUID_REGEX.test(raffleId)) {
    showNotFound();
    return;
  }

  if (document.getElementById('public-loader-lottie')) {
    import('./branding.js')
      .then(({ mountLottie }) =>
        mountLottie('public-loader-lottie', './assets/isologo-loader.json', {
          loop: true,
          fallbackImgId: 'public-loader-fallback'
        })
      )
      .then((anim) => {
        if (loadingEl?.classList.contains('hidden')) {
          anim?.destroy?.();
        } else {
          publicLoaderAnim = anim;
        }
      })
      .catch(() => {});
  }

  btnRefresh?.addEventListener('click', () => loadPublicRaffle(true));
  btnPubClear?.addEventListener('click', () => {
    selectedSet.clear();
    renderBoard();
    updateReserveBar();
  });

  document.querySelectorAll('.btn-random-pick').forEach((btn) => {
    btn.addEventListener('click', () => pickRandomNumbers(Number(btn.dataset.count) || 1));
  });

  loadPublicRaffle(false);
}

/**
 * Normaliza la respuesta de get_public_raffle sin importar si viene plana
 * o anidada en { raffle, tickets }.
 */
function normalizePublicPayload(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const raffle = raw.raffle && typeof raw.raffle === 'object'
    ? { ...raw.raffle, ...raw }
    : raw;

  if (!raffle.id && !raffle.title) return null;

  let occupied = [];
  if (Array.isArray(raw.occupied_numbers)) {
    occupied = raw.occupied_numbers.map(Number).filter(Number.isFinite);
  } else if (Array.isArray(raw.tickets)) {
    occupied = raw.tickets
      .map((t) => Number(t?.ticket_number ?? t?.number))
      .filter(Number.isFinite);
  }

  return { raffle, occupied };
}

async function loadPublicRaffle(isManualRefresh) {
  if (isManualRefresh && btnRefresh) {
    btnRefresh.disabled = true;
    btnRefresh.textContent = '⏳ Actualizando...';
  }

  try {
    const { data, error } = await supabase.rpc('get_public_raffle', {
      p_raffle_id: raffleId
    });

    const normalized = !error ? normalizePublicPayload(data) : null;
    if (!normalized) {
      showNotFound();
      return;
    }

    publicRaffle = normalized.raffle;
    occupiedSet = new Set(normalized.occupied);

    let removedConflicts = 0;
    Array.from(selectedSet).forEach((num) => {
      if (occupiedSet.has(num)) {
        selectedSet.delete(num);
        removedConflicts++;
      }
    });

    applyBrandTheme(publicRaffle);
    renderHeader(publicRaffle);
    renderBoard();
    updateReserveBar();

    loadingEl?.classList.add('hidden');
    stopPublicLoader();
    notFoundEl?.classList.add('hidden');
    contentEl?.classList.remove('hidden');
    btnRefresh?.classList.remove('hidden');

    if (isManualRefresh) {
      showToast(
        removedConflicts > 0
          ? `Tablero actualizado. ${removedConflicts} número(s) ya fueron apartados por otra persona.`
          : 'Disponibilidad actualizada en tiempo real.',
        removedConflicts > 0 ? 'warn' : 'success'
      );
    }
  } catch (err) {
    console.error('Error cargando rifa pública:', err);
    if (!publicRaffle) {
      showNotFound();
    } else {
      showToast(`No se pudo actualizar: ${err.message}`, 'error');
    }
  } finally {
    if (btnRefresh) {
      btnRefresh.disabled = false;
      btnRefresh.textContent = '🔄 Actualizar';
    }
  }
}

function showNotFound() {
  loadingEl?.classList.add('hidden');
  stopPublicLoader();
  contentEl?.classList.add('hidden');
  reserveBar?.classList.add('hidden');
  notFoundEl?.classList.remove('hidden');
}

function applyBrandTheme(raffle) {
  const { palette } = resolveRaffleDesign(raffle);
  const root = document.documentElement;
  root.style.setProperty('--pub-bg', palette.bg);
  root.style.setProperty('--pub-primary', palette.primary);
  root.style.setProperty('--pub-accent', palette.accent);
  root.style.setProperty('--pub-accent-text', getBestTextOnBg(palette.accent));
}

function renderHeader(r) {
  const safeTitle = r.title || 'Rifa Virtual';
  document.title = `${safeTitle} — Reservar en Rifamatic`;
  if (pubTitle) pubTitle.textContent = safeTitle;
  if (pubPrizeName) pubPrizeName.textContent = r.prize_name || '';
  if (pubPrice) pubPrice.textContent = formatCurrency(r.ticket_price);
  if (pubDate) pubDate.textContent = formatDrawDate(r.draw_date);
  if (pubLottery) pubLottery.textContent = r.lottery_info || 'Lotería oficial';

  const available = Math.max(0, TOTAL_TICKETS - occupiedSet.size);
  if (pubAvailableCount) pubAvailableCount.textContent = `${available} disponibles de ${TOTAL_TICKETS}`;

  if (pubLogo) {
    if (r.logo_url) {
      pubLogo.src = r.logo_url;
      pubLogo.classList.remove('hidden');
    } else {
      pubLogo.classList.add('hidden');
    }
  }

  if (pubPrizeImg) {
    if (r.prize_image_url) {
      pubPrizeImg.src = r.prize_image_url;
      pubPrizeImg.classList.remove('hidden');
    } else {
      pubPrizeImg.classList.add('hidden');
    }
  }

  if (pubWinnerBanner) {
    if (r.winner_number !== null && r.winner_number !== undefined) {
      pubWinnerBanner.textContent = `🏆 Sorteo finalizado · Número ganador oficial: #${String(r.winner_number).padStart(2, '0')}`;
      pubWinnerBanner.classList.remove('hidden');
    } else {
      pubWinnerBanner.classList.add('hidden');
    }
  }
}

function renderBoard() {
  if (!pubGrid) return;
  pubGrid.innerHTML = '';
  const emoji = String(publicRaffle?.cover_emoji || '🎟️');

  for (let i = 0; i < TOTAL_TICKETS; i++) {
    const numStr = String(i).padStart(2, '0');
    const isOccupied = occupiedSet.has(i);
    const isSelected = !isOccupied && selectedSet.has(i);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.num = String(i);
    btn.className = `ticket-cell public-cell${isOccupied ? ' occupied' : ''}${isSelected ? ' selected' : ''}`;
    btn.disabled = isOccupied;

    if (isOccupied) {
      const numSpan = document.createElement('span');
      numSpan.className = 't-num';
      numSpan.textContent = numStr;

      const buyerSpan = document.createElement('span');
      buyerSpan.className = 't-buyer';
      buyerSpan.textContent = `${emoji} Ocupado`;

      btn.append(numSpan, buyerSpan);
      btn.setAttribute('aria-label', `Número ${numStr} ocupado`);
    } else {
      if (isSelected) {
        const checkSpan = document.createElement('span');
        checkSpan.className = 't-check';
        checkSpan.setAttribute('aria-hidden', 'true');
        checkSpan.textContent = '✓';
        btn.appendChild(checkSpan);
      }

      const numSpan = document.createElement('span');
      numSpan.className = 't-num';
      numSpan.textContent = numStr;

      const buyerSpan = document.createElement('span');
      buyerSpan.className = 't-buyer';
      buyerSpan.textContent = isSelected ? 'Elegido' : 'Libre';

      btn.append(numSpan, buyerSpan);
      btn.setAttribute('aria-pressed', String(isSelected));
      btn.addEventListener('click', () => {
        const wasSelected = selectedSet.has(i);
        if (wasSelected) selectedSet.delete(i);
        else selectedSet.add(i);

        renderBoard();
        updateReserveBar();

        if (!wasSelected) {
          ensureCellVisibleAboveBar(i);
        }
      });
    }

    pubGrid.appendChild(btn);
  }
}

function ensureCellVisibleAboveBar(num) {
  requestAnimationFrame(() => {
    const cell = pubGrid?.querySelector(`[data-num="${num}"]`);
    if (!cell) return;
    const rect = cell.getBoundingClientRect();
    const barHeight =
      reserveBar && !reserveBar.classList.contains('hidden')
        ? reserveBar.offsetHeight + 24
        : 110;

    if (rect.bottom > window.innerHeight - barHeight) {
      window.scrollBy({
        top: rect.bottom - (window.innerHeight - barHeight),
        behavior: 'smooth'
      });
    }
  });
}

function updateReserveBar() {
  const count = selectedSet.size;
  reserveBar?.classList.toggle('hidden', count === 0);
  document.body.classList.toggle('has-sticky-bar', count > 0);

  if (count === 0 || !publicRaffle) return;

  const sorted = Array.from(selectedSet).sort((a, b) => a - b);
  const formattedNums = sorted.map((n) => `#${String(n).padStart(2, '0')}`);
  const price = Number(publicRaffle.ticket_price || 0);
  const total = count * price;

  if (pubSelectedList) {
    pubSelectedList.textContent = formattedNums.length <= 6
      ? formattedNums.join(', ')
      : `${formattedNums.slice(0, 6).join(', ')} (+${formattedNums.length - 6} más)`;
  }

  if (pubSelectedTotal) {
    pubSelectedTotal.textContent = `${count} × ${formatCurrency(price)} = ${formatCurrency(total)}`;
  }

  const countryDigits = String(publicRaffle.palette?.phone_country || '+57').replace(/\D/g, '') || '57';
  const phoneDigits = String(publicRaffle.payment_info || '').replace(/\D/g, '').slice(0, 10);
  const msg = `¡Hola! Quiero apartar ${count === 1 ? 'este número' : 'estos números'} de la rifa "${publicRaffle.title}": ${formattedNums.join(', ')} (Total: ${formatCurrency(total)}). ¿Me confirmas disponibilidad y datos de pago?`;

  if (btnPubWhatsapp) {
    if (phoneDigits.length === 10) {
      btnPubWhatsapp.href = `https://wa.me/${countryDigits}${phoneDigits}?text=${encodeURIComponent(msg)}`;
      btnPubWhatsapp.classList.remove('disabled');
    } else {
      btnPubWhatsapp.href = '#';
      btnPubWhatsapp.classList.add('disabled');
    }
  }
}

function pickRandomNumbers(quantity) {
  const freeNumbers = [];
  for (let i = 0; i < TOTAL_TICKETS; i++) {
    if (!occupiedSet.has(i)) freeNumbers.push(i);
  }

  if (freeNumbers.length === 0) {
    showToast('Ya no quedan números libres en esta rifa.', 'warn');
    return;
  }

  for (let i = freeNumbers.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [freeNumbers[i], freeNumbers[j]] = [freeNumbers[j], freeNumbers[i]];
  }

  selectedSet.clear();
  const chosen = freeNumbers.slice(0, Math.min(quantity, freeNumbers.length));
  chosen.forEach((n) => selectedSet.add(n));

  renderBoard();
  updateReserveBar();
  const labels = chosen.sort((a, b) => a - b).map((n) => `#${String(n).padStart(2, '0')}`).join(', ');
  showToast(`🎲 Elegimos al azar para ti: ${labels}`);
}
