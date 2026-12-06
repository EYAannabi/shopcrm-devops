// Accès PostgreSQL : chaque service travaille UNIQUEMENT dans son propre schéma
// (nom du schéma = nom du service dans package.json).
const { Pool } = require('pg');
const { name: SERVICE } = require('../package.json');

const SCHEMA = process.env.DB_SCHEMA || SERVICE;
if (!/^[a-z_]+$/.test(SCHEMA)) throw new Error(`Nom de schéma invalide : ${SCHEMA}`);

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'shop',
  user: process.env.DB_USER || 'shop',
  password: process.env.DB_PASSWORD || 'shop',
  // search_path limité au schéma du service : les requêtes non qualifiées n'y sortent pas
  options: `-c search_path=${SCHEMA}`,
  max: 10,
});

// Sans ce handler, une connexion inactive coupée (redémarrage de PostgreSQL)
// lève une erreur non gérée qui fait planter tout le processus Node.
pool.on('error', (err) => console.error('[db] connexion inactive perdue :', err.message));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const query = (text, params) => pool.query(text, params);

async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function waitForDb(retries = 30) {
  for (let i = 1; ; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      if (i >= retries) throw err;
      console.log(`[db] PostgreSQL pas encore prêt (${i}/${retries}) : ${err.message}`);
      await sleep(2000);
    }
  }
}

// Migrations idempotentes ; le verrou consultatif évite les courses entre réplicas
async function migrate(statements) {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(hashtext($1))', [SCHEMA]);
    await client.query(`CREATE SCHEMA IF NOT EXISTS ${SCHEMA}`);
    for (const sql of statements) await client.query(sql);
    console.log(`[db] schéma "${SCHEMA}" à jour`);
  } finally {
    await client.query('SELECT pg_advisory_unlock(hashtext($1))', [SCHEMA]).catch(() => {});
    client.release();
  }
}

module.exports = { pool, query, withTransaction, waitForDb, migrate, SCHEMA };
