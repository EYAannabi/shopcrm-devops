// Consommateur RabbitMQ : file durable crm.order-created liée à shop.events / order.created
const amqp = require('amqplib');
const { handleOrderCreated } = require('./events');
const { client, register } = require('./metrics');

const URL = process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672';
const EXCHANGE = 'shop.events';
const QUEUE = 'crm.order-created';

const processed = new client.Counter({
  name: 'crm_events_processed_total',
  help: 'Événements order.created traités par le CRM',
  labelNames: ['result'],
  registers: [register],
});
// Séries initialisées à 0 : sans cela, increase() dans Prometheus ignore le premier événement de chaque résultat
['ok', 'duplicate', 'invalid', 'error'].forEach((result) => processed.inc({ result }, 0));

let connection = null;
let connected = false;
let stopped = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function onMessage(channel, msg) {
  if (!msg) return;
  let event;
  try {
    event = JSON.parse(msg.content.toString());
  } catch {
    processed.inc({ result: 'invalid' });
    return channel.nack(msg, false, false); // message illisible : rejeté définitivement
  }
  try {
    const { duplicate } = await handleOrderCreated(event);
    processed.inc({ result: duplicate ? 'duplicate' : 'ok' });
    console.log(`[crm] order.created #${event.orderId} ${duplicate ? 'déjà traité' : 'traité'} (client ${event.email})`);
    channel.ack(msg);
  } catch (err) {
    if (err.invalid) {
      processed.inc({ result: 'invalid' });
      return channel.nack(msg, false, false);
    }
    processed.inc({ result: 'error' });
    console.error('[crm] erreur de traitement, nouvel essai dans 2 s :', err.message);
    await sleep(2000);
    channel.nack(msg, false, true); // erreur transitoire (BDD...) : remis en file
  }
}

async function startConsumer() {
  while (!stopped) {
    try {
      connection = await amqp.connect(URL);
      connection.on('error', (err) => console.error('[rabbitmq] erreur :', err.message));
      connection.on('close', () => {
        connected = false;
        if (!stopped) {
          console.warn('[rabbitmq] connexion perdue, reconnexion...');
          setTimeout(startConsumer, 3000);
        }
      });
      const channel = await connection.createChannel();
      await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
      await channel.assertQueue(QUEUE, { durable: true });
      await channel.bindQueue(QUEUE, EXCHANGE, 'order.created');
      await channel.prefetch(10);
      await channel.consume(QUEUE, (msg) => onMessage(channel, msg));
      connected = true;
      console.log(`[rabbitmq] consommation de la file ${QUEUE}`);
      return;
    } catch (err) {
      console.warn(`[rabbitmq] indisponible (${err.message}), nouvel essai dans 3 s`);
      await sleep(3000);
    }
  }
}

async function stopConsumer() {
  stopped = true;
  if (connection) await connection.close().catch(() => {});
}

module.exports = { startConsumer, stopConsumer, onMessage, isConnected: () => connected };
