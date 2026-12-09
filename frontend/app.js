// Front minimal en JavaScript natif : tous les appels passent par la gateway (/api/...)
const state = { token: localStorage.getItem('token'), user: JSON.parse(localStorage.getItem('user') || 'null'), products: [] };

const $ = (sel) => document.querySelector(sel);
const euro = (n) => Number(n).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const date = (d) => (d ? new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '–');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(message, isError = false) {
  const el = $('#toast');
  el.textContent = message;
  el.className = isError ? 'error' : '';
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 3500);
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 401 && state.token) logout();
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
  return data;
}

// ---------- Session ----------
function setSession(token, user) {
  state.token = token;
  state.user = user;
  if (token) {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(user));
  } else {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
  }
  render();
}

function logout() {
  setSession(null, null);
  showView('shop');
}

function render() {
  const logged = Boolean(state.token);
  const admin = logged && state.user.role === 'admin';
  document.querySelectorAll('.guest-only').forEach((e) => { e.hidden = logged; });
  document.querySelectorAll('.auth-only').forEach((e) => { e.hidden = !logged; });
  document.querySelectorAll('.admin-only').forEach((e) => { e.hidden = !admin; });
  $('#session').innerHTML = logged
    ? `${esc(state.user.name)} <span class="badge">${esc(state.user.role)}</span> <button id="logout" class="secondary">Déconnexion</button>`
    : '';
  if (logged) $('#logout').onclick = logout;
  loadProducts();
  if (logged) loadCart();
}

function showView(name) {
  document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== `view-${name}`; });
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  if (name === 'orders') loadOrders();
  if (name === 'crm') loadCrm();
}

// ---------- Boutique ----------
async function loadProducts() {
  try {
    state.products = await api('/api/catalog/products');
  } catch (e) {
    return toast(`Catalogue indisponible : ${e.message}`, true);
  }
  $('#products').innerHTML = state.products.map((p) => `
    <div class="card product">
      <span class="category">${esc(p.category)}</span>
      <h3>${esc(p.name)}</h3>
      <p>${esc(p.description)}</p>
      <p class="price">${euro(p.price)}</p>
      <p class="stock ${p.stock < 5 ? 'low' : ''}">${p.stock > 0 ? `${p.stock} en stock` : 'Rupture'}</p>
      ${state.token ? `<button data-add="${p.id}" ${p.stock === 0 ? 'disabled' : ''}>Ajouter au panier</button>` : ''}
    </div>`).join('');
}

async function loadCart() {
  const { items } = await api('/api/orders/cart');
  let total = 0;
  $('#cart').innerHTML = items.length ? items.map((i) => {
    const p = state.products.find((x) => x.id === i.productId) || { name: `Produit #${i.productId}`, price: 0 };
    total += p.price * i.quantity;
    return `<li>${i.quantity} × ${esc(p.name)} <span>${euro(p.price * i.quantity)}</span> <button class="link" data-remove="${i.productId}">✕</button></li>`;
  }).join('') : '<li class="hint">Panier vide</li>';
  $('#cart-total').textContent = euro(total);
  // Recommandation du CRM : réduction de fidélité appliquée automatiquement à la commande
  try {
    const reco = await api('/api/crm/me/recommendation');
    const box = $('#loyalty');
    box.classList.remove('hidden');
    box.classList.toggle('active', reco.discountPercent > 0);
    box.innerHTML = `<span class="badge seg-${esc(reco.segment)}">${esc(reco.segment)}</span> ${esc(reco.message)}`
      + (reco.discountPercent > 0 && total > 0 ? `<br>Total après réduction : <strong>${euro(total * (1 - reco.discountPercent / 100))}</strong>` : '');
  } catch { $('#loyalty').classList.add('hidden'); }
}

$('#products').addEventListener('click', async (e) => {
  const id = e.target.dataset.add;
  if (!id) return;
  try {
    await api('/api/orders/cart/items', { method: 'POST', body: { productId: Number(id), quantity: 1 } });
    loadCart();
  } catch (err) { toast(err.message, true); }
});

$('#cart').addEventListener('click', async (e) => {
  const id = e.target.dataset.remove;
  if (!id) return;
  await api(`/api/orders/cart/items/${id}`, { method: 'DELETE' });
  loadCart();
});

$('#checkout').onclick = async () => {
  try {
    const order = await api('/api/orders', { method: 'POST' });
    const promo = order.discountPercent ? ` avec -${order.discountPercent} % (${order.discountCode})` : '';
    toast(`Commande #${order.id} créée${promo} : ${euro(order.total)}. Il reste à la payer.`);
    loadProducts();
    loadCart();
    showView('orders');
  } catch (err) { toast(err.message, true); }
};

$('#product-form').onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    await api('/api/catalog/products', {
      method: 'POST',
      body: { name: f.get('name'), category: f.get('category') || undefined, price: Number(f.get('price')), stock: Number(f.get('stock')) },
    });
    e.target.reset();
    toast('Produit ajouté');
    loadProducts();
  } catch (err) { toast(err.message, true); }
};

// ---------- Commandes & tickets ----------
async function loadOrders() {
  const [orders, tickets] = await Promise.all([api('/api/orders'), api('/api/crm/tickets')]);
  $('#orders').innerHTML = orders.map((o) => `
    <tr>
      <td>${o.id}</td><td>${date(o.createdAt)}</td>
      <td>${o.items.map((i) => `${i.quantity} × ${esc(i.name)}`).join('<br>')}</td>
      <td>${o.discountPercent ? `<s>${euro(o.subtotal)}</s> ${euro(o.total)}<br><small class="promo">-${o.discountPercent} % ${esc(o.discountCode || '')}</small>` : euro(o.total)}</td>
      <td><span class="status ${o.status}">${o.status}</span></td>
      <td>
        ${o.status !== 'PAID' ? `<button data-pay="${o.id}">Payer</button>` : ''}
        <button class="secondary" data-ticket="${o.id}">Ticket SAV</button>
      </td>
    </tr>`).join('') || '<tr><td colspan="6" class="hint">Aucune commande</td></tr>';
  $('#my-tickets').innerHTML = tickets.map((t) => `
    <tr><td>${t.id}</td><td>#${t.orderId}</td><td>${esc(t.subject)}</td><td><span class="status ${t.status}">${t.status}</span></td><td>${date(t.createdAt)}</td></tr>`).join('')
    || '<tr><td colspan="5" class="hint">Aucun ticket</td></tr>';
}

$('#orders').addEventListener('click', async (e) => {
  const { pay, ticket } = e.target.dataset;
  try {
    if (pay) {
      const cardNumber = prompt('Numéro de carte (simulation)', '4242 4242 4242 4242');
      if (!cardNumber) return;
      const order = await api(`/api/orders/${pay}/pay`, { method: 'POST', body: { cardNumber } });
      toast(`Paiement accepté (${order.paymentRef})`);
    }
    if (ticket) {
      const subject = prompt(`Sujet du ticket pour la commande #${ticket}`, 'Colis abîmé');
      if (!subject) return;
      const description = prompt('Description (facultatif)', '') || '';
      await api('/api/crm/tickets', { method: 'POST', body: { orderId: Number(ticket), subject, description } });
      toast('Ticket SAV créé');
    }
  } catch (err) { toast(err.message, true); }
  loadOrders();
});

// ---------- CRM ----------
async function loadCrm() {
  try {
    const [customers, tickets] = await Promise.all([api('/api/crm/customers'), api('/api/crm/tickets')]);
    $('#customers').innerHTML = customers.map((c) => `
      <tr>
        <td>${esc(c.name)}</td><td>${esc(c.email)}</td><td>${c.ordersCount}</td><td>${euro(c.totalSpent)}</td>
        <td><span class="badge seg-${esc(c.segment)}">${esc(c.segment)}</span></td>
        <td>${c.recommendation && c.recommendation.discountPercent ? `-${c.recommendation.discountPercent} % (${esc(c.recommendation.discountCode)})` : '—'}</td>
        <td>${c.openTickets}</td><td>${date(c.lastOrderAt)}</td>
      </tr>`).join('') || '<tr><td colspan="8" class="hint">Aucun client : passez une commande pour alimenter le CRM</td></tr>';
    const statuses = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];
    $('#tickets').innerHTML = tickets.map((t) => `
      <tr>
        <td>${t.id}</td><td>${esc(t.customerEmail)}</td><td>#${t.orderId}</td><td>${esc(t.subject)}</td><td>${esc(t.description)}</td>
        <td><select data-ticket-id="${t.id}">${statuses.map((s) => `<option ${s === t.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
      </tr>`).join('') || '<tr><td colspan="6" class="hint">Aucun ticket</td></tr>';
  } catch (err) { toast(err.message, true); }
}

$('#tickets').addEventListener('change', async (e) => {
  const id = e.target.dataset.ticketId;
  if (!id) return;
  try {
    await api(`/api/crm/tickets/${id}`, { method: 'PATCH', body: { status: e.target.value } });
    toast(`Ticket #${id} → ${e.target.value}`);
    loadCrm();
  } catch (err) { toast(err.message, true); }
});
$('#crm-refresh').onclick = loadCrm;

// ---------- Formulaires d'authentification ----------
$('#login-form').onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    const { token, user } = await api('/api/users/login', { method: 'POST', body: { email: f.get('email'), password: f.get('password') } });
    setSession(token, user);
    toast(`Bienvenue ${user.name}`);
  } catch (err) { toast(err.message, true); }
};

$('#register-form').onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    const { token, user } = await api('/api/users/register', {
      method: 'POST', body: { name: f.get('name'), email: f.get('email'), password: f.get('password') },
    });
    setSession(token, user);
    toast('Compte créé');
  } catch (err) { toast(err.message, true); }
};

document.querySelectorAll('nav button').forEach((b) => { b.onclick = () => showView(b.dataset.view); });
render();
