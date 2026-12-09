const auth = [{ bearerAuth: [] }];
const idParam = (name) => [{ name, in: 'path', required: true, schema: { type: 'integer' } }];

module.exports = {
  openapi: '3.0.3',
  info: {
    title: 'Service CRM',
    version: '1.0.0',
    description: 'Fiches clients alimentées par l\'événement order.created (RabbitMQ, file crm.order-created) et tickets SAV liés à une commande.',
  },
  servers: [{ url: '/' }],
  security: auth,
  components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
  paths: {
    '/api/crm/me/recommendation': { get: { summary: 'Recommandation de réduction pour le client connecté (segment, % et code)', responses: { 200: { description: 'Ex. { segment: "Fidèle", discountPercent: 10, discountCode: "FIDELE10", message }' } } } },
    '/api/crm/customers': { get: { summary: 'Lister les fiches clients (admin)', responses: { 200: { description: 'Liste avec segment VIP / Fidèle / Nouveau' } } } },
    '/api/crm/customers/{userId}': { get: { summary: 'Fiche client détaillée (admin)', parameters: idParam('userId'), responses: { 200: { description: 'Fiche + commandes + tickets' } } } },
    '/api/crm/tickets': {
      get: { summary: 'Tickets (admin : tous ; client : les siens)', parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] } }], responses: { 200: { description: 'Liste' } } },
      post: {
        summary: 'Ouvrir un ticket SAV sur une de mes commandes',
        requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['orderId', 'subject'], properties: { orderId: { type: 'integer', example: 1 }, subject: { type: 'string', example: 'Colis abîmé' }, description: { type: 'string' } } } } } },
        responses: { 201: { description: 'Créé' }, 403: { description: 'Commande d\'un autre client' }, 404: { description: 'Commande inconnue' } },
      },
    },
    '/api/crm/tickets/{id}': {
      patch: {
        summary: 'Changer le statut d\'un ticket (admin)',
        parameters: idParam('id'),
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { status: { type: 'string', enum: ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] } } } } } },
        responses: { 200: { description: 'Modifié' } },
      },
    },
    '/health': { get: { summary: 'Santé', security: [], responses: { 200: { description: 'OK' } } } },
    '/metrics': { get: { summary: 'Métriques Prometheus', security: [], responses: { 200: { description: 'OK' } } } },
  },
};
