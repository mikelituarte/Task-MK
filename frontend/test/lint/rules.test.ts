// @vitest-environment node
import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { beforeAll, describe, expect, it } from 'vitest';

// Comprueba las reglas de ESLint de F0 (plan-frontend §3.4 y seguridad) sobre código de ejemplo,
// sin crear ficheros: ESLint analiza el texto como si estuviera en `filePath`.
const cwd = fileURLToPath(new URL('../../', import.meta.url));
const eslint = new ESLint({
  cwd,
  // Los ficheros virtuales no pertenecen al proyecto de TypeScript: sin reglas con tipos.
  overrideConfig: [tseslint.configs.disableTypeChecked],
});

const lint = async (filePath: string, code: string): Promise<string[]> => {
  const [result] = await eslint.lintText(code, { filePath: `${cwd}${filePath}` });
  return (result?.messages ?? []).map((message) => message.ruleId ?? 'fatal');
};

// La primera llamada carga la configuración, los plugins y el parser de TypeScript. En paralelo
// con el build de test/build puede pasar de los 5 s por test: se hace aquí, con margen.
beforeAll(async () => {
  await lint('src/shared/lib/warmup.ts', 'export {};\n');
}, 60_000);

describe('reglas de dependencia (§3.4)', () => {
  it('application no puede importar Axios', async () => {
    const rules = await lint(
      'src/modules/tasks/application/useTasks.ts',
      "import axios from 'axios';\nexport const x = axios;\n",
    );
    expect(rules).toContain('no-restricted-imports');
  });

  it('infrastructure sí puede importar Axios', async () => {
    const rules = await lint(
      'src/modules/tasks/infrastructure/AxiosTaskRepository.ts',
      "import axios from 'axios';\nexport const x = axios;\n",
    );
    expect(rules).toEqual([]);
  });

  it('domain no importa paquetes', async () => {
    const rules = await lint(
      'src/modules/tasks/domain/Task.ts',
      "import { useState } from 'react';\nexport const x = useState;\n",
    );
    expect(rules).toContain('boundaries/dependencies');
  });

  it('shared no puede importar modules', async () => {
    const rules = await lint(
      'src/shared/lib/x.ts',
      "import * as tasks from '@/modules/tasks';\nexport const x = tasks;\n",
    );
    expect(rules).toContain('boundaries/dependencies');
  });

  it('el cliente HTTP de shared no puede importar modules ni el punto de entrada', async () => {
    const rules = await lint(
      'src/shared/infrastructure/http/x.ts',
      "import * as auth from '@/modules/auth';\nimport '@/main';\nexport const x = auth;\n",
    );
    expect(rules.filter((rule) => rule === 'boundaries/dependencies')).toHaveLength(2);
  });

  it('el cliente HTTP de shared sí puede usar Axios y otras partes de shared', async () => {
    const rules = await lint(
      'src/shared/infrastructure/http/x.ts',
      "import axios from 'axios';\nimport { API_BASE_URL } from '@/shared/config';\nimport { AppError } from '@/shared/domain';\nexport const x = [axios, API_BASE_URL, AppError];\n",
    );
    expect(rules).toEqual([]);
  });

  it('shared/domain no importa paquetes', async () => {
    const rules = await lint('src/shared/domain/x.ts', "import { z } from 'zod';\nexport const x = z;\n");
    expect(rules).toContain('boundaries/dependencies');
  });

  it('ui puede importar shared/ui y el index.ts de otro módulo', async () => {
    const inner = await lint(
      'src/modules/tasks/ui/x.ts',
      "import { sharedTexts } from '@/shared/ui/texts';\nimport * as a from '@/modules/auth/index';\nexport const x = [sharedTexts, a];\n",
    );
    expect(inner).toEqual([]);
  });

  it('domain no importa otros módulos', async () => {
    const rules = await lint(
      'src/modules/tasks/domain/Task.ts',
      "import * as auth from '@/modules/auth';\nexport const x = auth;\n",
    );
    expect(rules).toContain('boundaries/dependencies');
  });

  it('shared no puede importar app (la reacción a «sesión terminada» la registra app)', async () => {
    const rules = await lint(
      'src/shared/ui/x.ts',
      "import { AppProviders } from '@/app/providers/AppProviders';\nexport const x = AppProviders;\n",
    );
    expect(rules).toContain('boundaries/dependencies');
  });

  it('solo app/router importa páginas de un módulo (D-35)', async () => {
    const page = "export const x = () => import('@/modules/tasks/ui/pages/tasksPages');\n";
    expect(await lint('src/app/router/x.ts', page)).toEqual([]);
    expect(await lint('src/app/layouts/x.ts', page)).toContain('boundaries/dependencies');
    expect(await lint('src/modules/projects/ui/x.ts', page)).toContain('boundaries/dependencies');
  });
});

describe('reglas de seguridad (F0, tarea 5)', () => {
  it('prohíbe dangerouslySetInnerHTML', async () => {
    const rules = await lint(
      'src/shared/ui/Html.tsx',
      'export function Html({ h }: { h: string }) {\n  return <div dangerouslySetInnerHTML={{ __html: h }} />;\n}\n',
    );
    expect(rules).toContain('no-restricted-syntax');
  });

  it('prohíbe document.cookie', async () => {
    const rules = await lint('src/shared/lib/x.ts', 'export const c = document.cookie;\n');
    expect(rules).toEqual(expect.arrayContaining(['no-restricted-properties', 'no-restricted-syntax']));
  });

  it('prohíbe innerHTML, outerHTML, insertAdjacentHTML y document.write', async () => {
    const rules = await lint(
      'src/shared/lib/x.ts',
      "export function f(el: HTMLElement): void {\n  el.innerHTML = 'a';\n  el.outerHTML = 'a';\n  el.insertAdjacentHTML('beforeend', 'a');\n  document.write('a');\n}\n",
    );
    expect(rules.filter((rule) => rule === 'no-restricted-syntax')).toHaveLength(4);
  });

  it('prohíbe URL javascript:', async () => {
    const rules = await lint('src/shared/lib/x.ts', "export const u = 'javascript:alert(1)';\n");
    expect(rules).toContain('no-restricted-syntax');
  });

  it('prohíbe localStorage y sessionStorage directos', async () => {
    const rules = await lint(
      'src/shared/lib/x.ts',
      "localStorage.setItem('a', 'b');\nwindow.sessionStorage.clear();\nexport {};\n",
    );
    expect(rules).toEqual(expect.arrayContaining(['no-restricted-globals', 'no-restricted-properties']));
  });

  it('prohíbe any explícito, console y export default', async () => {
    const rules = await lint('src/shared/lib/x.ts', 'export const a: any = 1;\nconsole.log(a);\nexport default a;\n');
    expect(rules).toEqual(
      expect.arrayContaining(['@typescript-eslint/no-explicit-any', 'no-console', 'no-restricted-syntax']),
    );
  });
});
