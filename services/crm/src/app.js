const express = require('express');
const db = require('./db');
const { isConnected } = require('./consumer');
const { requireAuth, requireAdmin } = require('./auth');
const { createApp, finalize, HttpError, asyncHandler } = require('./common');
const openapi = require('./openapi');
const { client, register } = require('./metrics');

const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];

// Segmentation simple des clients
function segmentOf(totalSpent, ordersCount) {
  if (totalSpent >= VIP_SPENT) return 'VIP';
  if (ordersCount >= LOYAL_ORDERS) return 'Fidèle';
  return 'Nouveau';
}

// Seuils de segmentation (partagés avec la requête SQL de la métrique crm_customers)
const VIP_SPENT = 500;
const LOYAL_ORDERS = 3;
// Réduction recommandée par segment : appliquée automatiquement par le service commandes
const DISCOUNTS = {
  VIP: { percent: 15, code: 'VIP15' },
  'Fidèle': { percent: 10, code: 'FIDELE10' },
  Nouveau: { percent: 0, code: null },
};

function recommendationFor(totalSpent, ordersCount) {
  const segment = segmentOf(totalSpent, ordersCount);
  const { percent, code } = DISCOUNTS[segment];
  let message;
  if (segment === 'VIP') message = `Client VIP : -${percent} % sur votre prochaine commande (code ${code})`;
  else if (segment === 'Fidèle') {
    const missing = (VIP_SPENT - totalSpent).toFixed(2).replace('.', ',');
    message = `Merci pour votre fidélité : -${percent} % sur votre prochaine commande (code ${code}). Plus que ${missing} € d'achats pour devenir VIP (-15 %)`;
  } else {
    const missing = LOYAL_ORDERS - ordersCount;
    message = `Encore ${missing} commande${missing > 1 ? 's' : ''} pour devenir client Fidèle et obtenir -10 %`;
  }
  return { segment, discountPercent: percent, discountCode: code, message };
}

// --- Métriques CRM pour Grafana ---
const recommendationsServed = new client.Counter({
  name: 'crm_recommendations_total',
  help: 'Recommandations de réduction calculées, par segment',
  labelNames: ['segment'],
  registers: [register],
});
Object.keys(DISCOUNTS).forEach((segment) => recommendationsServed.inc({ segment }, 0));

// Jauge calculée à chaque scrape Prometheus : nombre de clients par segment (lu en base)
// eslint-disable-next-line no-new
new client.Gauge({
  name: 'crm_customers',
  help: 'Nombre de fiches clients par segment',
  labelNames: ['segment'],
  registers: [register],
  async collect() {
    try {
      const { rows } = await db.query(
        `SELECT CASE WHEN total_spent >= $1 THEN 'VIP' WHEN orders_count >= $2 THEN 'Fidèle' ELSE 'Nouveau' END AS segment,
                COUNT(*)::int AS n
         FROM customers GROUP BY 1`,
        [VIP_SPENT, LOYAL_ORDERS],
      );
      Object.keys(DISCOUNTS).forEach((segment) => this.set({ segment }, 0));
      rows.forEach((r) => this.set({ segment: r.segment }, r.n));
    } catch {
      // base indisponible : on garde les dernières valeurs
    }
  },
});

const toCustomer = (r) => {
  const totalSpent = Number(r.total_spent);
  return {
    userId: r.user_id,
    email: r.email,
    name: r.name,
    ordersCount: r.orders_count,
    totalSpent,
    segment: segmentOf(totalSpent, r.orders_count),
    recommendation: recommendationFor(totalSpent, r.orders_count),
    openTickets: r.open_tickets !== undefined ? Number(r.open_tickets) : undefined,
    firstOrderAt: r.first_order_at,
    lastOrderAt: r.last_order_at,
  };
};

const toTicket = (r) => ({
  id: r.id,
  orderId: r.order_id,
  userId: r.user_id,
  customerEmail: r.email,
  subject: r.subject,
  description: r.description,
  status: r.status,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const app = createApp({
  docsPath: '/api/crm/docs',
  openapi,
  extraHealth: () => ({ rabbitmq: isConnected() ? 'up' : 'down' }),
});
const router = express.Router();

// ----- Recommandation pour le client connecté -----
// Appelée par le frontend (bandeau) et par le service commandes au moment de créer une commande
router.get('/me/recommendation', requireAuth, asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT total_spent, orders_count FROM customers WHERE user_id = $1', [req.user.sub]);
  const totalSpent = rows[0] ? Number(rows[0].total_spent) : 0;
  const ordersCount = rows[0] ? rows[0].orders_count : 0;
  const reco = recommendationFor(totalSpent, ordersCount);
  recommendationsServed.inc({ segment: reco.segment });
  res.json({ ordersCount, totalSpent, ...reco });
}));

// ----- Fiches clients (admin) -----
router.get('/customers', requireAdmin, asyncHandler(async (req, res) => {
  const { rows } = await db.query(
    `SELECT c.*, (SELECT COUNT(*) FROM tickets t WHERE t.user_id = c.user_id AND t.status IN ('OPEN','IN_PROGRESS')) AS open_tickets
     FROM customers c ORDER BY c.last_order_at DESC NULLS LAST`,
  );
  res.json(rows.map(toCustomer));
}));

router.get('/customers/:userId', requireAdmin, asyncHandler(async (req, res) => {
  const userId = Number(req.params.userId) || 0;
  const { rows } = await db.query('SELECT * FROM customers WHERE user_id = $1', [userId]);
  if (!rows[0]) throw new HttpError(404, 'Client introuvable');
  const { rows: orders } = await db.query('SELECT * FROM customer_orders WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
  const { rows: tickets } = await db.query('SELECT * FROM tickets WHERE user_id = $1 ORDER BY id DESC', [userId]);
  res.json({
    ...toCustomer(rows[0]),
    orders: orders.map((o) => ({ orderId: o.order_id, total: Number(o.total), itemsCount: o.items_count, createdAt: o.created_at })),
    tickets: tickets.map(toTicket),
  });
}));

// ----- Tickets SAV -----
router.get('/tickets', requireAuth, asyncHandler(async (req, res) => {
  const params = [];
  const where = [];
  if (req.user.role !== 'admin') { params.push(req.user.sub); where.push(`t.user_id = $${params.length}`); }
  if (req.query.status) { params.push(String(req.query.status)); where.push(`t.status = $${params.length}`); }
  const { rows } = await db.query(
    `SELECT t.*, c.email FROM tickets t JOIN customers c ON c.user_id = t.user_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY t.id DESC`,
    params,
  );
  res.json(rows.map(toTicket));
}));

router.post('/tickets', requireAuth, asyncHandler(async (req, res) => {
  const { orderId, subject, description = '' } = req.body || {};
  if (!Number.isInteger(orderId)) throw new HttpError(400, 'orderId (entier) est obligatoire');
  if (!subject || !String(subject).trim()) throw new HttpError(400, 'Le sujet est obligatoire');
  // Le CRM vérifie la commande dans SA copie (alimentée par order.created), jamais dans le schéma commandes
  const { rows } = await db.query('SELECT user_id FROM customer_orders WHERE order_id = $1', [orderId]);
  if (!rows[0]) throw new HttpError(404, 'Commande inconnue du CRM');
  if (rows[0].user_id !== req.user.sub && req.user.role !== 'admin') throw new HttpError(403, 'Cette commande ne vous appartient pas');
  const { rows: created } = await db.query(
    'INSERT INTO tickets (order_id, user_id, subject, description) VALUES ($1, $2, $3, $4) RETURNING *',
    [orderId, rows[0].user_id, String(subject).trim(), description],
  );
  res.status(201).json(toTicket(created[0]));
}));

router.patch('/tickets/:id', requireAdmin, asyncHandler(async (req, res) => {
  const { status } = req.body || {};
  if (!TICKET_STATUSES.includes(status)) throw new HttpError(400, `Statut invalide (attendu : ${TICKET_STATUSES.join(', ')})`);
  const { rows } = await db.query(
    'UPDATE tickets SET status = $2, updated_at = now() WHERE id = $1 RETURNING *',
    [Number(req.params.id) || 0, status],
  );
  if (!rows[0]) throw new HttpError(404, 'Ticket introuvable');
  res.json(toTicket(rows[0]));
}));

app.use('/api/crm', router);
finalize(app);

module.exports = { app, segmentOf, recommendationFor };
