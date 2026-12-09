/**
 * Retardo por cuenta (plan-backend F3, tarea 10; D-28): desde 5 fallos consecutivos,
 * 1, 2, 4, 8 y 15 minutos, sin bloqueo permanente.
 */
export const LOGIN_FAILURES_BEFORE_DELAY = 5;
export const LOGIN_DELAYS_MINUTES = [1, 2, 4, 8, 15] as const;
/** El registro de fallos caduca 24 horas después del último. */
export const LOGIN_ATTEMPTS_TTL_SECONDS = 24 * 60 * 60;

/** Retardo en segundos tras `failures` fallos consecutivos; 0 si aún no hay retardo. */
export const loginDelaySeconds = (failures: number): number => {
  if (failures < LOGIN_FAILURES_BEFORE_DELAY) {
    return 0;
  }
  const step = Math.min(failures - LOGIN_FAILURES_BEFORE_DELAY, LOGIN_DELAYS_MINUTES.length - 1);
  return (LOGIN_DELAYS_MINUTES[step] ?? 15) * 60;
};
