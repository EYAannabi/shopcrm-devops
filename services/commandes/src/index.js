const { app } = require('./app');
const rabbit = require('./rabbit');
const { startOutbox, stopOutbox, flushOutbox } = require('./outbox');
const { start } = require('./common');

const migrations = [
  `CREATE TABLE IF NOT EXISTS cart_items (
     user_id INT NOT NULL,
     product_id INT NOT NULL,
     quantity INT NOT NULL CHECK (quantity > 0),
     added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (user_id, product_id)
   )`,
  `CREATE TABLE IF NOT EXISTS orders (
     id SERIAL PRIMARY KEY,
     user_id INT NOT NULL,
     user_email VARCHAR(255) NOT NULL,
     user_name VARCHAR(255),
     total NUMERIC(10,2) NOT NULL,
     status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
     payment_ref VARCHAR(64),
     event_published BOOLEAN NOT NULL DEFAULT false,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     paid_at TIMESTAMPTZ
   )`,
  `CREATE TABLE IF NOT EXISTS order_items (
     id SERIAL PRIMARY KEY,
     order_id INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
     product_id INT NOT NULL,
     product_name VARCHAR(255) NOT NULL,
     unit_price NUMERIC(10,2) NOT NULL,
     quantity INT NOT NULL
   )`,
  // Réduction de fidélité (recommandée par le CRM) : colonnes ajoutées sans casser les commandes existantes
  `ALTER TABLE orders
     ADD COLUMN IF NOT EXISTS subtotal NUMERIC(10,2),
     ADD COLUMN IF NOT EXISTS discount_percent INT NOT NULL DEFAULT 0,
     ADD COLUMN IF NOT EXISTS discount_code VARCHAR(32)`,
];

start(app, {
  port: Number(process.env.PORT || 3003),
  migrations,
  onReady: async () => {
    // RabbitMQ en arrière-plan : le service reste utilisable, l'outbox rattrape les événements
    rabbit.connect().then(flushOutbox);
    startOutbox();
  },
  onShutdown: async () => {
    stopOutbox();
    await rabbit.close();
  },
}).catch((err) => {
  console.error('Échec du démarrage :', err);
  process.exit(1);
});
