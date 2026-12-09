const auth = [{ bearerAuth: [] }];
const idParam = [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }];

module.exports = {
  openapi: '3.0.3',
  info: {
    title: 'Service Commandes',
    version: '1.0.0',
    description: 'Panier, commandes et paiement simulé. Publie order.created sur RabbitMQ (exchange shop.events). '
      + 'Carte de test acceptée : 4242424242424242 ; une carte finissant par 0000 est refusée.',
  },
  servers: [{ url: '/' }],
  security: auth,
  components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
  paths: {
    '/api/orders/cart': { get: { summary: 'Voir mon panier', responses: { 200: { description: 'Panier' } } } },
    '/api/orders/cart/items': {
      post: {
        summary: 'Ajouter un produit au panier',
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { productId: { type: 'integer', example: 1 }, quantity: { type: 'integer', example: 2 } } } } } },
        responses: { 201: { description: 'Ajouté' } },
      },
    },
    '/api/orders/cart/items/{productId}': {
      delete: { summary: 'Retirer du panier', parameters: [{ name: 'productId', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 204: { description: 'Retiré' } } },
    },
    '/api/orders': {
      get: { summary: 'Mes commandes (admin : ?all=true)', parameters: [{ name: 'all', in: 'query', schema: { type: 'boolean' } }], responses: { 200: { description: 'Liste' } } },
      post: { summary: 'Créer une commande à partir du panier (réduction de fidélité du CRM appliquée automatiquement : Fidèle -10 %, VIP -15 %)', responses: { 201: { description: 'Créée (statut PENDING) avec subtotal, discountPercent, discountCode, total' }, 400: { description: 'Panier vide' }, 409: { description: 'Stock insuffisant' } } },
    },
    '/api/orders/{id}': { get: { summary: 'Détail commande', parameters: idParam, responses: { 200: { description: 'Commande' } } } },
    '/api/orders/{id}/pay': {
      post: {
        summary: 'Payer une commande (simulation)',
        parameters: idParam,
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { cardNumber: { type: 'string', example: '4242424242424242' } } } } } },
        responses: { 200: { description: 'Payée' }, 402: { description: 'Refusée' } },
      },
    },
    '/health': { get: { summary: 'Santé', security: [], responses: { 200: { description: 'OK' } } } },
    '/metrics': { get: { summary: 'Métriques Prometheus', security: [], responses: { 200: { description: 'OK' } } } },
  },
};
