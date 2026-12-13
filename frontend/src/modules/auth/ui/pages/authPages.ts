// Páginas del módulo auth. Solo las importa `app/router`, con carga diferida (D-35): todas van en
// el mismo chunk del módulo. `modules/auth/index.ts` no las exporta.
export { AccountPage } from './AccountPage';
export { LoginPage } from './LoginPage';
export { RegisterPage } from './RegisterPage';
export { ResetPasswordPage } from './ResetPasswordPage';
