// Pattern "outbox" : la commande est d'abord enregistrée en BDD (event_published = false),
// puis l'événement order.created est publié. Si RabbitMQ est indisponible, il est republié plus tard.
// Le CRM est idempotent (clé = orderId), donc un éventuel doublon est sans effet.
const db = require('./db');
const rabbit = require('./rabbit');
const { client, register } = require('./metrics');

const eventsPublished = new client.Counter({
  name: 'shop_events_published_total',
  help: 'Événements publiés sur RabbitMQ',
  labelNames: ['type'],
  registers: [register],
});
eventsPublished.inc({ type: 'order.created' }, 0);

function toEvent(order, items) {
  return {
    type: 'order.created',
    orderId: order.id,
    userId: order.user_id,
    email: order.user_email,
    name: order.user_name,
    total: Number(order.total),
    items: items.map((i) => ({ productId: i.product_id, name: i.product_name, unitPrice: Number(i.unit_price), quantity: i.quantity })),
    createdAt: order.created_at,
  };
}

let running = false;
async function flushOutbox() {
  if (running || !rabbit.isConnected()) return;
  running = true;
  try {
    await db.withTransaction(async (c) => {
      // SKIP LOCKED : deux réplicas ne publient pas la même commande en même temps
      const { rows: orders } = await c.query(
        'SELECT * FROM orders WHERE event_published = false ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED',
      );
      for (const order of orders) {
        const { rows: items } = await c.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
        await rabbit.publish('order.created', toEvent(order, items));
        await c.query('UPDATE orders SET event_published = true WHERE id = $1', [order.id]);
        eventsPublished.inc({ type: 'order.created' });
        console.log(`[outbox] order.created publié pour la commande #${order.id}`);
      }
    });
  } catch (err) {
    console.warn('[outbox] publication reportée :', err.message);
  } finally {
    running = false;
  }
}

let timer = null;
const startOutbox = (intervalMs = 5000) => { timer = setInterval(flushOutbox, intervalMs); };
const stopOutbox = () => clearInterval(timer);

module.exports = { flushOutbox, startOutbox, stopOutbox, toEvent };
