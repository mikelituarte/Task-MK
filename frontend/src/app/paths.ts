// Rutas que comparten los providers y el router de `app`.
export const LOGIN_PATH = '/login';
export const HOME_PATH = '/projects';

// Rutas solo sin sesión. Un enlace con token (`/register`, `/reset-password`) no se abandona si
// un `hasSession` antiguo resulta no tener sesión: se perdería el token del fragmento.
export const PUBLIC_ONLY_PATHS: readonly string[] = [LOGIN_PATH, '/register', '/reset-password'];
