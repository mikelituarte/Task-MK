// Textos compartidos de la interfaz (plan-frontend §3.6).
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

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
  // Errores de formulario comunes a todos los módulos (`shared/ui/form/formErrors.ts`).
  form: {
    // Espera del límite de tasa o del retardo por cuenta (D-40).
    rateLimited: (seconds: number) => {
      const wait =
        seconds < 60 ? plural(seconds, 'segundo', 'segundos') : plural(Math.ceil(seconds / 60), 'minuto', 'minutos');
      return `Demasiados intentos. Espera ${wait} y vuelve a intentarlo.`;
    },
    rateLimitedNoDelay: 'Demasiados intentos. Espera un momento y vuelve a intentarlo.',
  },
  theme: {
    label: 'Tema',
    light: 'Claro',
    dark: 'Oscuro',
    system: 'Sistema',
  },
  states: {
    loading: 'Cargando…',
    emptyTitle: 'No hay nada que mostrar',
    errorTitle: 'Algo ha fallado',
    unexpectedError: 'Se ha producido un error inesperado.',
    retry: 'Reintentar',
    requestId: 'Código de referencia',
  },
  pagination: {
    label: 'Paginación',
    previous: 'Anterior',
    next: 'Siguiente',
    pageOf: (page: number, totalPages: number) => `Página ${page} de ${totalPages}`,
  },
  navigation: {
    main: 'Navegación principal',
    projects: 'Proyectos',
    invitations: 'Invitaciones',
    pendingInvitations: (n: number) => plural(n, 'invitación pendiente', 'invitaciones pendientes'),
    account: 'Cuenta',
    logout: 'Cerrar sesión',
  },
  pages: {
    notFoundTitle: 'Página no encontrada',
    notFoundDescription: 'La dirección no existe o ya no está disponible.',
    goHome: 'Ir al inicio',
    chunkErrorTitle: 'Hay una versión nueva de la aplicación',
    chunkErrorDescription: 'No se ha podido cargar esta parte de la aplicación. Recarga la página para continuar.',
    reload: 'Recargar',
  },
} as const;
