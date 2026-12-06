import type { HealthCheck } from '#src/shared/infrastructure/database/database.js';
import type { RouteModule } from '#src/shared/infrastructure/http/routes/manifest.js';

/**
 * Health checks (plan-backend §8.7). Fuera de todo límite de tasa (D-45).
 * - `/health`: interno (HEALTHCHECK de Docker y Compose); incluye `db`.
 * - `/api/v1/health`: público (deploy.yml, sonda externa); nunca incluye `db`.
 */
export const createHealthModule = (health: HealthCheck): RouteModule => ({
  name: 'health',
  routes: [
    {
      method: 'get',
      path: '/health',
      auth: 'none',
      csrf: 'none',
      rateLimit: 'none',
      matrix: { anonymous: 200 },
      handler: async (_req, res) => {
        const up = await health.ping();
        res.status(up ? 200 : 503).json(up ? { status: 'ok', db: 'up' } : { status: 'error', db: 'down' });
      },
    },
    {
      method: 'get',
      path: '/api/v1/health',
      auth: 'none',
      csrf: 'none',
      rateLimit: 'none',
      matrix: { anonymous: 200 },
      handler: async (_req, res) => {
        const up = await health.ping();
        res.status(up ? 200 : 503).json({ status: up ? 'ok' : 'error' });
      },
    },
  ],
});
