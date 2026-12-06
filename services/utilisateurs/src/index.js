const bcrypt = require('bcryptjs');
const db = require('./db');
const { app } = require('./app');
const { start } = require('./common');

const migrations = [
  `CREATE TABLE IF NOT EXISTS users (
     id SERIAL PRIMARY KEY,
     email VARCHAR(255) UNIQUE NOT NULL,
     password_hash VARCHAR(255) NOT NULL,
     name VARCHAR(255) NOT NULL,
     role VARCHAR(20) NOT NULL DEFAULT 'customer',
     created_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
];

// Compte administrateur de démo (accès CRM + gestion du catalogue)
async function seedAdmin() {
  const email = process.env.ADMIN_EMAIL || 'admin@shop.local';
  const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD || 'admin123', 10);
  await db.query(
    `INSERT INTO users (email, password_hash, name, role) VALUES ($1, $2, 'Administrateur', 'admin')
     ON CONFLICT (email) DO NOTHING`,
    [email, hash],
  );
}

start(app, { port: Number(process.env.PORT || 3001), migrations, onReady: seedAdmin }).catch((err) => {
  console.error('Échec du démarrage :', err);
  process.exit(1);
});
