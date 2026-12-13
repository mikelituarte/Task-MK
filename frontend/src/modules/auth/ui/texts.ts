// Textos del módulo auth (plan-frontend §3.6).
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const authTexts = {
  fields: {
    email: 'Email',
    password: 'Contraseña',
    name: 'Nombre',
    newPassword: 'Contraseña nueva',
    currentPassword: 'Contraseña actual',
  },
  validation: {
    emailRequired: 'Escribe tu email.',
    emailInvalid: 'Escribe un email válido.',
    passwordRequired: 'Escribe tu contraseña.',
    passwordTooLong: 'La contraseña no puede tener más de 128 caracteres.',
    newPasswordTooShort: 'La contraseña debe tener al menos 15 caracteres.',
    newPasswordTooLong: 'La contraseña no puede tener más de 128 caracteres.',
    nameTooShort: 'El nombre debe tener al menos 2 caracteres.',
    nameTooLong: 'El nombre no puede tener más de 80 caracteres.',
  },
  passwordHint: 'Entre 15 y 128 caracteres. Una frase larga es más fácil de recordar y más segura.',
  errors: {
    // Espera del límite de tasa o del retardo por cuenta (D-40).
    rateLimited: (seconds: number) => {
      const wait =
        seconds < 60 ? plural(seconds, 'segundo', 'segundos') : plural(Math.ceil(seconds / 60), 'minuto', 'minutos');
      return `Demasiados intentos. Espera ${wait} y vuelve a intentarlo.`;
    },
    rateLimitedNoDelay: 'Demasiados intentos. Espera un momento y vuelve a intentarlo.',
    invalidCurrentPassword: 'La contraseña actual no es correcta.',
    lastOwner:
      'Eres el único propietario de al menos un proyecto. Transfiere la propiedad a otro miembro antes de darte de baja.',
  },
  invalidLink: {
    title: 'Enlace no válido',
    description:
      'Este enlace no es válido, ha caducado o ya se ha usado. Si has recargado la página, vuelve a abrir el enlace original o pide otro al administrador.',
    goToLogin: 'Ir a iniciar sesión',
  },
  login: {
    title: 'Iniciar sesión',
    submit: 'Entrar',
    submitting: 'Entrando…',
    // Mensaje único: no distingue usuario inexistente, bloqueado ni contraseña errónea.
    invalidCredentials: 'El email o la contraseña no son correctos.',
    forgotPassword: '¿Has olvidado la contraseña? Pide un enlace de recuperación al administrador.',
  },
  register: {
    title: 'Crear cuenta',
    description: 'Completa tus datos para activar la cuenta de la invitación.',
    submit: 'Crear cuenta',
    submitting: 'Creando cuenta…',
    success: 'Cuenta creada. Ya has iniciado sesión.',
    alreadyRegistered: 'Ya existe una cuenta con este email. Inicia sesión con ella.',
    goToLogin: 'Iniciar sesión',
  },
  resetPassword: {
    title: 'Nueva contraseña',
    description: 'Elige una contraseña nueva. Se cerrarán todas tus sesiones abiertas.',
    submit: 'Guardar contraseña',
    submitting: 'Guardando…',
    success: 'Contraseña cambiada. Inicia sesión con la nueva.',
  },
  account: {
    title: 'Cuenta',
    profile: 'Tus datos',
    changePassword: {
      title: 'Cambiar la contraseña',
      description: 'Tus otras sesiones se cerrarán; esta seguirá abierta.',
      submit: 'Cambiar contraseña',
      submitting: 'Cambiando…',
      success: 'Contraseña cambiada.',
    },
    revokeAll: {
      title: 'Cerrar todas las sesiones',
      description: 'Cierra la sesión en todos tus dispositivos, también en este.',
      submit: 'Cerrar todas las sesiones',
      confirmTitle: '¿Cerrar todas las sesiones?',
      confirmDescription: 'Tendrás que volver a iniciar sesión en todos tus dispositivos.',
      confirm: 'Cerrar todas',
    },
    deleteAccount: {
      title: 'Darse de baja',
      description:
        'Borra tu cuenta. Tus tareas y comentarios se conservan como de un usuario anónimo. No se puede deshacer.',
      submit: 'Darme de baja',
      confirmTitle: '¿Darte de baja definitivamente?',
      confirmDescription: 'Se borrará tu cuenta y se cerrarán todas tus sesiones. No se puede deshacer.',
      confirm: 'Darme de baja',
    },
    cancel: 'Cancelar',
  },
  logout: 'Cerrar sesión',
} as const;
