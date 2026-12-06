jest.mock('../src/db', () => ({ query: jest.fn(), pool: {} }));

const request = require('supertest');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../src/db');
const { app, validateRegistration } = require('../src/app');
const { JWT_SECRET } = require('../src/auth');

beforeEach(() => db.query.mockReset());

describe('validateRegistration', () => {
  test('refuse un email invalide', () => {
    expect(validateRegistration({ email: 'pasunemail', password: 'secret123', name: 'A' })).toMatch(/Email/);
  });
  test('refuse un mot de passe trop court', () => {
    expect(validateRegistration({ email: 'a@b.fr', password: '123', name: 'A' })).toMatch(/mot de passe/);
  });
  test('accepte des données valides', () => {
    expect(validateRegistration({ email: 'a@b.fr', password: 'secret123', name: 'Alice' })).toBeNull();
  });
});

describe('API utilisateurs', () => {
  test('GET /health renvoie ok quand la BDD répond', async () => {
    db.query.mockResolvedValue({ rows: [{ '?column?': 1 }] });
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'utilisateurs' });
  });

  test('GET /health renvoie 503 si la BDD est down', async () => {
    db.query.mockRejectedValue(new Error('down'));
    const res = await request(app).get('/health');
    expect(res.status).toBe(503);
  });

  test('GET /metrics expose les métriques Prometheus', async () => {
    const res = await request(app).get('/metrics');
    expect(res.status).toBe(200);
    expect(res.text).toContain('http_requests_total');
  });

  test("POST /register crée l'utilisateur et renvoie un JWT", async () => {
    db.query.mockResolvedValue({ rows: [{ id: 7, email: 'alice@example.com', name: 'Alice', role: 'customer' }] });
    const res = await request(app).post('/api/users/register').send({ email: 'Alice@example.com', password: 'secret123', name: 'Alice' });
    expect(res.status).toBe(201);
    const payload = jwt.verify(res.body.token, JWT_SECRET);
    expect(payload).toMatchObject({ sub: 7, role: 'customer' });
    // le mot de passe est stocké haché, jamais en clair
    const storedHash = db.query.mock.calls[0][1][1];
    expect(storedHash).not.toBe('secret123');
    expect(await bcrypt.compare('secret123', storedHash)).toBe(true);
  });

  test('POST /register renvoie 409 si email déjà utilisé', async () => {
    db.query.mockRejectedValue(Object.assign(new Error('dup'), { code: '23505' }));
    const res = await request(app).post('/api/users/register').send({ email: 'a@b.fr', password: 'secret123', name: 'A' });
    expect(res.status).toBe(409);
  });

  test('POST /login refuse un mauvais mot de passe', async () => {
    const hash = await bcrypt.hash('bonmotdepasse', 4);
    db.query.mockResolvedValue({ rows: [{ id: 1, email: 'a@b.fr', password_hash: hash, name: 'A', role: 'customer' }] });
    const res = await request(app).post('/api/users/login').send({ email: 'a@b.fr', password: 'mauvais' });
    expect(res.status).toBe(401);
  });

  test('GET /me sans token renvoie 401', async () => {
    const res = await request(app).get('/api/users/me');
    expect(res.status).toBe(401);
  });
});
