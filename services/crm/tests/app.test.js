jest.mock('../src/db', () => ({ query: jest.fn(), withTransaction: jest.fn(), pool: {} }));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const db = require('../src/db');
const { app, segmentOf, recommendationFor } = require('../src/app');
const { handleOrderCreated } = require('../src/events');
const { onMessage } = require('../src/consumer');
const { JWT_SECRET } = require('../src/auth');

const token = (sub, role = 'customer') => `Bearer ${jwt.sign({ sub, email: 'x@y.fr', role }, JWT_SECRET)}`;
const event = { orderId: 10, userId: 42, email: 'alice@example.com', name: 'Alice', total: 120.5, items: [{ quantity: 2 }] };

beforeEach(() => {
  db.query.mockReset();
  db.withTransaction.mockReset();
});

describe('segmentation', () => {
  test('VIP au-delà de 500 €', () => expect(segmentOf(650, 1)).toBe('VIP'));
  test('Fidèle à partir de 3 commandes', () => expect(segmentOf(100, 3)).toBe('Fidèle'));
  test('Nouveau sinon', () => expect(segmentOf(50, 1)).toBe('Nouveau'));
});

describe('événement order.created', () => {
  test('crée/met à jour la fiche client pour une nouvelle commande', async () => {
    const client = { query: jest.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({ rows: [{ order_id: 10 }] }).mockResolvedValueOnce({}) };
    db.withTransaction.mockImplementation((fn) => fn(client));
    await expect(handleOrderCreated(event)).resolves.toEqual({ duplicate: false });
    expect(client.query).toHaveBeenCalledTimes(3);
    expect(client.query.mock.calls[2][0]).toMatch(/orders_count = orders_count \+ 1/);
  });

  test('est idempotent : une commande déjà vue ne compte pas deux fois', async () => {
    const client = { query: jest.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({ rows: [] }) };
    db.withTransaction.mockImplementation((fn) => fn(client));
    await expect(handleOrderCreated(event)).resolves.toEqual({ duplicate: true });
    expect(client.query).toHaveBeenCalledTimes(2);
  });

  test('un message JSON illisible est rejeté sans être remis en file', async () => {
    const channel = { ack: jest.fn(), nack: jest.fn() };
    await onMessage(channel, { content: Buffer.from('pas du json') });
    expect(channel.nack).toHaveBeenCalledWith(expect.anything(), false, false);
  });
});

describe('API CRM', () => {
  test('GET /customers est réservé aux admins', async () => {
    const res = await request(app).get('/api/crm/customers').set('Authorization', token(42));
    expect(res.status).toBe(403);
  });

  test('GET /customers renvoie les fiches avec segment', async () => {
    db.query.mockResolvedValue({ rows: [{ user_id: 42, email: 'a@b.fr', orders_count: 1, total_spent: '600.00', open_tickets: '1' }] });
    const res = await request(app).get('/api/crm/customers').set('Authorization', token(1, 'admin'));
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ userId: 42, totalSpent: 600, segment: 'VIP', openTickets: 1 });
  });

  test('POST /tickets refuse une commande d\'un autre client', async () => {
    db.query.mockResolvedValue({ rows: [{ user_id: 99 }] });
    const res = await request(app).post('/api/crm/tickets').set('Authorization', token(42)).send({ orderId: 10, subject: 'Colis abîmé' });
    expect(res.status).toBe(403);
  });

  test('PATCH /tickets/:id valide le statut', async () => {
    const res = await request(app).patch('/api/crm/tickets/1').set('Authorization', token(1, 'admin')).send({ status: 'NIMPORTE' });
    expect(res.status).toBe(400);
  });
});

test('les compteurs d\'événements CRM sont exposés à 0 dès le démarrage', async () => {
  const res = await request(app).get('/metrics');
  expect(res.text).toMatch(/crm_events_processed_total\{result="ok"[^}]*\} 0/);
});

describe('recommandation de réduction', () => {
  test('Nouveau : pas de réduction, indique les commandes manquantes', () => {
    expect(recommendationFor(80, 1)).toMatchObject({ segment: 'Nouveau', discountPercent: 0, discountCode: null });
    expect(recommendationFor(80, 1).message).toMatch(/Encore 2 commandes/);
  });
  test('Fidèle : -10 % avec le code FIDELE10', () => {
    expect(recommendationFor(150, 3)).toMatchObject({ segment: 'Fidèle', discountPercent: 10, discountCode: 'FIDELE10' });
  });
  test('VIP : -15 % avec le code VIP15', () => {
    expect(recommendationFor(720, 2)).toMatchObject({ segment: 'VIP', discountPercent: 15, discountCode: 'VIP15' });
  });
  test('GET /me/recommendation renvoie la recommandation du client connecté', async () => {
    db.query.mockResolvedValue({ rows: [{ total_spent: '210.00', orders_count: 4 }] });
    const res = await request(app).get('/api/crm/me/recommendation').set('Authorization', token(42));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ordersCount: 4, segment: 'Fidèle', discountPercent: 10 });
  });
  test('GET /me/recommendation : client inconnu du CRM = Nouveau', async () => {
    db.query.mockResolvedValue({ rows: [] });
    const res = await request(app).get('/api/crm/me/recommendation').set('Authorization', token(7));
    expect(res.body).toMatchObject({ ordersCount: 0, segment: 'Nouveau', discountPercent: 0 });
  });
  test('la jauge crm_customers expose le nombre de clients par segment', async () => {
    db.query.mockResolvedValue({ rows: [{ segment: 'Fidèle', n: 4 }, { segment: 'VIP', n: 1 }] });
    const res = await request(app).get('/metrics');
    expect(res.text).toMatch(/crm_customers\{segment="Fidèle"[^}]*\} 4/);
    expect(res.text).toMatch(/crm_customers\{segment="Nouveau"[^}]*\} 0/);
  });
});
