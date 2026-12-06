// Connexion RabbitMQ avec reconnexion automatique (publication avec confirmation)
const amqp = require('amqplib');

const URL = process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672';
const EXCHANGE = 'shop.events';
let channel = null;
let stopped = false;
let connection = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  while (!stopped) {
    try {
      connection = await amqp.connect(URL);
      connection.on('error', (err) => console.error('[rabbitmq] erreur :', err.message));
      connection.on('close', () => {
        channel = null;
        if (!stopped) {
          console.warn('[rabbitmq] connexion perdue, reconnexion...');
          setTimeout(connect, 3000);
        }
      });
      channel = await connection.createConfirmChannel();
      await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
      console.log('[rabbitmq] connecté');
      return;
    } catch (err) {
      console.warn(`[rabbitmq] indisponible (${err.message}), nouvel essai dans 3 s`);
      await sleep(3000);
    }
  }
}

function publish(routingKey, payload) {
  if (!channel) return Promise.reject(new Error('RabbitMQ non connecté'));
  return new Promise((resolve, reject) => {
    channel.publish(
      EXCHANGE,
      routingKey,
      Buffer.from(JSON.stringify(payload)),
      { persistent: true, contentType: 'application/json' },
      (err) => (err ? reject(err) : resolve()),
    );
  });
}

async function close() {
  stopped = true;
  if (connection) await connection.close().catch(() => {});
}

module.exports = { connect, publish, close, isConnected: () => channel !== null, EXCHANGE };
