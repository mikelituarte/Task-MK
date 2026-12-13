// Fixture común de los specs (plan-frontend §6.3): recoge las violaciones de CSP de cada página y
// hace fallar el test si hay alguna (REQ-C06, D-28). Todos los specs importan `test` de aquí.
//
// Dos fuentes, por si una no informa de todo:
// - los mensajes de consola de Chromium («Refused to … Content Security Policy …»);
// - los eventos `securitypolicyviolation`, que un script de arranque reenvía a la consola con un
//   prefijo. Playwright lo inyecta por CDP: no es un script inline y la CSP no se relaja.
import { expect, test as base } from '@playwright/test';

const VIOLATION_PREFIX = '[csp-violation]';
const CONSOLE_CSP = /Content Security Policy/iu;

interface CspFixtures {
  cspViolations: string[];
}

export const test = base.extend<CspFixtures>({
  cspViolations: [
    async ({ page }, use) => {
      const violations: string[] = [];
      await page.addInitScript((prefix) => {
        document.addEventListener('securitypolicyviolation', (event) => {
          console.error(
            `${prefix} ${event.effectiveDirective} blocked=${event.blockedURI || 'inline'} source=${event.sourceFile}:${event.lineNumber}`,
          );
        });
      }, VIOLATION_PREFIX);
      page.on('console', (message) => {
        const text = message.text();
        if (text.startsWith(VIOLATION_PREFIX) || CONSOLE_CSP.test(text)) {
          violations.push(text);
        }
      });
      await use(violations);
      expect(violations, 'violaciones de CSP en la consola (REQ-C06)').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
