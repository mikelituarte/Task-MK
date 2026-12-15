import express, { Router, type RequestHandler } from 'express';

import type { SpecificRateLimit } from '#src/shared/infrastructure/http/middlewares/rateLimit.js';
import { validate, type RequestSchemas } from '#src/shared/infrastructure/http/middlewares/validate.js';

/**
 * Manifiesto de rutas (D-43). Cada módulo declara sus rutas en una tabla y el router se
 * construye desde ella, de modo que la matriz de autorización y el recorrido de REQ-Z02
 * parten de la misma fuente.
 */

export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

/** `none`: ruta pública. `session`: exige sesión (401 sin ella). */
export type AuthRequirement = 'none' | 'session';

/** Leyenda de CSRF de plan-backend §8.1. */
export type CsrfRequirement = 'none' | 'session' | 'anonymous' | 'family' | 'conditional';

/**
 * `none`: fuera de todo límite; solo los health checks (D-45). Se montan antes del límite general.
 * `general`: solo el límite general. El resto: además, un límite específico.
 */
export type RateLimitPolicy = 'none' | 'general' | SpecificRateLimit;

/** Estado esperado por columna de la matriz de autorización (plan-backend §7). */
export interface MatrixRow {
  anonymous: number;
  /** Cualquier usuario autenticado, en rutas sin escenario de proyecto (`auth`, `GET /invitations`). */
  user?: number;
  /** Usuario con una invitación vigente a la ruta (aceptar y rechazar); `user` es otro usuario. */
  invitee?: number;
  outsider?: number;
  member?: number;
  /** `owner` único del proyecto. */
  owner?: number;
  /** `owner` de un proyecto con otro `owner` (abandonar sin ser el último). */
  coOwner?: number;
  author?: number;
}

export interface RouteDefinition {
  method: HttpMethod;
  /** Ruta completa, por ejemplo `/api/v1/projects/:projectId`. */
  path: string;
  auth: AuthRequirement;
  csrf: CsrfRequirement;
  rateLimit: RateLimitPolicy;
  matrix: MatrixRow;
  /** Si la ruta recibe un body JSON (límite de 100 KB). */
  jsonBody?: boolean;
  schemas?: RequestSchemas;
  handler: RequestHandler;
}

export interface RouteModule {
  name: string;
  routes: readonly RouteDefinition[];
}

/** Middlewares que aportan los módulos de sesión (F3 y siguientes). */
export interface RouteGuards {
  authenticate?: RequestHandler;
  csrf?: Partial<Record<Exclude<CsrfRequirement, 'none'>, RequestHandler>>;
  /** Un límite puede ser una cadena de middlewares (por ejemplo, resolver la clave y limitar). */
  limiters?: Partial<Record<SpecificRateLimit, RequestHandler | readonly RequestHandler[]>>;
}

export const JSON_BODY_LIMIT = '100kb';

const jsonBody = express.json({ limit: JSON_BODY_LIMIT, type: 'application/json', strict: true });

const describe = (route: RouteDefinition): string => `${route.method.toUpperCase()} ${route.path}`;

/**
 * Cadena por ruta (plan-backend §3.7):
 * - con sesión: autenticación → CSRF → límite específico → `express.json` → validación → controller;
 * - sin sesión (login, register, refresh…): límite específico → CSRF → … El límite va primero
 *   (F3, tarea 9): así cuentan también los intentos sin token CSRF válido.
 * Si una ruta pide un guard que no existe, falla al construir: nunca se monta una ruta sin su
 * protección.
 */
const chainFor = (route: RouteDefinition, guards: RouteGuards): RequestHandler[] => {
  const chain: RequestHandler[] = [];
  const limiter = limiterFor(route, guards);
  const csrf = csrfFor(route, guards);
  if (route.auth === 'session') {
    if (guards.authenticate === undefined) {
      throw new Error(`${describe(route)}: falta el guard de autenticación`);
    }
    chain.push(guards.authenticate, ...csrf, ...limiter);
  } else {
    chain.push(...limiter, ...csrf);
  }
  if (route.jsonBody === true) {
    chain.push(jsonBody);
  }
  if (route.schemas !== undefined) {
    chain.push(validate(route.schemas));
  }
  chain.push(route.handler);
  return chain;
};

const csrfFor = (route: RouteDefinition, guards: RouteGuards): RequestHandler[] => {
  if (route.csrf === 'none') {
    return [];
  }
  const csrf = guards.csrf?.[route.csrf];
  if (csrf === undefined) {
    throw new Error(`${describe(route)}: falta el guard de CSRF "${route.csrf}"`);
  }
  return [csrf];
};

const limiterFor = (route: RouteDefinition, guards: RouteGuards): RequestHandler[] => {
  if (route.rateLimit === 'none' || route.rateLimit === 'general') {
    return [];
  }
  const limiter = guards.limiters?.[route.rateLimit];
  if (limiter === undefined) {
    throw new Error(`${describe(route)}: falta el límite "${route.rateLimit}"`);
  }
  return typeof limiter === 'function' ? [limiter] : [...limiter];
};

/** Construye un router con las rutas de los módulos que cumplen `include`. */
export const buildRouter = (
  modules: readonly RouteModule[],
  guards: RouteGuards,
  include: (route: RouteDefinition) => boolean,
): Router => {
  const router = Router();
  const seen = new Set<string>();
  for (const module of modules) {
    for (const route of module.routes) {
      const key = describe(route);
      if (seen.has(key)) {
        throw new Error(`${key}: ruta duplicada en el manifiesto`);
      }
      seen.add(key);
      if (include(route)) {
        router[route.method](route.path, ...chainFor(route, guards));
      }
    }
  }
  return router;
};

/** Todas las rutas del manifiesto, para la matriz y REQ-Z02. */
export const listRoutes = (modules: readonly RouteModule[]): RouteDefinition[] =>
  modules.flatMap((module) => module.routes);
