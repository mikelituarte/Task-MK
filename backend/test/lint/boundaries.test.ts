import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

// Comprueba las reglas de dependencia de plan-backend §3.3 sobre código de ejemplo,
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

// La primera llamada carga la configuración completa de ESLint: bajo la carga de `make check` supera 5 s.
describe('reglas de dependencia (plan-backend §3.3)', { timeout: 30_000 }, () => {
  it('domain no puede importar mongodb', async () => {
    const rules = await lint(
      'src/modules/tasks/domain/Task.ts',
      "import { ObjectId } from 'mongodb';\nexport const id = ObjectId;\n",
    );
    expect(rules).toContain('boundaries/dependencies');
  });

  it('application no puede importar express ni módulos de Node', async () => {
    const rules = await lint(
      'src/modules/tasks/application/CreateTask.ts',
      "import express from 'express';\nimport { randomUUID } from 'node:crypto';\nexport const x = [express, randomUUID];\n",
    );
    expect(rules.filter((rule) => rule === 'boundaries/dependencies')).toHaveLength(2);
  });

  it('shared/infrastructure puede importar paquetes', async () => {
    const rules = await lint(
      'src/shared/infrastructure/database/client.ts',
      "import { MongoClient } from 'mongodb';\nexport const client = MongoClient;\n",
    );
    expect(rules).toEqual([]);
  });

  it('prohíbe console.log y export default', async () => {
    const rules = await lint('src/shared/infrastructure/x.ts', "console.log('x');\nexport default 1;\n");
    expect(rules).toEqual(expect.arrayContaining(['no-console', 'no-restricted-syntax']));
  });

  it('prohíbe cors, mongoose y dotenv', async () => {
    const rules = await lint('src/app.ts', "import cors from 'cors';\nexport const c = cors;\n");
    expect(rules).toContain('no-restricted-imports');
  });
  describe('barrera contra BOLA de tasks (plan-backend §3.6)', () => {
    const LOOKUP =
      "import type { UnscopedTaskLookup } from '#src/modules/tasks/application/access/UnscopedTaskLookup.js';\nexport type L = UnscopedTaskLookup;\n";

    it('otro caso de uso no puede importar el puerto interno del guard', async () => {
      expect(await lint('src/modules/tasks/application/UpdateTask.ts', LOOKUP)).toContain('no-restricted-imports');
      const relative =
        "import type { UnscopedTaskLookup } from './access/UnscopedTaskLookup.js';\nexport type L = UnscopedTaskLookup;\n";
      expect(await lint('src/modules/tasks/application/GetTask.ts', relative)).toContain('no-restricted-imports');
    });

    it('tampoco las rutas ni otro código pueden importarlo ni crear su adaptador Mongo', async () => {
      expect(await lint('src/modules/tasks/infrastructure/http/taskRoutes.ts', LOOKUP)).toContain(
        'no-restricted-imports',
      );
      const adapter =
        "import { MongoUnscopedTaskLookup } from '#src/modules/tasks/infrastructure/persistence/MongoTaskRepository.js';\nexport const A = MongoUnscopedTaskLookup;\n";
      expect(await lint('src/modules/tasks/infrastructure/http/taskRoutes.ts', adapter)).toContain(
        'no-restricted-imports',
      );
      expect(await lint('src/composition.ts', adapter)).toContain('no-restricted-imports');
    });

    it('el guard, los adaptadores y la composición del módulo sí pueden', async () => {
      expect(await lint('src/modules/tasks/application/TaskAccessGuard.ts', LOOKUP)).toEqual([]);
      expect(await lint('src/modules/tasks/infrastructure/persistence/MongoTaskRepository.ts', LOOKUP)).toEqual([]);
      const adapter =
        "import { MongoUnscopedTaskLookup } from '#src/modules/tasks/infrastructure/persistence/MongoTaskRepository.js';\nexport const A = MongoUnscopedTaskLookup;\n";
      expect(await lint('src/modules/tasks/index.ts', adapter)).toEqual([]);
    });

    it('la regla no sustituye la lista de paquetes prohibidos en application ni en el guard', async () => {
      const express = "import express from 'express';\nexport const e = express;\n";
      expect(await lint('src/modules/tasks/application/UpdateTask.ts', express)).toContain('no-restricted-imports');
      expect(await lint('src/modules/tasks/application/TaskAccessGuard.ts', express)).toContain(
        'no-restricted-imports',
      );
      const cors = "import cors from 'cors';\nexport const c = cors;\n";
      expect(await lint('src/modules/tasks/index.ts', cors)).toContain('no-restricted-imports');
    });
  });
});
