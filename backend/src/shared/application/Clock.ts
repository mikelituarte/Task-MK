/** Reloj inyectable: los tests controlan el tiempo sin dormir (plan-backend §7). */
export interface Clock {
  now(): Date;
}
