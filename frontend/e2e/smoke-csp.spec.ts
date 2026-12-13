// Humo de CSP (plan-frontend F4, tarea 9; §6.3; REQ-C06, D-28): `/login`, selector de tema (Radix,
// con bloqueo de scroll) y un toast (sonner) tras un login fallido, sin violaciones de CSP.
//
// No consume la invitación de E2E_INVITE_URL (es para `critical-flow`, F8): el login fallido usa un
// email que no existe y una credencial fija de test.
import { expect, test } from './fixtures/test';

const UNKNOWN_EMAIL = 'smoke-csp-sin-cuenta@example.com';
const WRONG_CREDENTIAL = 'credencial-erronea-del-humo-csp';
const GENERIC_LOGIN_ERROR = 'El email o la contraseña no son correctos.';
const RATE_LIMITED = /Demasiados intentos/u;

test('smoke-csp: login, selector de tema y toast sin violaciones de CSP', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { level: 1, name: 'Iniciar sesión' })).toBeVisible();

  // Selector de tema: menú de Radix, modal, con el sustituto CSSOM de react-remove-scroll-bar.
  await page.getByRole('button', { name: /^Tema:/u }).click();
  await page.getByRole('menuitemradio', { name: 'Oscuro' }).click();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/u);
  await page.getByRole('button', { name: /^Tema:/u }).click();
  await page.getByRole('menuitemradio', { name: 'Claro' }).click();
  await expect(page.locator('html')).not.toHaveClass(/\bdark\b/u);

  // Login fallido → toast de sonner (sus estilos llegan como CSS del build, no como <style>).
  await page.getByLabel('Email').fill(UNKNOWN_EMAIL);
  await page.getByLabel('Contraseña').fill(WRONG_CREDENTIAL);
  await page.getByRole('button', { name: 'Entrar' }).click();

  const toast = page.locator('[data-sonner-toast]');
  await expect(toast).toBeVisible();
  // Si una ejecución anterior agotó el límite por IP, el aviso es el de espera: también es un toast.
  await expect(toast).toHaveText(new RegExp(`${GENERIC_LOGIN_ERROR}|${RATE_LIMITED.source}`, 'u'));
  // Los estilos de sonner están aplicados: el contenedor es fijo, no un elemento sin estilo.
  await expect(page.locator('[data-sonner-toaster]')).toHaveCSS('position', 'fixed');
});
