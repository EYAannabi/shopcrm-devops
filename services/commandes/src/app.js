const express = require('express');
const crypto = require('crypto');
const db = require('./db');
const rabbit = require('./rabbit');
const { flushOutbox } = require('./outbox');
const { requireAuth } = require('./auth');
const { client, register } = require('./metrics');
const { createApp, finalize, HttpError, asyncHandler } = require('./common');
const openapi = require('./openapi');

const CATALOGUE_URL = process.env.CATALOGUE_URL || 'http://localhost:3002';

// --- Métriques métier (utilisées dans le dashboard Grafana) ---
const ordersCreated = new client.Counter({ name: 'shop_orders_created_total', help: 'Commandes créées', registers: [register] });
const revenue = new client.Counter({ name: 'shop_orders_amount_euros_total', help: 'Montant cumulé des commandes (EUR)', registers: [register] });
const payments = new client.Counter({ name: 'shop_payments_total', help: 'Paiements simulés', labelNames: ['result'], registers: [register] });
// Séries initialisées à 0 : sans cela, increase() dans Prometheus ignore le premier paiement de chaque résultat
['accepted', 'declined'].forEach((result) => payments.inc({ result }, 0));

const round2 = (n) => Math.round(n * 100) / 100;
const computeTotal = (items) => round2(items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0));

// Paiement simulé : carte de 12 à 19 chiffres ; une carte finissant par 0000 est refusée
function simulatePayment(cardNumber) {
  const digits = String(cardNumber || '').replace(/\s/g, '');
  if (!/^\d{12,19}$/.test(digits)) return { ok: false, status: 400, reason: 'Numéro de carte invalide' };
  if (digits.endsWith('0000')) return { ok: false, status: 402, reason: 'Paiement refusé par la banque (simulation)' };
  return { ok: true, reference: `PAY-${crypto.randomBytes(4).toString('hex').toUpperCase()}` };
}

const toOrder = (o, items = []) => ({
  id: o.id,
  userId: o.user_id,
  userEmail: o.user_email,
  total: Number(o.total),
  status: o.status,
  paymentRef: o.payment_ref,
  createdAt: o.created_at,
  paidAt: o.paid_at,
  items: items.map((i) => ({ productId: i.product_id, name: i.product_name, unitPrice: Number(i.unit_price), quantity: i.quantity })),
});

async function loadOrders(whereSql, params) {
  const { rows: orders } = await db.query(`SELECT * FROM orders ${whereSql} ORDER BY id DESC`, params);
  if (!orders.length) return [];
  const { rows: items } = await db.query('SELECT * FROM order_items WHERE order_id = ANY($1)', [orders.map((o) => o.id)]);
  return orders.map((o) => toOrder(o, items.filter((i) => i.order_id === o.id)));
}

const app = createApp({
  docsPath: '/api/orders/docs',
  openapi,
  extraHealth: () => ({ rabbitmq: rabbit.isConnected() ? 'up' : 'down' }),
});
const router = express.Router();
router.use(requireAuth);

// ----- Panier -----
router.get('/cart', asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT product_id, quantity FROM cart_items WHERE user_id = $1 ORDER BY added_at', [req.user.sub]);
  res.json({ items: rows.map((r) => ({ productId: r.product_id, quantity: r.quantity })) });
}));

router.post('/cart/items', asyncHandler(async (req, res) => {
  const { productId, quantity = 1 } = req.body || {};
  if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(quantity) || quantity <= 0) {
    throw new HttpError(400, 'productId et quantity doivent être des entiers positifs');
  }
  await db.query(
    `INSERT INTO cart_items (user_id, product_id, quantity) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, product_id) DO UPDATE SET quantity = cart_items.quantity + EXCLUDED.quantity`,
    [req.user.sub, productId, quantity],
  );
  res.status(201).json({ productId, quantity });
}));

router.delete('/cart/items/:productId', asyncHandler(async (req, res) => {
  await db.query('DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2', [req.user.sub, Number(req.params.productId) || 0]);
  res.status(204).end();
}));

// ----- Commandes -----
router.post('/', asyncHandler(async (req, res) => {
  const { rows: cart } = await db.query('SELECT product_id, quantity FROM cart_items WHERE user_id = $1', [req.user.sub]);
  if (!cart.length) throw new HttpError(400, 'Le panier est vide');

  // 1) Réservation du stock auprès du catalogue (appel synchrone, tout ou rien)
  let response;
  try {
    response = await fetch(`${CATALOGUE_URL}/api/catalog/reserve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: req.headers.authorization },
      body: JSON.stringify({ items: cart.map((c) => ({ productId: c.product_id, quantity: c.quantity })) }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new HttpError(503, 'Service catalogue indisponible');
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new HttpError(response.status === 409 ? 409 : 502, body.error || 'Réservation du stock impossible');
  const items = body.items;
  const total = computeTotal(items);

  // 2) Enregistrement de la commande + vidage du panier (transaction)
  const order = await db.withTransaction(async (c) => {
    const { rows } = await c.query(
      'INSERT INTO orders (user_id, user_email, user_name, total) VALUES ($1, $2, $3, $4) RETURNING *',
      [req.user.sub, req.user.email, req.user.name || null, total],
    );
    const { rows: saved } = await c.query(
      `INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity)
       SELECT $1::int, * FROM UNNEST($2::int[], $3::text[], $4::numeric[], $5::int[]) RETURNING *`,
      [rows[0].id, items.map((i) => i.productId), items.map((i) => i.name), items.map((i) => i.unitPrice), items.map((i) => i.quantity)],
    );
    await c.query('DELETE FROM cart_items WHERE user_id = $1', [req.user.sub]);
    return toOrder(rows[0], saved);
  });

  ordersCreated.inc();
  revenue.inc(total);
  // 3) Publication de order.created (asynchrone, via l'outbox)
  flushOutbox();
  res.status(201).json(order);
}));

router.get('/', asyncHandler(async (req, res) => {
  const all = req.user.role === 'admin' && req.query.all === 'true';
  res.json(all ? await loadOrders('', []) : await loadOrders('WHERE user_id = $1', [req.user.sub]));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const [order] = await loadOrders('WHERE id = $1', [Number(req.params.id) || 0]);
  if (!order || (order.userId !== req.user.sub && req.user.role !== 'admin')) throw new HttpError(404, 'Commande introuvable');
  res.json(order);
}));

router.post('/:id/pay', asyncHandler(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const { rows } = await db.query('SELECT * FROM orders WHERE id = $1 AND user_id = $2', [id, req.user.sub]);
  const order = rows[0];
  if (!order) throw new HttpError(404, 'Commande introuvable');
  if (order.status === 'PAID') throw new HttpError(409, 'Commande déjà payée');

  const result = simulatePayment(req.body && req.body.cardNumber);
  if (result.status === 400) throw new HttpError(400, result.reason);
  if (!result.ok) {
    await db.query("UPDATE orders SET status = 'PAYMENT_FAILED' WHERE id = $1", [id]);
    payments.inc({ result: 'declined' });
    throw new HttpError(402, result.reason);
  }
  const { rows: updated } = await db.query(
    "UPDATE orders SET status = 'PAID', payment_ref = $2, paid_at = now() WHERE id = $1 RETURNING *",
    [id, result.reference],
  );
  payments.inc({ result: 'accepted' });
  res.json(toOrder(updated[0]));
}));

app.use('/api/orders', router);
finalize(app);

module.exports = { app, computeTotal, simulatePayment };
