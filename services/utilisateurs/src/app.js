const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./db');
const { requireAuth, JWT_SECRET } = require('./auth');
const { createApp, finalize, HttpError, asyncHandler } = require('./common');
const openapi = require('./openapi');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const toUser = (row) => ({ id: row.id, email: row.email, name: row.name, role: row.role, createdAt: row.created_at });

function signToken(user) {
  return jwt.sign({ sub: user.id, email: user.email, name: user.name, role: user.role }, JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
  });
}

function validateRegistration({ email, password, name } = {}) {
  if (!email || !EMAIL_RE.test(email)) return 'Email invalide';
  if (!password || String(password).length < 6) return 'Le mot de passe doit faire au moins 6 caractères';
  if (!name || !String(name).trim()) return 'Le nom est obligatoire';
  return null;
}

const app = createApp({ docsPath: '/api/users/docs', openapi });
const router = express.Router();

router.post('/register', asyncHandler(async (req, res) => {
  const error = validateRegistration(req.body);
  if (error) throw new HttpError(400, error);
  const { email, password, name } = req.body;
  const hash = await bcrypt.hash(String(password), 10);
  try {
    const { rows } = await db.query(
      'INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3) RETURNING *',
      [email.toLowerCase(), hash, String(name).trim()],
    );
    const user = toUser(rows[0]);
    res.status(201).json({ token: signToken(user), user });
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, 'Cet email est déjà utilisé');
    throw err;
  }
}));

router.post('/login', asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) throw new HttpError(400, 'Email et mot de passe requis');
  const { rows } = await db.query('SELECT * FROM users WHERE email = $1', [String(email).toLowerCase()]);
  const row = rows[0];
  if (!row || !(await bcrypt.compare(String(password), row.password_hash))) {
    throw new HttpError(401, 'Identifiants incorrects');
  }
  const user = toUser(row);
  res.json({ token: signToken(user), user });
}));

router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM users WHERE id = $1', [req.user.sub]);
  if (!rows[0]) throw new HttpError(404, 'Utilisateur introuvable');
  res.json(toUser(rows[0]));
}));

app.use('/api/users', router);
finalize(app);

module.exports = { app, validateRegistration, signToken };
