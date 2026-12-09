jest.mock('../src/db', () => ({ query: jest.fn(), withTransaction: jest.fn(), pool: {} }));
jest.mock('../src/rabbit', () => ({ isConnected: jest.fn(() => true), publish: jest.fn(), connect: jest.fn() }));
jest.mock('../src/outbox', () => ({ flushOutbox: jest.fn() }));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const db = require('../src/db');
const { flushOutbox } = require('../src/outbox');
const { app, computeTotal, simulatePayment, applyDiscount } = require('../src/app');
const { JWT_SECRET } = require('../src/auth');

const auth = `Bearer ${jwt.sign({ sub: 42, email: 'alice@example.com', name: 'Alice', role: 'customer' }, JWT_SECRET)}`;

beforeEach(() => {
  jest.clearAllMocks();
  db.query.mockReset();
  global.fetch = jest.fn();
});

describe('logique métier', () => {
  test('computeTotal arrondit au centime', () => {
    expect(computeTotal([{ unitPrice: 19.99, quantity: 3 }, { unitPrice: 0.1, quantity: 2 }])).toBe(60.17);
  });
  test('simulatePayment accepte une carte valide', () => {
    expect(simulatePayment('4242 4242 4242 4242')).toMatchObject({ ok: true });
  });
  test('simulatePayment refuse une carte finissant par 0000', () => {
    expect(simulatePayment('4111111111110000')).toMatchObject({ ok: false, status: 402 });
  });
  test('applyDiscount calcule la remise au centime', () => {
    expect(applyDiscount(179.8, 10)).toEqual({ subtotal: 179.8, discount: 17.98, total: 161.82 });
    expect(applyDiscount(100, 0)).toEqual({ subtotal: 100, discount: 0, total: 100 });
  });
  test('simulatePayment rejette un numéro invalide', () => {
    expect(simulatePayment('abc')).toMatchObject({ ok: false, status: 400 });
  });
});

describe('API commandes', () => {
  test('toutes les routes exigent un token', async () => {
    const res = await request(app).get('/api/orders/cart');
    expect(res.status).toBe(401);
  });

  test('/health indique aussi l\'état de RabbitMQ', async () => {
    db.query.mockResolvedValue({ rows: [] });
    const res = await request(app).get('/health');
    expect(res.body).toMatchObject({ status: 'ok', rabbitmq: 'up' });
  });

  test('POST /cart/items refuse une quantité invalide', async () => {
    const res = await request(app).post('/api/orders/cart/items').set('Authorization', auth).send({ productId: 1, quantity: -2 });
    expect(res.status).toBe(400);
  });

  test('POST /orders refuse un panier vide', async () => {
    db.query.mockResolvedValue({ rows: [] });
    const res = await request(app).post('/api/orders').set('Authorization', auth);
    expect(res.status).toBe(400);
  });

  test('POST /orders propage un stock insuffisant (409)', async () => {
    db.query.mockResolvedValue({ rows: [{ product_id: 1, quantity: 99 }] });
    global.fetch.mockResolvedValue({ ok: false, status: 409, json: async () => ({ error: 'Stock insuffisant' }) });
    const res = await request(app).post('/api/orders').set('Authorization', auth);
    expect(res.status).toBe(409);
  });

  test('POST /orders crée la commande, incrémente le compteur et déclenche la publication', async () => {
    db.query.mockResolvedValue({ rows: [{ product_id: 1, quantity: 2 }] });
    global.fetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ items: [{ productId: 1, name: 'Clavier', unitPrice: 50, quantity: 2 }] }) });
    const client = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [{ id: 5, user_id: 42, total: '100.00', status: 'PENDING' }] })
        .mockResolvedValueOnce({ rows: [{ order_id: 5, product_id: 1, product_name: 'Clavier', unit_price: '50.00', quantity: 2 }] })
        .mockResolvedValueOnce({ rows: [] }),
    };
    db.withTransaction.mockImplementation((fn) => fn(client));

    const res = await request(app).post('/api/orders').set('Authorization', auth);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: 5, total: 100, status: 'PENDING' });
    expect(flushOutbox).toHaveBeenCalled();

    const metrics = await request(app).get('/metrics');
    expect(metrics.text).toMatch(/shop_orders_created_total\{[^}]*\} 1/);
  });
});

describe('réduction de fidélité (recommandée par le CRM)', () => {
  const catalogueOk = { ok: true, status: 200, json: async () => ({ items: [{ productId: 1, name: 'Clavier', unitPrice: 50, quantity: 2 }] }) };
  const txClient = () => ({
    query: jest.fn()
      .mockImplementationOnce(async (sql, p) => ({ rows: [{ id: 6, user_id: 42, subtotal: p[3], discount_percent: p[4], discount_code: p[5], total: p[6], status: 'PENDING' }] }))
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] }),
  });

  test('client Fidèle : -10 % appliqué sur la commande', async () => {
    db.query.mockResolvedValue({ rows: [{ product_id: 1, quantity: 2 }] });
    global.fetch
      .mockResolvedValueOnce(catalogueOk)
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ segment: 'Fidèle', discountPercent: 10, discountCode: 'FIDELE10' }) });
    const client = txClient();
    db.withTransaction.mockImplementation((fn) => fn(client));

    const res = await request(app).post('/api/orders').set('Authorization', auth);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ subtotal: 100, discountPercent: 10, discountCode: 'FIDELE10', total: 90 });
    expect(global.fetch.mock.calls[1][0]).toMatch(/\/api\/crm\/me\/recommendation$/);
  });

  test('CRM en panne : la commande passe quand même, sans réduction', async () => {
    db.query.mockResolvedValue({ rows: [{ product_id: 1, quantity: 2 }] });
    global.fetch.mockResolvedValueOnce(catalogueOk).mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const client = txClient();
    db.withTransaction.mockImplementation((fn) => fn(client));

    const res = await request(app).post('/api/orders').set('Authorization', auth);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ subtotal: 100, discountPercent: 0, total: 100 });
    const metrics = await request(app).get('/metrics');
    expect(metrics.text).toMatch(/shop_crm_unavailable_total\{[^}]*\} 1/);
  });
});

test('les compteurs de paiements sont exposés à 0 dès le démarrage', async () => {
  const res = await request(app).get('/metrics');
  expect(res.text).toMatch(/shop_payments_total\{result="declined"[^}]*\} 0/);
});
