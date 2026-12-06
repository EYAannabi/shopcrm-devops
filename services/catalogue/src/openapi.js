const auth = [{ bearerAuth: [] }];
const product = {
  type: 'object',
  properties: {
    name: { type: 'string', example: 'Tapis de souris' },
    description: { type: 'string', example: 'XXL' },
    category: { type: 'string', example: 'Informatique' },
    price: { type: 'number', example: 19.9 },
    stock: { type: 'integer', example: 50 },
  },
};
const idParam = [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }];

module.exports = {
  openapi: '3.0.3',
  info: { title: 'Service Catalogue', version: '1.0.0', description: 'CRUD produits et gestion du stock' },
  servers: [{ url: '/' }],
  components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
  paths: {
    '/api/catalog/products': {
      get: { summary: 'Lister les produits', responses: { 200: { description: 'Liste' } } },
      post: {
        summary: 'Créer un produit (admin)',
        security: auth,
        requestBody: { required: true, content: { 'application/json': { schema: { ...product, required: ['name', 'price', 'stock'] } } } },
        responses: { 201: { description: 'Créé' }, 400: { description: 'Invalide' }, 403: { description: 'Admin requis' } },
      },
    },
    '/api/catalog/products/{id}': {
      get: { summary: 'Détail produit', parameters: idParam, responses: { 200: { description: 'Produit' }, 404: { description: 'Introuvable' } } },
      put: {
        summary: 'Modifier un produit / son stock (admin)',
        security: auth,
        parameters: idParam,
        requestBody: { content: { 'application/json': { schema: product } } },
        responses: { 200: { description: 'Modifié' } },
      },
      delete: { summary: 'Supprimer (admin)', security: auth, parameters: idParam, responses: { 204: { description: 'Supprimé' } } },
    },
    '/api/catalog/reserve': {
      post: {
        summary: 'Réserver du stock (utilisé par le service commandes)',
        security: auth,
        requestBody: {
          content: {
            'application/json': {
              schema: { type: 'object', properties: { items: { type: 'array', items: { type: 'object', properties: { productId: { type: 'integer' }, quantity: { type: 'integer' } } } } } },
            },
          },
        },
        responses: { 200: { description: 'Réservé, renvoie les prix' }, 409: { description: 'Stock insuffisant' } },
      },
    },
    '/health': { get: { summary: 'Santé', responses: { 200: { description: 'OK' } } } },
    '/metrics': { get: { summary: 'Métriques Prometheus', responses: { 200: { description: 'OK' } } } },
  },
};
