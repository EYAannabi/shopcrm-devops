// Traitement de l'événement order.created : crée / met à jour la fiche client.
// Idempotent : un orderId déjà vu est ignoré (redélivrance RabbitMQ, republication de l'outbox).
const db = require('./db');

function validateEvent(e) {
  return e && Number.isInteger(e.orderId) && Number.isInteger(e.userId) && typeof e.email === 'string' && typeof e.total === 'number';
}

async function handleOrderCreated(event) {
  if (!validateEvent(event)) throw Object.assign(new Error('Événement order.created invalide'), { invalid: true });
  const createdAt = event.createdAt || new Date().toISOString();
  const itemsCount = (event.items || []).reduce((n, i) => n + (i.quantity || 0), 0);

  return db.withTransaction(async (c) => {
    await c.query(
      `INSERT INTO customers (user_id, email, name) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET email = EXCLUDED.email, name = COALESCE(EXCLUDED.name, customers.name)`,
      [event.userId, event.email, event.name || null],
    );
    const { rows } = await c.query(
      `INSERT INTO customer_orders (order_id, user_id, total, items_count, created_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (order_id) DO NOTHING RETURNING order_id`,
      [event.orderId, event.userId, event.total, itemsCount, createdAt],
    );
    if (!rows.length) return { duplicate: true };
    await c.query(
      `UPDATE customers SET orders_count = orders_count + 1, total_spent = total_spent + $2,
         first_order_at = COALESCE(first_order_at, $3), last_order_at = $3, updated_at = now()
       WHERE user_id = $1`,
      [event.userId, event.total, createdAt],
    );
    return { duplicate: false };
  });
}

module.exports = { handleOrderCreated, validateEvent };
