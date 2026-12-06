// Socle Express commun : JSON, métriques, /health, /metrics, Swagger, gestion d'erreurs
const express = require('express');
const swaggerUi = require('swagger-ui-express');
const db = require('./db');
const { metricsMiddleware, metricsHandler } = require('./metrics');
const { name: SERVICE } = require('../package.json');

// Erreur métier avec code HTTP
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Enveloppe les handlers async pour transmettre les erreurs à Express
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function createApp({ docsPath, openapi, extraHealth }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());
  app.use(metricsMiddleware);

  app.get('/health', async (req, res) => {
    const body = { status: 'ok', service: SERVICE, db: 'up', ...(extraHealth ? extraHealth() : {}) };
    try {
      await db.query('SELECT 1');
      res.json(body);
    } catch {
      res.status(503).json({ ...body, status: 'error', db: 'down' });
    }
  });
  // Liveness : le processus répond (ne dépend pas de la BDD, pour éviter des redémarrages en cascade)
  app.get('/health/live', (req, res) => res.json({ status: 'ok', service: SERVICE }));
  app.get('/metrics', metricsHandler);
  app.use(docsPath, swaggerUi.serve, swaggerUi.setup(openapi));
  return app;
}

function finalize(app) {
  app.use((req, res) => res.status(404).json({ error: 'Route introuvable' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON invalide' });
    const status = err.status || 500;
    if (status >= 500) console.error(`[${SERVICE}]`, err);
    return res.status(status).json({ error: status >= 500 ? 'Erreur interne' : err.message });
  });
  return app;
}

// Démarrage : attente BDD, migrations, seed, écoute, arrêt propre (SIGTERM de Kubernetes)
async function start(app, { port, migrations = [], onReady = async () => {}, onShutdown = async () => {} }) {
  await db.waitForDb();
  await db.migrate(migrations);
  await onReady();
  const server = app.listen(port, () => console.log(`[${SERVICE}] à l'écoute sur le port ${port}`));
  const shutdown = async (signal) => {
    console.log(`[${SERVICE}] ${signal} reçu, arrêt...`);
    server.close();
    await onShutdown().catch(() => {});
    await db.pool.end().catch(() => {});
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = { createApp, finalize, start, HttpError, asyncHandler, SERVICE };
