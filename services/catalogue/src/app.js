const express = require('express');
const db = require('./db');
const { requireAuth, requireAdmin } = require('./auth');
const { createApp, finalize, HttpError, asyncHandler } = require('./common');
const openapi = require('./openapi');

const toProduct = (r) => ({
  id: r.id,
  name: r.name,
  description: r.description,
  category: r.category,
  price: Number(r.price),
  stock: r.stock,
  updatedAt: r.updated_at,
});

const isPositiveInt = (v) => Number.isInteger(v) && v > 0;

// Validation d'un produit ; partial=true pour les mises à jour
function validateProduct(body = {}, partial = false) {
  const { name, price, stock } = body;
  if (!partial || name !== undefined) {
    if (!name || !String(name).trim()) return 'Le nom est obligatoire';
  }
  if (!partial || price !== undefined) {
    if (typeof price !== 'number' || !(price >= 0)) return 'Le prix doit être un nombre positif';
  }
  if (!partial || stock !== undefined) {
    if (!Number.isInteger(stock) || stock < 0) return 'Le stock doit être un entier positif';
  }
  return null;
}

const app = createApp({ docsPath: '/api/catalog/docs', openapi });
const router = express.Router();

router.get('/products', asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM products ORDER BY id');
  res.json(rows.map(toProduct));
}));

router.get('/products/:id', asyncHandler(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM products WHERE id = $1', [Number(req.params.id) || 0]);
  if (!rows[0]) throw new HttpError(404, 'Produit introuvable');
  res.json(toProduct(rows[0]));
}));

router.post('/products', requireAdmin, asyncHandler(async (req, res) => {
  const error = validateProduct(req.body);
  if (error) throw new HttpError(400, error);
  const { name, description = '', category = 'Divers', price, stock } = req.body;
  const { rows } = await db.query(
    'INSERT INTO products (name, description, category, price, stock) VALUES ($1, $2, $3, $4, $5) RETURNING *',
    [name.trim(), description, category, price, stock],
  );
  res.status(201).json(toProduct(rows[0]));
}));

router.put('/products/:id', requireAdmin, asyncHandler(async (req, res) => {
  const error = validateProduct(req.body, true);
  if (error) throw new HttpError(400, error);
  const { name, description, category, price, stock } = req.body;
  const { rows } = await db.query(
    `UPDATE products SET
       name = COALESCE($2, name), description = COALESCE($3, description), category = COALESCE($4, category),
       price = COALESCE($5, price), stock = COALESCE($6, stock), updated_at = now()
     WHERE id = $1 RETURNING *`,
    [Number(req.params.id) || 0, name ?? null, description ?? null, category ?? null, price ?? null, stock ?? null],
  );
  if (!rows[0]) throw new HttpError(404, 'Produit introuvable');
  res.json(toProduct(rows[0]));
}));

router.delete('/products/:id', requireAdmin, asyncHandler(async (req, res) => {
  const { rowCount } = await db.query('DELETE FROM products WHERE id = $1', [Number(req.params.id) || 0]);
  if (!rowCount) throw new HttpError(404, 'Produit introuvable');
  res.status(204).end();
}));

// Réservation de stock atomique (appelée par le service commandes) : tout ou rien
router.post('/reserve', requireAuth, asyncHandler(async (req, res) => {
  const items = req.body && req.body.items;
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'Liste d\'articles vide');
  if (!items.every((i) => isPositiveInt(i.productId) && isPositiveInt(i.quantity))) {
    throw new HttpError(400, 'productId et quantity doivent être des entiers positifs');
  }
  const reserved = await db.withTransaction(async (client) => {
    const out = [];
    for (const { productId, quantity } of items) {
      const { rows } = await client.query(
        `UPDATE products SET stock = stock - $2, updated_at = now()
         WHERE id = $1 AND stock >= $2 RETURNING id, name, price`,
        [productId, quantity],
      );
      if (!rows[0]) throw new HttpError(409, `Stock insuffisant ou produit introuvable (id ${productId})`);
      out.push({ productId, name: rows[0].name, unitPrice: Number(rows[0].price), quantity });
    }
    return out;
  });
  res.json({ items: reserved });
}));

app.use('/api/catalog', router);
finalize(app);

module.exports = { app, validateProduct };
