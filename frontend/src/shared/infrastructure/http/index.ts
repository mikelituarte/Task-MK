// Cliente HTTP compartido (plan-frontend F2, tarea 3). Lo usan los adaptadores de
// `modules/*/infrastructure` y `app/providers`, que registra la reacción a «sesión terminada».
import { createHttpClient } from './httpClient';

export const httpClient = createHttpClient();

export { parseContract } from './contract';
export { contractError, parseRetryAfter, toAppError } from './errorMapper';
export { createHttpClient, CSRF_HEADER, REFRESH_LOCK_NAME } from './httpClient';
export type { HttpClient, HttpClientOptions, RefreshLockManager } from './httpClient';
export type { SessionEndedHandler } from './sessionEvents';
export { SESSION_STORAGE_KEY, useSessionStore } from './sessionStore';
export type { SessionFlag } from './sessionStore';
