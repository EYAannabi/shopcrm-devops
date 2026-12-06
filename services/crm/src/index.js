const { app } = require('./app');
const { startConsumer, stopConsumer } = require('./consumer');
const { start } = require('./common');

const migrations = [
  `CREATE TABLE IF NOT EXISTS customers (
     user_id INT PRIMARY KEY,
     email VARCHAR(255) NOT NULL,
     name VARCHAR(255),
     orders_count INT NOT NULL DEFAULT 0,
     total_spent NUMERIC(12,2) NOT NULL DEFAULT 0,
     first_order_at TIMESTAMPTZ,
     last_order_at TIMESTAMPTZ,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS customer_orders (
     order_id INT PRIMARY KEY,
     user_id INT NOT NULL REFERENCES customers(user_id),
     total NUMERIC(10,2) NOT NULL,
     items_count INT NOT NULL DEFAULT 0,
     created_at TIMESTAMPTZ NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS tickets (
     id SERIAL PRIMARY KEY,
     order_id INT NOT NULL REFERENCES customer_orders(order_id),
     user_id INT NOT NULL REFERENCES customers(user_id),
     subject VARCHAR(255) NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
];

start(app, {
  port: Number(process.env.PORT || 3004),
  migrations,
  onReady: async () => { startConsumer(); },
  onShutdown: stopConsumer,
}).catch((err) => {
  console.error('Échec du démarrage :', err);
  process.exit(1);
});
