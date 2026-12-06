const auth = { bearerAuth: [] };
const credentials = {
  type: 'object',
  required: ['email', 'password'],
  properties: { email: { type: 'string', example: 'alice@example.com' }, password: { type: 'string', example: 'secret123' } },
};

module.exports = {
  openapi: '3.0.3',
  info: { title: 'Service Utilisateurs', version: '1.0.0', description: 'Inscription, connexion et JWT' },
  servers: [{ url: '/' }],
  components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
  paths: {
    '/api/users/register': {
      post: {
        summary: 'Créer un compte',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { ...credentials, required: ['email', 'password', 'name'], properties: { ...credentials.properties, name: { type: 'string', example: 'Alice' } } },
            },
          },
        },
        responses: { 201: { description: 'Compte créé, renvoie le token' }, 400: { description: 'Données invalides' }, 409: { description: 'Email déjà utilisé' } },
      },
    },
    '/api/users/login': {
      post: {
        summary: 'Se connecter',
        requestBody: { required: true, content: { 'application/json': { schema: credentials } } },
        responses: { 200: { description: 'Renvoie le token JWT' }, 401: { description: 'Identifiants incorrects' } },
      },
    },
    '/api/users/me': {
      get: { summary: 'Profil courant', security: [auth], responses: { 200: { description: 'Profil' }, 401: { description: 'Non authentifié' } } },
    },
    '/health': { get: { summary: 'Santé du service', responses: { 200: { description: 'OK' } } } },
    '/metrics': { get: { summary: 'Métriques Prometheus', responses: { 200: { description: 'Métriques' } } } },
  },
};
