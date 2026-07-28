/* ---------------------------------------------------------
   The Ledger — frontend app logic.

   Security note: the access token is kept only in a JS variable
   (never localStorage/sessionStorage), so it disappears on reload
   and isn't readable by any script beyond this page's own runtime.
   Persistent login is handled by the httpOnly refresh cookie, which
   client-side JS can never read at all.
--------------------------------------------------------- */

const state = {
  accessToken: null,
  user: null,
  rooms: [],
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

// ---------- API helper ----------
async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.accessToken) headers.Authorization = `Bearer ${state.accessToken}`;

  let res = await fetch(`/api${path}`, { ...options, headers, credentials: 'include' });

  // Transparently retry once on 401 using the refresh cookie.
  if (res.status === 401 && state.accessToken && !options._retried) {
    const refreshed = await tryRefresh();
    if (refreshed) return api(path, { ...options, _retried: true });
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

async function tryRefresh() {
  try {
    const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' });
    if (!res.ok) return false;
    const data = await res.json();
    state.accessToken = data.accessToken;
    return true;
  } catch {
    return false;
  }
}

// ---------- Toast ----------
function toast(message, isError = false) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.toggle('error', isError);
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 3200);
}

// ---------- Session / nav ----------
function renderSession() {
  const area = $('#sessionArea');
  if (state.user) {
    area.innerHTML = `
      <span class="hint" style="color:var(--text-dim)">Signed in as <strong style="color:var(--parchment)">${escapeHtml(state.user.username)}</strong></span>
      <button class="btn ghost" id="logoutBtn">Log out</button>
    `;
    $('#logoutBtn').addEventListener('click', logout);
  } else {
    area.innerHTML = `
      <button class="btn ghost" id="loginBtn">Log in</button>
      <button class="btn solid" id="registerBtn">Register</button>
    `;
    $('#loginBtn').addEventListener('click', () => openAuthModal('login'));
    $('#registerBtn').addEventListener('click', () => openAuthModal('register'));
  }

  $$('.tab[data-auth-only]').forEach((t) => (t.style.display = state.user ? '' : 'none'));
  $$('.tab[data-role]').forEach((t) => {
    const roles = t.dataset.role.split(',');
    t.style.display = state.user && roles.includes(state.user.role) ? '' : 'none';
  });
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}

function switchView(view) {
  $$('.view').forEach((v) => v.classList.remove('active'));
  $$('.tab').forEach((t) => t.classList.remove('active'));
  $(`#view-${view}`).classList.add('active');
  document.querySelector(`.tab[data-view="${view}"]`).classList.add('active');

  if (view === 'rooms') loadRooms();
  if (view === 'reservations') loadMyReservations();
  if (view === 'admin') { loadAdminReservations(); loadAdminRooms(); }
}

$('#tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('.tab');
  if (btn) switchView(btn.dataset.view);
});

// ---------- Auth modal ----------
function openAuthModal(which) {
  $('#authModalBackdrop').classList.add('active');
  setAuthTab(which);
}
$('#closeAuthModal').addEventListener('click', () => $('#authModalBackdrop').classList.remove('active'));

function setAuthTab(which) {
  $$('.modal-tab').forEach((t) => t.classList.toggle('active', t.dataset.form === which));
  $$('.auth-form').forEach((f) => f.classList.remove('active'));
  $(`#${which}Form`).classList.add('active');
}
$$('.modal-tab').forEach((t) => t.addEventListener('click', () => setAuthTab(t.dataset.form)));

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  $('#loginError').textContent = '';
  try {
    const data = await api('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: form.get('email'), password: form.get('password') }),
    });
    state.accessToken = data.accessToken;
    state.user = data.user;
    $('#authModalBackdrop').classList.remove('active');
    e.target.reset();
    renderSession();
    toast(`Welcome back, ${data.user.username}.`);
    switchView('rooms');
  } catch (err) {
    $('#loginError').textContent = err.message;
  }
});

$('#registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  $('#registerError').textContent = '';
  try {
    await api('/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: form.get('username'),
        email: form.get('email'),
        password: form.get('password'),
      }),
    });
    toast('Account created. Please log in.');
    setAuthTab('login');
    e.target.reset();
  } catch (err) {
    $('#registerError').textContent = err.message;
  }
});

async function logout() {
  try {
    await api('/auth/logout', { method: 'POST' });
  } catch {}
  state.accessToken = null;
  state.user = null;
  renderSession();
  toast('Logged out.');
  switchView('rooms');
}

// ---------- Rooms ----------
async function loadRooms() {
  const grid = $('#roomsGrid');
  grid.innerHTML = '<p class="hint">Loading rooms…</p>';
  try {
    const data = await api('/rooms?status=available');
    state.rooms = data.rooms;
    grid.innerHTML = data.rooms.map(roomCardHtml).join('') || '<p class="empty-state">No rooms available right now.</p>';
    grid.querySelectorAll('[data-book]').forEach((btn) =>
      btn.addEventListener('click', () => openBookModal(btn.dataset.book))
    );
  } catch (err) {
    grid.innerHTML = `<p class="empty-state">${escapeHtml(err.message)}</p>`;
  }
}

function roomCardHtml(room) {
  return `
    <div class="room-card">
      <div class="card-top">
        <div class="room-number">${escapeHtml(room.room_number)}</div>
        <div class="room-type">${escapeHtml(room.room_type)}</div>
      </div>
      <div class="card-body">
        <p class="card-desc">${escapeHtml(room.description || 'No description provided.')}</p>
        <div class="card-meta">
          <span class="price">$${room.price_per_night.toFixed(2)} <span>/ night</span></span>
          <span class="status-pill status-${room.status}">${room.status}</span>
        </div>
        <div class="card-meta"><span class="hint">Sleeps ${room.capacity}</span></div>
        <div class="card-actions">
          <button class="btn solid" data-book="${room.id}" ${room.status !== 'available' ? 'disabled' : ''}>Book</button>
        </div>
      </div>
    </div>
  `;
}

// ---------- Booking modal ----------
function openBookModal(roomId) {
  if (!state.user) {
    toast('Please log in to book a room.', true);
    openAuthModal('login');
    return;
  }
  const room = state.rooms.find((r) => String(r.id) === String(roomId));
  $('#bookModalTitle').textContent = room ? `Book Room ${room.room_number}` : 'Book Room';
  $('#bookForm').room_id.value = roomId;
  $('#bookError').textContent = '';
  const today = new Date().toISOString().slice(0, 10);
  $('#bookForm').check_in.min = today;
  $('#bookForm').check_out.min = today;
  $('#bookModalBackdrop').classList.add('active');
}
$('#closeBookModal').addEventListener('click', () => $('#bookModalBackdrop').classList.remove('active'));

$('#bookForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  $('#bookError').textContent = '';
  try {
    await api('/reservations', {
      method: 'POST',
      body: JSON.stringify({
        room_id: Number(form.get('room_id')),
        check_in: form.get('check_in'),
        check_out: form.get('check_out'),
        guests: Number(form.get('guests')),
        notes: form.get('notes'),
      }),
    });
    $('#bookModalBackdrop').classList.remove('active');
    e.target.reset();
    toast('Reservation confirmed.');
    loadRooms();
  } catch (err) {
    $('#bookError').textContent = err.message;
  }
});

// ---------- My reservations ----------
async function loadMyReservations() {
  const list = $('#reservationsList');
  list.innerHTML = '<p class="hint">Loading…</p>';
  try {
    const data = await api('/reservations');
    list.innerHTML = renderLedger(data.reservations, true);
    bindCancelButtons(list);
  } catch (err) {
    list.innerHTML = `<p class="empty-state">${escapeHtml(err.message)}</p>`;
  }
}

function renderLedger(reservations, ownerView) {
  if (!reservations.length) return '<div class="empty-state">Nothing on the books yet.</div>';
  return reservations
    .map(
      (r) => `
    <div class="ledger-row">
      <div class="code">#${String(r.id).padStart(4, '0')}</div>
      <div class="details">
        Room <strong>${escapeHtml(r.room_number)}</strong> (${escapeHtml(r.room_type)})
        &middot; ${r.check_in} → ${r.check_out} &middot; ${r.guests} guest(s)
        ${!ownerView ? `<br/>Guest: <strong>${escapeHtml(r.username)}</strong> (${escapeHtml(r.email)})` : ''}
        <br/><span class="status-pill status-${r.status === 'confirmed' ? 'available' : r.status === 'cancelled' ? 'maintenance' : 'inactive'}">${r.status.replace('_', ' ')}</span>
      </div>
      <div class="amount">$${r.total_price.toFixed(2)}</div>
      <div>
        ${
          r.status === 'confirmed'
            ? `<button class="btn danger" data-cancel="${r.id}">Cancel</button>`
            : ''
        }
      </div>
    </div>
  `
    )
    .join('');
}

function bindCancelButtons(container) {
  container.querySelectorAll('[data-cancel]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      if (!confirm('Cancel this reservation?')) return;
      try {
        await api(`/reservations/${btn.dataset.cancel}`, { method: 'DELETE' });
        toast('Reservation cancelled.');
        loadMyReservations();
        if ($('#view-admin').classList.contains('active')) loadAdminReservations();
      } catch (err) {
        toast(err.message, true);
      }
    })
  );
}

// ---------- Admin ----------
async function loadAdminReservations() {
  const list = $('#allReservationsList');
  list.innerHTML = '<p class="hint">Loading…</p>';
  try {
    const data = await api('/reservations');
    list.innerHTML = renderLedger(data.reservations, false);
    bindCancelButtons(list);
  } catch (err) {
    list.innerHTML = `<p class="empty-state">${escapeHtml(err.message)}</p>`;
  }
}

async function loadAdminRooms() {
  const grid = $('#adminRoomsGrid');
  grid.innerHTML = '<p class="hint">Loading…</p>';
  try {
    const data = await api('/rooms');
    grid.innerHTML = data.rooms.map(adminRoomCardHtml).join('');
    grid.querySelectorAll('[data-delete-room]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this room? This cannot be undone.')) return;
        try {
          await api(`/rooms/${btn.dataset.deleteRoom}`, { method: 'DELETE' });
          toast('Room deleted.');
          loadAdminRooms();
        } catch (err) {
          toast(err.message, true);
        }
      })
    );
  } catch (err) {
    grid.innerHTML = `<p class="empty-state">${escapeHtml(err.message)}</p>`;
  }
}

function adminRoomCardHtml(room) {
  return `
    <div class="room-card">
      <div class="card-top">
        <div class="room-number">${escapeHtml(room.room_number)}</div>
        <div class="room-type">${escapeHtml(room.room_type)}</div>
      </div>
      <div class="card-body">
        <div class="card-meta">
          <span class="price">$${room.price_per_night.toFixed(2)}</span>
          <span class="status-pill status-${room.status}">${room.status}</span>
        </div>
        <div class="card-actions">
          <button class="btn danger" data-delete-room="${room.id}">Delete</button>
        </div>
      </div>
    </div>
  `;
}

$('#roomForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  try {
    await api('/rooms', {
      method: 'POST',
      body: JSON.stringify({
        room_number: form.get('room_number'),
        room_type: form.get('room_type'),
        price_per_night: Number(form.get('price_per_night')),
        capacity: Number(form.get('capacity')),
        description: form.get('description'),
      }),
    });
    toast('Room added.');
    e.target.reset();
    loadAdminRooms();
  } catch (err) {
    toast(err.message, true);
  }
});

// ---------- Init ----------
(async function init() {
  await tryRefresh();
  if (state.accessToken) {
    try {
      const data = await api('/auth/me');
      state.user = data.user;
    } catch {
      state.accessToken = null;
    }
  }
  renderSession();
  loadRooms();
})();
