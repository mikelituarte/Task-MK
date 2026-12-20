// Configuración de ESLint del backend (plan-backend §3.3).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import boundaries from 'eslint-plugin-boundaries';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const SHARED = ['shared-domain', 'shared-application', 'shared-infrastructure'];
const sameModule = (type) => ({
  to: { element: { type, captured: { module: '{{ from.element.captured.module }}' } } },
});
const toTypes = (...types) => types.map((type) => ({ to: { element: { type } } }));

// Paquetes que solo puede importar `infrastructure` (regla 3).
const INFRA_ONLY_PACKAGES = [
  'express',
  'mongodb',
  'jose',
  'argon2',
  'zod',
  'helmet',
  'cookie-parser',
  'express-rate-limit',
  'pino',
  'pino-http',
];

/**
 * Barrera contra BOLA (plan-backend §3.6): la lectura de una tarea por ID sin actor vive solo en
 * un puerto interno de `TaskAccessGuard`. Nadie más lo importa, ni a su adaptador Mongo; las
 * excepciones son el propio guard, su test, los adaptadores que lo implementan y la composición.
 */
const UNSCOPED_TASK_LOOKUP = [
  {
    // Por nombre de fichero: cubre el alias #src/* y las rutas relativas.
    regex: '(^|/)UnscopedTaskLookup(\\.[jt]s)?$',
    message: 'Solo TaskAccessGuard lee tareas por ID sin actor: carga la tarea con el guard (plan-backend §3.6).',
  },
  {
    regex: '(^|/)MongoTaskRepository(\\.[jt]s)?$',
    importNames: ['MongoUnscopedTaskLookup'],
    message: 'Solo la composición de tasks crea la lectura sin actor del guard (plan-backend §3.6).',
  },
];
const UNSCOPED_TASK_LOOKUP_ALLOWED = [
  'src/modules/tasks/application/TaskAccessGuard.ts',
  'src/modules/tasks/application/TaskAccessGuard.test.ts',
  'src/modules/tasks/infrastructure/persistence/**/*.ts',
  'src/modules/tasks/index.ts',
];
const FORBIDDEN_PACKAGES = ['cors', 'mongoose', 'dotenv'];
const restrictedImports = (packages, message, { lookup }) => [
  'error',
  {
    paths: packages.map((name) => ({ name, message })),
    ...(lookup ? { patterns: UNSCOPED_TASK_LOOKUP } : {}),
  },
];
const FORBIDDEN_MESSAGE = 'Dependencia prohibida (plan-backend §3.4).';
const INFRA_ONLY_MESSAGE = 'Solo infrastructure usa este paquete (plan-backend §3.3).';

export default defineConfig(
  { ignores: ['dist/', 'coverage/', 'node_modules/'] },

  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: dirname },
    },
  },

  {
    files: ['**/*.{ts,js,cjs}'],
    plugins: { boundaries },
    settings: {
      'import/resolver': {
        [path.join(dirname, 'eslint/import-resolver.cjs')]: {},
        node: { extensions: ['.ts', '.js'] },
      },
      'boundaries/include': ['src/**/*', 'test/**/*'],
      // El orden importa: gana el primer patrón que coincide (de más a menos específico).
      'boundaries/elements': [
        { type: 'shared-domain', pattern: 'src/shared/domain' },
        { type: 'shared-application', pattern: 'src/shared/application' },
        { type: 'shared-infrastructure', pattern: 'src/shared/infrastructure' },
        { type: 'domain', pattern: 'src/modules/*/domain', capture: ['module'] },
        { type: 'application', pattern: 'src/modules/*/application', capture: ['module'] },
        { type: 'infrastructure', pattern: 'src/modules/*/infrastructure', capture: ['module'] },
        // Lo que queda en la raíz de un módulo: su index.ts de composición.
        { type: 'module-index', pattern: 'src/modules/*', capture: ['module'] },
        { type: 'cli', pattern: 'src/cli' },
        { type: 'test-support', pattern: 'test' },
        // Lo que queda en la raíz de src: app.ts y main.ts.
        { type: 'composition', pattern: 'src' },
      ],
      'boundaries/files': [{ pattern: '**/*.test.ts', category: 'test' }],
    },
    rules: {
      'boundaries/no-unknown-files': 'error',
      'boundaries/no-unknown-dependencies': 'error',
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          checkAllOrigins: true,
          policies: [
            // Paquetes externos y módulos de Node: permitidos salvo en domain y application (reglas 1-3).
            { allow: { to: { module: { origin: ['external', 'core'] } } } },
            {
              from: { element: { type: ['domain', 'shared-domain', 'application', 'shared-application'] } },
              disallow: { to: { module: { origin: ['external', 'core'] } } },
              message: 'domain y application no importan paquetes ni módulos de Node (plan-backend §3.3)',
            },
            // Los tests pueden importar paquetes (vitest, supertest…).
            { from: { file: { categories: 'test' } }, allow: { to: { module: { origin: ['external', 'core'] } } } },

            // 1. domain: solo su propio dominio y shared/domain.
            { from: { element: { type: 'shared-domain' } }, allow: toTypes('shared-domain') },
            { from: { element: { type: 'domain' } }, allow: [...toTypes('shared-domain'), sameModule('domain')] },

            // 2. application: domain y application, de su módulo y de shared.
            {
              from: { element: { type: 'shared-application' } },
              allow: toTypes('shared-domain', 'shared-application'),
            },
            {
              from: { element: { type: 'application' } },
              allow: [
                ...toTypes('shared-domain', 'shared-application'),
                sameModule('domain'),
                sameModule('application'),
              ],
            },
            // 8. Los tests de application pueden usar los InMemory*Repository de su módulo.
            {
              from: { element: { type: 'application' }, file: { categories: 'test' } },
              allow: sameModule('infrastructure'),
            },

            // 3 y 9. infrastructure: su módulo y shared. shared/infrastructure no importa módulos.
            { from: { element: { type: 'shared-infrastructure' } }, allow: toTypes(...SHARED) },
            {
              from: { element: { type: 'infrastructure' } },
              allow: [
                ...toTypes(...SHARED),
                sameModule('domain'),
                sameModule('application'),
                sameModule('infrastructure'),
              ],
            },

            // 5 y 6. Composición: el index.ts de cada módulo; app.ts y main.ts cruzan módulos solo por su index.
            {
              from: { element: { type: 'module-index' } },
              allow: [
                ...toTypes(...SHARED),
                sameModule('domain'),
                sameModule('application'),
                sameModule('infrastructure'),
              ],
            },
            {
              from: { element: { type: ['composition', 'cli'] } },
              allow: toTypes(...SHARED, 'module-index', 'composition', 'cli'),
            },

            // Arnés de tests: puede usar cualquier parte del código.
            { from: { element: { type: 'test-support' } }, allow: { to: { element: { type: '*' } } } },
            { from: { file: { categories: 'test' } }, allow: toTypes('test-support') },
          ],
        },
      ],
    },
  },

  {
    files: ['**/*.{ts,js,cjs}'],
    rules: {
      'no-console': 'error',
      'no-eval': 'error',
      'no-new-func': 'error',
      'no-restricted-syntax': [
        'error',
        { selector: 'ExportDefaultDeclaration', message: 'Sin export default: usa exports con nombre.' },
        {
          selector: 'ExportNamedDeclaration > ExportSpecifier[exported.name="default"]',
          message: 'Sin export default: usa exports con nombre.',
        },
      ],
      'no-restricted-imports': restrictedImports(FORBIDDEN_PACKAGES, FORBIDDEN_MESSAGE, { lookup: true }),
    },
  },

  {
    files: ['src/modules/*/{domain,application}/**/*.ts', 'src/shared/{domain,application}/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': restrictedImports([...FORBIDDEN_PACKAGES, ...INFRA_ONLY_PACKAGES], INFRA_ONLY_MESSAGE, {
        lookup: true,
      }),
    },
  },

  // Excepciones a la barrera de §3.6. Cada bloque repite la lista de paquetes de su capa, porque
  // en la configuración plana el último bloque sustituye las opciones de la regla.
  {
    files: UNSCOPED_TASK_LOOKUP_ALLOWED,
    rules: {
      'no-restricted-imports': restrictedImports(FORBIDDEN_PACKAGES, FORBIDDEN_MESSAGE, { lookup: false }),
    },
  },
  {
    files: ['src/modules/tasks/application/TaskAccessGuard.ts'],
    rules: {
      'no-restricted-imports': restrictedImports([...FORBIDDEN_PACKAGES, ...INFRA_ONLY_PACKAGES], INFRA_ONLY_MESSAGE, {
        lookup: false,
      }),
    },
  },

  // El esquema lo crean solo las migraciones; el usuario `app` no puede (SEC-024).
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: 'ExportDefaultDeclaration', message: 'Sin export default: usa exports con nombre.' },
        {
          selector: 'ExportNamedDeclaration > ExportSpecifier[exported.name="default"]',
          message: 'Sin export default: usa exports con nombre.',
        },
        {
          selector:
            'CallExpression[callee.property.name=/^(createIndex|createIndexes|createCollection|dropIndex|dropIndexes|dropCollection|dropDatabase)$/]',
          message: 'El backend no crea ni borra colecciones ni índices: eso lo hacen las migraciones (SEC-024).',
        },
      ],
    },
  },

  // Ficheros de configuración de herramientas: exigen export default.
  {
    files: ['eslint.config.js', 'vitest.config.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
);
