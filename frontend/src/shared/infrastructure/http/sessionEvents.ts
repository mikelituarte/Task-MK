// Punto de registro de la reacción a «sesión terminada» (plan-frontend §3.4, D-06).
//
// `shared` no puede importar de `app` ni de `modules`: `app/providers` registra aquí la reacción
// (limpiar la caché de React Query, resetear stores y redirigir a `/login`).

export type SessionEndedHandler = () => void;

export interface SessionEvents {
  // Registra una reacción. Devuelve la función que la retira.
  onSessionEnded(handler: SessionEndedHandler): () => void;
  emitSessionEnded(): void;
}

export function createSessionEvents(): SessionEvents {
  const handlers = new Set<SessionEndedHandler>();
  return {
    onSessionEnded(handler) {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
    emitSessionEnded() {
      for (const handler of [...handlers]) {
        try {
          handler();
        } catch (error) {
          // Un fallo en una reacción no impide las demás; se relanza fuera para que no se pierda.
          queueMicrotask(() => {
            throw error;
          });
        }
      }
    },
  };
}
