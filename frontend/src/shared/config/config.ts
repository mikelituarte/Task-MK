// Configuración del cliente (plan-frontend F2, tarea 2).
//
// El MVP no necesita ninguna variable `VITE_*` (D-30): la API comparte origen con la SPA en todos
// los entornos (proxy de Vite en desarrollo, nginx y Caddy en producción), así que `baseURL` es una
// constante. Solo se validan las variables que Vite define siempre.
import { z } from 'zod';

export const API_BASE_URL = '/api/v1';

const envSchema = z.object({
  MODE: z.string().min(1),
  DEV: z.boolean(),
  PROD: z.boolean(),
});

export interface AppConfig {
  readonly apiBaseUrl: string;
  readonly mode: string;
  readonly isDev: boolean;
}

export function parseConfig(env: unknown): AppConfig {
  const parsed = envSchema.parse(env);
  return Object.freeze({ apiBaseUrl: API_BASE_URL, mode: parsed.MODE, isDev: parsed.DEV });
}

export const appConfig: AppConfig = parseConfig(import.meta.env);
