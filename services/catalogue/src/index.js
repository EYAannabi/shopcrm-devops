const db = require('./db');
const { app } = require('./app');
const { start } = require('./common');

const migrations = [
  `CREATE TABLE IF NOT EXISTS products (
     id SERIAL PRIMARY KEY,
     name VARCHAR(255) NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     category VARCHAR(100) NOT NULL DEFAULT 'Divers',
     price NUMERIC(10,2) NOT NULL CHECK (price >= 0),
     stock INT NOT NULL DEFAULT 0 CHECK (stock >= 0),
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
];

const DEMO_PRODUCTS = [
  ['Clavier mécanique', 'Switches rouges, rétroéclairage RGB', 'Informatique', 89.9, 25],
  ['Souris sans fil', 'Capteur 16000 DPI, autonomie 70 h', 'Informatique', 39.9, 40],
  ['Écran 27" QHD', 'Dalle IPS 165 Hz', 'Informatique', 279.0, 8],
  ['Casque audio', 'Réduction de bruit active', 'Audio', 149.0, 15],
  ['Enceinte Bluetooth', 'Étanche IP67', 'Audio', 59.9, 30],
  ['Sac à dos 15"', 'Compartiment ordinateur rembourré', 'Accessoires', 45.0, 3],
];

// Données de démo : uniquement si la table est vide (le verrou évite un double seed entre réplicas)
async function seed() {
  await db.withTransaction(async (client) => {
    await client.query('LOCK TABLE products IN EXCLUSIVE MODE');
    const { rows } = await client.query('SELECT COUNT(*)::int AS n FROM products');
    if (rows[0].n > 0) return;
    for (const p of DEMO_PRODUCTS) {
      await client.query('INSERT INTO products (name, description, category, price, stock) VALUES ($1,$2,$3,$4,$5)', p);
    }
    console.log(`[catalogue] ${DEMO_PRODUCTS.length} produits de démo insérés`);
  });
}

start(app, { port: Number(process.env.PORT || 3002), migrations, onReady: seed }).catch((err) => {
  console.error('Échec du démarrage :', err);
  process.exit(1);
});
