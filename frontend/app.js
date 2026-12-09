// Front en JavaScript natif : tous les appels passent par la gateway / l'Ingress (/api/...)
const state = {
  token: localStorage.getItem('token'),
  user: JSON.parse(localStorage.getItem('user') || 'null'),
  products: [],
  reco: null, // recommandation de fidélité du client connecté (service CRM)
  filter: 'Tous',
  segmentFilter: 'Tous',
  customers: [],
};

const $ = (sel) => document.querySelector(sel);
const euro = (n) => Number(n).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const date = (d) => (d ? new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '–');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isAdmin = () => Boolean(state.token && state.user && state.user.role === 'admin');

// Paliers du programme fidélité (mêmes règles que le service CRM, ici pour l'affichage)
const TIERS = [
  { segment: 'Nouveau', icon: 'sparkles', percent: 0, rule: 'Dès la 1re commande', perk: 'Bienvenue !' },
  { segment: 'Fidèle', icon: 'star', percent: 10, code: 'FIDELE10', rule: '3 commandes ou plus', perk: '-10 % sur chaque commande' },
  { segment: 'VIP', icon: 'crown', percent: 15, code: 'VIP15', rule: '500 € d\'achats ou plus', perk: '-15 % sur chaque commande' },
];
const SEGMENT_ICON = { Nouveau: 'sparkles', 'Fidèle': 'star', VIP: 'crown' };
const segBadge = (seg) => `<span class="badge seg seg-${esc(seg)}">${icon(SEGMENT_ICON[seg] || 'user')}${esc(seg)}</span>`;
const statusLabel = { PENDING: 'En attente', PAID: 'Payée', PAYMENT_FAILED: 'Paiement refusé', OPEN: 'Ouvert', IN_PROGRESS: 'En cours', RESOLVED: 'Résolu', CLOSED: 'Fermé' };
const statusIcon = { PENDING: 'clock', PAID: 'check', PAYMENT_FAILED: 'alert', OPEN: 'alert', IN_PROGRESS: 'clock', RESOLVED: 'check', CLOSED: 'check' };
const statusBadge = (s) => `<span class="status ${s}">${icon(statusIcon[s] || 'clock')}${statusLabel[s] || s}</span>`;

// Progression vers le palier suivant : { pct, text }
function nextTier(ordersCount, totalSpent, segment) {
  if (segment === 'VIP') return { pct: 100, text: 'Palier maximum atteint' };
  if (segment === 'Fidèle') {
    return { pct: Math.min(100, (totalSpent / 500) * 100), text: `${euro(Math.max(0, 500 - totalSpent))} avant VIP (-15 %)` };
  }
  const missing = Math.max(0, 3 - ordersCount);
  return { pct: Math.min(100, (ordersCount / 3) * 100), text: `${missing} commande${missing > 1 ? 's' : ''} avant Fidèle (-10 %)` };
}
const progressBar = (pct, cls = '') => `<div class="progress ${cls}"><span style="width:${pct.toFixed(0)}%"></span></div>`;

// Remplace les <span data-icon="..."> statiques du HTML par les SVG
function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => { el.outerHTML = icon(el.dataset.icon); });
}

function toast(message, type = 'ok') {
  const el = $('#toast');
  const isError = type === true || type === 'error';
  el.innerHTML = `${icon(isError ? 'alert' : type === 'promo' ? 'gift' : 'check')}<span>${esc(message)}</span>`;
  el.className = isError ? 'error' : type === 'promo' ? 'promo' : '';
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 4500);
}

// Petite boîte de dialogue : renvoie les champs du formulaire, ou null si annulé
function modal(title, bodyHtml, okLabel = 'Valider') {
  const dlg = $('#modal');
  $('#modal-title').innerHTML = title;
  $('#modal-body').innerHTML = bodyHtml;
  $('#modal-ok').textContent = okLabel;
  dlg.returnValue = '';
  dlg.showModal();
  const first = dlg.querySelector('input, textarea');
  if (first) first.focus();
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => {
      resolve(dlg.returnValue === 'ok' ? Object.fromEntries(new FormData($('#modal-form'))) : null);
    }, { once: true });
  });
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
  state.reco = null;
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

async function render() {
  const logged = Boolean(state.token);
  const admin = isAdmin();
  document.querySelectorAll('.guest-only').forEach((e) => { e.hidden = logged; });
  document.querySelectorAll('.auth-only').forEach((e) => { e.hidden = !logged; });
  document.querySelectorAll('.admin-only').forEach((e) => { e.hidden = !admin; });
  $('#session').innerHTML = logged
    ? `<span class="avatar">${esc((state.user.name || '?').slice(0, 1).toUpperCase())}</span>
       <span class="who"><strong>${esc(state.user.name)}</strong><span class="badge ${admin ? 'admin' : ''}">${admin ? 'admin' : 'client'}</span></span>
       <button id="logout" class="ghost" title="Déconnexion">${icon('logout')}</button>`
    : '';
  if (logged) $('#logout').onclick = logout;
  if (logged && !admin) await loadReco();
  renderHero();
  await loadProducts();
  if (logged) loadCart();
}

const VIEWS = ['shop', 'orders', 'crm'];
function showView(name) {
  if (!VIEWS.includes(name) || (name !== 'shop' && !state.token) || (name === 'crm' && !isAdmin())) name = 'shop';
  if (location.hash !== `#${name}`) history.replaceState(null, '', `#${name}`);
  document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== `view-${name}`; });
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  $('#hero').hidden = name !== 'shop';
  if (name === 'orders') loadOrders();
  if (name === 'crm') loadCrm();
  if (name === 'shop') refreshShop();
}

// Au retour sur la boutique : la fidélité a pu changer (nouvelle commande traitée par le CRM)
async function refreshShop() {
  if (state.token && !isAdmin()) await loadReco();
  renderHero();
  renderProducts();
  if (state.token) loadCart();
}

// ---------- Programme fidélité ----------
async function loadReco() {
  try { state.reco = await api('/api/crm/me/recommendation'); } catch { state.reco = null; }
}

function tierCards(current) {
  return `<div class="tiers">${TIERS.map((t) => `
    <div class="tier tier-${t.segment} ${t.segment === current ? 'current' : ''}">
      ${t.segment === current ? '<span class="you">Vous êtes ici</span>' : ''}
      <div class="tier-icon">${icon(t.icon)}</div>
      <strong>${t.segment}</strong>
      <span class="tier-perk">${t.percent ? `-${t.percent} %` : 'Bienvenue'}</span>
      <small>${t.rule}</small>
    </div>`).join('')}</div>`;
}

function renderHero() {
  const hero = $('#hero');
  if (isAdmin()) {
    hero.className = 'hero hero-admin';
    hero.innerHTML = `
      <div class="hero-text">
        <span class="eyebrow">${icon('shield')} Espace administrateur</span>
        <h2>Programme fidélité automatisé</h2>
        <p>Le <strong>CRM</strong> calcule le segment de chaque client à partir des événements <code>order.created</code> (RabbitMQ).
        Le service <strong>commandes</strong> lui demande la réduction à appliquer à chaque achat.</p>
        <button class="light" id="hero-crm">${icon('chart')} Ouvrir le tableau de bord CRM</button>
      </div>
      ${tierCards(null)}`;
    $('#hero-crm').onclick = () => showView('crm');
    return;
  }
  if (state.token && state.reco) {
    const r = state.reco;
    const nt = nextTier(r.ordersCount, r.totalSpent, r.segment);
    hero.className = `hero hero-${r.segment}`;
    hero.innerHTML = `
      <div class="hero-text">
        <span class="eyebrow">${icon('gift')} Votre programme fidélité</span>
        <h2>Bonjour ${esc(state.user.name)}, vous êtes ${segBadge(r.segment)}</h2>
        <p class="hero-msg">${esc(r.message)}</p>
        ${r.discountPercent ? `<div class="coupon">${icon('tag')}<span>Code <strong>${esc(r.discountCode)}</strong> appliqué automatiquement</span><b>-${r.discountPercent} %</b></div>` : ''}
        <div class="hero-progress">${progressBar(nt.pct, 'light')}<small>${r.ordersCount} commande(s) · ${euro(r.totalSpent)} d'achats · ${nt.text}</small></div>
      </div>
      ${tierCards(r.segment)}`;
    return;
  }
  hero.className = 'hero';
  hero.innerHTML = `
    <div class="hero-text">
      <span class="eyebrow">${icon('bolt')} Nouveau : programme fidélité</span>
      <h2>Plus vous commandez, moins vous payez</h2>
      <p>Jusqu'à <strong>-15 %</strong> sur toutes vos commandes, appliqués automatiquement. Créez un compte pour commencer.</p>
    </div>
    ${tierCards(null)}`;
}

// ---------- Boutique ----------
async function loadProducts() {
  try {
    state.products = await api('/api/catalog/products');
  } catch (e) {
    return toast(`Catalogue indisponible : ${e.message}`, 'error');
  }
  renderFilters();
  renderProducts();
}

function renderFilters() {
  const cats = ['Tous', ...new Set(state.products.map((p) => p.category))];
  $('#filters').innerHTML = cats.map((c) => `<button class="chip ${c === state.filter ? 'active' : ''}" data-filter="${esc(c)}">${esc(c)}</button>`).join('');
}

function renderProducts() {
  const pct = (state.reco && state.reco.discountPercent) || 0;
  const list = state.products.filter((p) => state.filter === 'Tous' || p.category === state.filter);
  $('#products').innerHTML = list.map((p) => {
    const low = p.stock > 0 && p.stock < 5;
    const priceHtml = pct
      ? `<div class="price-line"><span class="old">${euro(p.price)}</span><span class="price promo-price">${euro(p.price * (1 - pct / 100))}</span></div>`
      : `<div class="price-line"><span class="price">${euro(p.price)}</span></div>`;
    return `
    <article class="product card">
      <div class="thumb">
        ${productArt(p)}
        ${pct ? `<span class="ribbon">${icon('tag')}-${pct} % ${esc(state.reco.segment)}</span>` : ''}
        ${p.stock === 0 ? '<span class="sold-out">Rupture</span>' : ''}
      </div>
      <div class="product-body">
        <span class="category">${esc(p.category)}</span>
        <h3>${esc(p.name)}</h3>
        <p class="desc">${esc(p.description)}</p>
        ${priceHtml}
        <div class="product-foot">
          <span class="stock ${low ? 'low' : ''} ${p.stock === 0 ? 'out' : ''}">${icon(low || p.stock === 0 ? 'alert' : 'check')}${p.stock > 0 ? `${p.stock} en stock` : 'Indisponible'}</span>
          ${state.token ? `<button class="add" data-add="${p.id}" ${p.stock === 0 ? 'disabled' : ''} title="Ajouter au panier">${icon('plus')}Ajouter</button>` : ''}
        </div>
        ${isAdmin() ? `<div class="admin-stock">${progressBar(Math.min(100, (p.stock / 50) * 100), p.stock < 5 ? 'danger' : '')}<small>Stock : ${p.stock} unité(s)</small></div>` : ''}
      </div>
    </article>`;
  }).join('');
}

async function loadCart() {
  const { items } = await api('/api/orders/cart');
  const pct = (state.reco && state.reco.discountPercent) || 0;
  let subtotal = 0;
  let count = 0;
  $('#cart').innerHTML = items.length ? items.map((i) => {
    const p = state.products.find((x) => x.id === i.productId) || { id: i.productId, name: `Produit #${i.productId}`, category: '', price: 0 };
    subtotal += p.price * i.quantity;
    count += i.quantity;
    return `<li>
      <div class="mini">${productArt(p, 'mini')}</div>
      <div class="cart-info"><strong>${esc(p.name)}</strong><small>${i.quantity} × ${euro(p.price)}</small></div>
      <span class="cart-price">${euro(p.price * i.quantity)}</span>
      <button class="icon-btn" data-remove="${i.productId}" title="Retirer">${icon('x')}</button>
    </li>`;
  }).join('') : `<li class="empty">${icon('cart')}<span>Votre panier est vide</span></li>`;
  $('#cart-count').textContent = count;

  const discount = Math.round(subtotal * pct) / 100;
  $('#cart-summary').innerHTML = `
    <div class="sum-line"><span>Sous-total</span><span>${euro(subtotal)}</span></div>
    ${pct && subtotal > 0 ? `<div class="sum-line discount"><span>${icon('tag')}Réduction ${esc(state.reco.segment)} (-${pct} %)</span><span>-${euro(discount)}</span></div>` : ''}
    <div class="sum-line total"><span>Total</span><span>${euro(subtotal - discount)}</span></div>`;
  $('#checkout').disabled = !items.length;

  const box = $('#loyalty');
  if (!state.reco || isAdmin()) { box.innerHTML = ''; return; }
  const r = state.reco;
  const nt = nextTier(r.ordersCount, r.totalSpent, r.segment);
  box.innerHTML = `<div class="loyalty ${r.discountPercent ? 'active' : ''}">
    <div class="loyalty-head">${segBadge(r.segment)}<span>${r.discountPercent ? `Vous économisez <strong>${euro(discount)}</strong>` : 'Programme fidélité'}</span></div>
    ${progressBar(nt.pct)}<small>${nt.text}</small></div>`;
}

$('#filters').addEventListener('click', (e) => {
  const b = e.target.closest('[data-filter]');
  if (!b) return;
  state.filter = b.dataset.filter;
  renderFilters();
  renderProducts();
});

$('#products').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-add]');
  if (!b) return;
  try {
    await api('/api/orders/cart/items', { method: 'POST', body: { productId: Number(b.dataset.add), quantity: 1 } });
    b.classList.add('added');
    setTimeout(() => b.classList.remove('added'), 600);
    loadCart();
  } catch (err) { toast(err.message, 'error'); }
});

$('#cart').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-remove]');
  if (!b) return;
  await api(`/api/orders/cart/items/${b.dataset.remove}`, { method: 'DELETE' });
  loadCart();
});

$('#checkout').onclick = async () => {
  try {
    const order = await api('/api/orders', { method: 'POST' });
    if (order.discountPercent) {
      toast(`Commande #${order.id} créée : -${order.discountPercent} % (${order.discountCode}), vous économisez ${euro(order.subtotal - order.total)} !`, 'promo');
    } else {
      toast(`Commande #${order.id} créée (${euro(order.total)}). Il reste à la payer.`);
    }
    await loadProducts();
    loadCart();
    showView('orders');
  } catch (err) { toast(err.message, 'error'); }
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
  } catch (err) { toast(err.message, 'error'); }
};

// ---------- Commandes & tickets ----------
function amountCell(o) {
  if (!o.discountPercent) return `<strong>${euro(o.total)}</strong>`;
  return `<div class="amount"><span class="old">${euro(o.subtotal)}</span><strong>${euro(o.total)}</strong></div>
    <span class="promo-pill">${icon('tag')}-${o.discountPercent} % ${esc(o.discountCode || '')}</span>`;
}

async function loadOrders() {
  const [orders, tickets] = await Promise.all([api('/api/orders'), api('/api/crm/tickets')]);
  const saved = orders.reduce((s, o) => s + (o.discountPercent ? o.subtotal - o.total : 0), 0);
  const discounted = orders.filter((o) => o.discountPercent).length;
  $('#savings').innerHTML = saved > 0
    ? `<div class="savings-banner">${icon('gift')}<div><strong>Vous avez économisé ${euro(saved)}</strong> grâce au programme fidélité
       <small>${discounted} commande(s) avec réduction</small></div></div>`
    : '';
  $('#orders').innerHTML = orders.map((o) => `
    <tr class="${o.discountPercent ? 'row-promo' : ''}">
      <td class="num">#${o.id}</td><td>${date(o.createdAt)}</td>
      <td><div class="items">${o.items.map((i) => {
        const p = state.products.find((x) => x.id === i.productId) || { id: i.productId, name: i.name, category: '' };
        return `<span class="item">${productArt(p, 'tiny')}${i.quantity} × ${esc(i.name)}</span>`;
      }).join('')}</div></td>
      <td>${amountCell(o)}</td>
      <td>${statusBadge(o.status)}</td>
      <td class="actions">
        ${o.status !== 'PAID' ? `<button data-pay="${o.id}" data-amount="${o.total}">${icon('card')}Payer</button>` : ''}
        <button class="secondary" data-ticket="${o.id}">${icon('help')}SAV</button>
      </td>
    </tr>`).join('') || '<tr><td colspan="6" class="hint">Aucune commande</td></tr>';
  $('#my-tickets').innerHTML = tickets.map((t) => `
    <tr><td class="num">#${t.id}</td><td>#${t.orderId}</td><td>${esc(t.subject)}</td><td>${statusBadge(t.status)}</td><td>${date(t.createdAt)}</td></tr>`).join('')
    || '<tr><td colspan="5" class="hint">Aucun ticket</td></tr>';
}

$('#orders').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const { pay, ticket, amount } = b.dataset;
  try {
    if (pay) {
      const f = await modal(`${icon('card')} Paiement de la commande #${pay}`, `
        <div class="credit-card"><span>ShopCRM Pay</span><b>${euro(amount)}</b><small>Simulation : aucune vraie transaction</small></div>
        <label>Numéro de carte<input name="cardNumber" value="4242 4242 4242 4242" required></label>
        <p class="hint">4242 4242 4242 4242 : acceptée · 4111 1111 1111 0000 : refusée</p>`, `Payer ${euro(amount)}`);
      if (!f) return;
      const order = await api(`/api/orders/${pay}/pay`, { method: 'POST', body: { cardNumber: f.cardNumber } });
      toast(`Paiement accepté (${order.paymentRef})`);
    }
    if (ticket) {
      const f = await modal(`${icon('help')} Ticket SAV, commande #${ticket}`, `
        <label>Sujet<input name="subject" value="Colis abîmé" required></label>
        <label>Description<textarea name="description" rows="3" placeholder="Décrivez le problème (facultatif)"></textarea></label>`, 'Envoyer');
      if (!f) return;
      await api('/api/crm/tickets', { method: 'POST', body: { orderId: Number(ticket), subject: f.subject, description: f.description || '' } });
      toast('Ticket SAV créé');
    }
  } catch (err) { toast(err.message, 'error'); }
  loadOrders();
});

// ---------- CRM (admin) ----------
const kpi = (ic, label, value, sub = '', cls = '') =>
  `<div class="kpi ${cls}"><div class="kpi-icon">${icon(ic)}</div><div><span>${label}</span><strong>${value}</strong>${sub ? `<small>${sub}</small>` : ''}</div></div>`;

function renderCustomers() {
  const list = state.customers.filter((c) => state.segmentFilter === 'Tous' || c.segment === state.segmentFilter);
  const counts = state.customers.reduce((m, c) => ({ ...m, [c.segment]: (m[c.segment] || 0) + 1 }), {});
  $('#segment-filters').innerHTML = ['Tous', 'VIP', 'Fidèle', 'Nouveau'].map((s) =>
    `<button class="chip ${s === state.segmentFilter ? 'active' : ''}" data-seg="${s}">${s === 'Tous' ? '' : icon(SEGMENT_ICON[s])}${s} <b>${s === 'Tous' ? state.customers.length : counts[s] || 0}</b></button>`).join('');
  $('#customers').innerHTML = list.map((c) => {
    const nt = nextTier(c.ordersCount, c.totalSpent, c.segment);
    const r = c.recommendation || {};
    return `
      <tr>
        <td><div class="client"><span class="avatar seg-bg-${esc(c.segment)}">${esc((c.name || c.email || '?').slice(0, 1).toUpperCase())}</span>
          <div><strong>${esc(c.name || '—')}</strong><small>${esc(c.email)}</small></div></div></td>
        <td class="num">${c.ordersCount}</td><td><strong>${euro(c.totalSpent)}</strong></td>
        <td>${segBadge(c.segment)}</td>
        <td>${r.discountPercent ? `<span class="promo-pill big">${icon('tag')}-${r.discountPercent} % <small>${esc(r.discountCode)}</small></span>` : '<span class="muted">Aucune</span>'}</td>
        <td class="next">${progressBar(nt.pct)}<small>${nt.text}</small></td>
        <td>${c.openTickets ? `<span class="status OPEN">${icon('alert')}${c.openTickets}</span>` : '<span class="muted">0</span>'}</td>
        <td>${date(c.lastOrderAt)}</td>
      </tr>`;
  }).join('') || '<tr><td colspan="8" class="hint">Aucun client : passez une commande pour alimenter le CRM</td></tr>';
}

async function loadCrm() {
  try {
    const [customers, tickets, orders] = await Promise.all([api('/api/crm/customers'), api('/api/crm/tickets'), api('/api/orders?all=true')]);
    state.customers = customers;
    const revenue = customers.reduce((s, c) => s + c.totalSpent, 0);
    const discounted = orders.filter((o) => o.discountPercent);
    const savedTotal = discounted.reduce((s, o) => s + (o.subtotal - o.total), 0);
    const counts = customers.reduce((m, c) => ({ ...m, [c.segment]: (m[c.segment] || 0) + 1 }), {});
    const openTickets = tickets.filter((t) => ['OPEN', 'IN_PROGRESS'].includes(t.status)).length;

    $('#kpis').innerHTML = [
      kpi('users', 'Clients', customers.length, `${counts.VIP || 0} VIP · ${counts['Fidèle'] || 0} fidèles`),
      kpi('euro', 'Chiffre d\'affaires', euro(revenue), `${orders.length} commandes`, 'kpi-blue'),
      kpi('percent', 'Réductions accordées', discounted.length, `${orders.length ? Math.round((discounted.length / orders.length) * 100) : 0} % des commandes`, 'kpi-green'),
      kpi('gift', 'Économies clients', euro(savedTotal), 'reversées via la fidélité', 'kpi-purple'),
      kpi('help', 'Tickets ouverts', openTickets, `${tickets.length} au total`, openTickets ? 'kpi-orange' : ''),
    ].join('');

    // Anneau de répartition par segment (conic-gradient)
    const total = customers.length || 1;
    const colors = { VIP: '#8b5cf6', 'Fidèle': '#3b82f6', Nouveau: '#cbd5e1' };
    let acc = 0;
    const stops = ['VIP', 'Fidèle', 'Nouveau'].map((s) => {
      const from = acc; acc += ((counts[s] || 0) / total) * 100;
      return `${colors[s]} ${from}% ${acc}%`;
    }).join(', ');
    $('#segments').innerHTML = `<div class="donut-wrap">
      <div class="donut" style="background: conic-gradient(${stops})"><div><strong>${customers.length}</strong><small>clients</small></div></div>
      <ul class="legend">${TIERS.slice().reverse().map((t) => `
        <li><span class="dot" style="background:${colors[t.segment]}"></span>${segBadge(t.segment)}
          <strong>${counts[t.segment] || 0}</strong><small>${t.percent ? `-${t.percent} % · ${t.rule}` : t.rule}</small></li>`).join('')}
      </ul></div>`;

    $('#recent-discounts').innerHTML = discounted.slice(0, 6).map((o) => `
      <div class="feed-item">${icon('tag')}<div><strong>${esc(o.userEmail)}</strong><small>Commande #${o.id} · ${date(o.createdAt)}</small></div>
        <span class="promo-pill">-${o.discountPercent} % ${esc(o.discountCode || '')}</span><b class="saved">-${euro(o.subtotal - o.total)}</b></div>`).join('')
      || '<p class="hint">Aucune réduction pour l\'instant : un client devient Fidèle à sa 3e commande.</p>';

    renderCustomers();

    $('#all-orders').innerHTML = orders.slice(0, 15).map((o) => `
      <tr class="${o.discountPercent ? 'row-promo' : ''}">
        <td class="num">#${o.id}</td><td>${esc(o.userEmail)}</td><td>${date(o.createdAt)}</td>
        <td>${o.discountPercent ? `<div class="amount"><span class="old">${euro(o.subtotal)}</span><strong>${euro(o.total)}</strong></div>` : `<strong>${euro(o.total)}</strong>`}</td>
        <td>${o.discountPercent ? `<span class="promo-pill">${icon('tag')}-${o.discountPercent} % ${esc(o.discountCode || '')}</span>` : '<span class="muted">—</span>'}</td>
        <td>${statusBadge(o.status)}</td>
      </tr>`).join('') || '<tr><td colspan="6" class="hint">Aucune commande</td></tr>';

    const statuses = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];
    $('#tickets').innerHTML = tickets.map((t) => `
      <tr>
        <td class="num">#${t.id}</td><td>${esc(t.customerEmail)}</td><td>#${t.orderId}</td><td><strong>${esc(t.subject)}</strong></td><td>${esc(t.description) || '<span class="muted">—</span>'}</td>
        <td><select class="status-select ${t.status}" data-ticket-id="${t.id}">${statuses.map((s) => `<option value="${s}" ${s === t.status ? 'selected' : ''}>${statusLabel[s]}</option>`).join('')}</select></td>
      </tr>`).join('') || '<tr><td colspan="6" class="hint">Aucun ticket</td></tr>';
  } catch (err) { toast(err.message, 'error'); }
}

$('#segment-filters').addEventListener('click', (e) => {
  const b = e.target.closest('[data-seg]');
  if (!b) return;
  state.segmentFilter = b.dataset.seg;
  renderCustomers();
});

$('#tickets').addEventListener('change', async (e) => {
  const id = e.target.dataset.ticketId;
  if (!id) return;
  try {
    await api(`/api/crm/tickets/${id}`, { method: 'PATCH', body: { status: e.target.value } });
    toast(`Ticket #${id} : ${statusLabel[e.target.value]}`);
    loadCrm();
  } catch (err) { toast(err.message, 'error'); }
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
  } catch (err) { toast(err.message, 'error'); }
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
  } catch (err) { toast(err.message, 'error'); }
};

// Crédits des photos (licences Creative Commons : attribution obligatoire)
$('#photo-credits').onclick = (e) => {
  e.preventDefault();
  modal(`${icon('sparkles')} Crédits photos`, `<ul class="credits">${Object.entries(PHOTO_CREDITS).map(([kind, c]) => `
    <li><img src="img/products/${kind}.jpg" alt=""><div><strong>${esc(c.title)}</strong>
      <small>${esc(c.author)} · ${esc(c.license)} · <a href="${esc(c.url)}" target="_blank" rel="noopener">source</a></small></div></li>`).join('')}</ul>
    <p class="hint">Photos sous licence libre, redimensionnées sans recadrage.</p>`, 'Fermer');
};

document.querySelectorAll('nav button').forEach((b) => { b.onclick = () => showView(b.dataset.view); });
hydrateIcons();
render().then(() => { const v = location.hash.slice(1); if (v && v !== 'shop') showView(v); });
