jest.mock('../src/db', () => ({ query: jest.fn(), withTransaction: jest.fn(), pool: {} }));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const db = require('../src/db');
const { app, validateProduct } = require('../src/app');
const { JWT_SECRET } = require('../src/auth');

const token = (role) => `Bearer ${jwt.sign({ sub: 1, email: 'x@y.fr', role }, JWT_SECRET)}`;

beforeEach(() => {
  db.query.mockReset();
  db.withTransaction.mockReset();
});

describe('validateProduct', () => {
  test('refuse un prix négatif', () => {
    expect(validateProduct({ name: 'X', price: -1, stock: 1 })).toMatch(/prix/);
  });
  test('refuse un stock non entier', () => {
    expect(validateProduct({ name: 'X', price: 1, stock: 1.5 })).toMatch(/stock/);
  });
  test('mise à jour partielle : seul le stock', () => {
    expect(validateProduct({ stock: 10 }, true)).toBeNull();
  });
});

describe('API catalogue', () => {
  test('GET /products renvoie les produits avec un prix numérique', async () => {
    db.query.mockResolvedValue({ rows: [{ id: 1, name: 'Clavier', price: '89.90', stock: 5 }] });
    const res = await request(app).get('/api/catalog/products');
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ id: 1, name: 'Clavier', price: 89.9, stock: 5 });
  });

  test('GET /products/:id renvoie 404 si absent', async () => {
    db.query.mockResolvedValue({ rows: [] });
    const res = await request(app).get('/api/catalog/products/999');
    expect(res.status).toBe(404);
  });

  test('POST /products sans token renvoie 401', async () => {
    const res = await request(app).post('/api/catalog/products').send({ name: 'X', price: 1, stock: 1 });
    expect(res.status).toBe(401);
  });

  test('POST /products par un client renvoie 403', async () => {
    const res = await request(app).post('/api/catalog/products').set('Authorization', token('customer')).send({ name: 'X', price: 1, stock: 1 });
    expect(res.status).toBe(403);
  });

  test('POST /products par un admin crée le produit', async () => {
    db.query.mockResolvedValue({ rows: [{ id: 9, name: 'X', price: '1.00', stock: 1 }] });
    const res = await request(app).post('/api/catalog/products').set('Authorization', token('admin')).send({ name: 'X', price: 1, stock: 1 });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe(9);
  });

  test('POST /reserve valide les quantités', async () => {
    const res = await request(app).post('/api/catalog/reserve').set('Authorization', token('customer')).send({ items: [{ productId: 1, quantity: 0 }] });
    expect(res.status).toBe(400);
  });

  test('POST /reserve renvoie 409 si le stock est insuffisant', async () => {
    const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };
    db.withTransaction.mockImplementation((fn) => fn(client));
    const res = await request(app).post('/api/catalog/reserve').set('Authorization', token('customer')).send({ items: [{ productId: 1, quantity: 100 }] });
    expect(res.status).toBe(409);
  });
});
