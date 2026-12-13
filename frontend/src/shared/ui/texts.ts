// Textos compartidos de la interfaz (plan-frontend §3.6).
export const sharedTexts = {
  appName: 'Task-MK',
  // Mensaje por defecto de cada tipo de AppError, cuando el backend no envía uno propio.
  errors: {
    network: 'No se ha podido conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.',
    unauthorized: 'Tu sesión no es válida. Vuelve a iniciar sesión.',
    forbidden: 'No tienes permiso para realizar esta acción.',
    csrf: 'No se ha podido verificar la petición. Recarga la página e inténtalo de nuevo.',
    notFound: 'No se ha encontrado lo que buscas.',
    conflict: 'Ya existe un elemento con esos datos.',
    validation: 'Revisa los datos introducidos.',
    business: 'No se puede realizar la operación.',
    rateLimited: 'Demasiadas peticiones. Espera un momento e inténtalo de nuevo.',
    server: 'El servidor no está disponible en este momento. Inténtalo de nuevo más tarde.',
    contract: 'Se ha recibido una respuesta inesperada del servidor.',
  },
} as const;
