// Configuración de ESLint del frontend (plan-frontend §3.4 y F0, tarea 5).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import boundaries from 'eslint-plugin-boundaries';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const sameModule = (type) => ({
  to: { element: { type, captured: { module: '{{ from.element.captured.module }}' } } },
});
const toTypes = (...types) => types.map((type) => ({ to: { element: { type } } }));

const SHARED = [
  'shared-domain',
  'shared-http',
  'shared-query',
  'shared-ui',
  'shared-hooks',
  'shared-lib',
  'shared-config',
];

const NO_DEFAULT_EXPORT = [
  { selector: 'ExportDefaultDeclaration', message: 'Sin export default: usa exports con nombre (§3.6).' },
  {
    selector: 'ExportNamedDeclaration > ExportSpecifier[exported.name="default"]',
    message: 'Sin export default: usa exports con nombre (§3.6).',
  },
];

// Reglas de seguridad (F0, tarea 5; SEC-012). Prohibido desactivarlas con eslint-disable (§3.7).
const SECURITY_SYNTAX = [
  {
    selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]',
    message: 'Prohibido dangerouslySetInnerHTML: riesgo de XSS.',
  },
  {
    selector: 'MemberExpression[property.name=/^(innerHTML|outerHTML)$/]',
    message: 'Prohibido innerHTML y outerHTML: riesgo de XSS.',
  },
  {
    selector: 'MemberExpression[computed=true][property.value=/^(innerHTML|outerHTML|insertAdjacentHTML|cookie)$/]',
    message: 'Prohibido acceder a innerHTML, outerHTML, insertAdjacentHTML o cookie con corchetes.',
  },
  {
    selector: 'CallExpression[callee.property.name="insertAdjacentHTML"]',
    message: 'Prohibido insertAdjacentHTML: riesgo de XSS.',
  },
  {
    selector: 'MemberExpression[object.name="document"][property.name=/^(write|writeln)$/]',
    message: 'Prohibido document.write: riesgo de XSS.',
  },
  {
    selector: 'Literal[value=/^\\s*javascript:/i]',
    message: 'Prohibidas las URL javascript:.',
  },
  {
    selector: 'TemplateElement[value.raw=/^\\s*javascript:/i]',
    message: 'Prohibidas las URL javascript:.',
  },
  {
    selector: 'MemberExpression[property.name="cookie"]',
    message: 'Prohibido document.cookie: las cookies son HttpOnly y las gestiona el backend.',
  },
];

const STORAGE_MESSAGE = 'Sin acceso directo a localStorage ni sessionStorage: solo a través de persist de Zustand.';
const STORAGE_PROPERTIES = ['window', 'globalThis', 'self'].flatMap((object) =>
  ['localStorage', 'sessionStorage'].map((property) => ({ object, property, message: STORAGE_MESSAGE })),
);

export default defineConfig(
  { ignores: ['dist/', 'coverage/', 'node_modules/', 'playwright-report/', 'test-results/'] },

  { linterOptions: { reportUnusedDisableDirectives: 'warn' } },

  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: dirname },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },

  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat['recommended-latest']],
  },

  // Reglas de dependencia (§3.4).
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { boundaries },
    settings: {
      'import/resolver': {
        [path.join(dirname, 'eslint/import-resolver.cjs')]: {},
        node: { extensions: ['.ts', '.tsx', '.js'] },
      },
      'boundaries/include': ['src/**/*'],
      // El orden importa: gana el primer patrón que coincide (de más a menos específico).
      'boundaries/elements': [
        { type: 'shared-domain', pattern: 'src/shared/domain' },
        { type: 'shared-http', pattern: 'src/shared/infrastructure/http' },
        { type: 'shared-query', pattern: 'src/shared/infrastructure/query' },
        { type: 'shared-ui', pattern: 'src/shared/ui' },
        { type: 'shared-hooks', pattern: 'src/shared/hooks' },
        { type: 'shared-lib', pattern: 'src/shared/lib' },
        { type: 'shared-config', pattern: 'src/shared/config' },
        { type: 'domain', pattern: 'src/modules/*/domain', capture: ['module'] },
        { type: 'application', pattern: 'src/modules/*/application', capture: ['module'] },
        { type: 'infrastructure', pattern: 'src/modules/*/infrastructure', capture: ['module'] },
        { type: 'pages', pattern: 'src/modules/*/ui/pages', capture: ['module'] },
        { type: 'ui', pattern: 'src/modules/*/ui', capture: ['module'] },
        // Lo que queda en la raíz de un módulo: su index.ts (API pública).
        { type: 'module-index', pattern: 'src/modules/*', capture: ['module'] },
        { type: 'app-router', pattern: 'src/app/router' },
        { type: 'app', pattern: 'src/app' },
        // Lo que queda en la raíz de src: main.tsx.
        { type: 'entry', pattern: 'src' },
      ],
      'boundaries/files': [{ pattern: '**/*.test.{ts,tsx}', category: 'test' }],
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
            // Paquetes externos: permitidos salvo en domain (regla 1). Axios, aparte (reglas 2-4).
            { allow: { to: { module: { origin: ['external', 'core'] } } } },
            {
              from: { element: { type: ['domain', 'shared-domain'] } },
              disallow: { to: { module: { origin: ['external', 'core'] } } },
              message: 'domain no importa paquetes: ni React ni Axios (§3.4, regla 1).',
            },
            { from: { file: { categories: 'test' } }, allow: { to: { module: { origin: ['external', 'core'] } } } },

            // 1. domain: su propio dominio y shared/domain.
            { from: { element: { type: 'domain' } }, allow: [...toTypes('shared-domain'), sameModule('domain')] },

            // 2. application: domain (puertos) y application de su módulo; query keys y utilidades de shared;
            //    otros módulos solo por su index.ts (regla 5).
            {
              from: { element: { type: 'application' } },
              allow: [
                ...toTypes('shared-domain', 'shared-query', 'shared-lib', 'module-index'),
                sameModule('domain'),
                sameModule('application'),
              ],
            },

            // 3. infrastructure: implementa los puertos de su módulo; único sitio con Axios y DTO.
            {
              from: { element: { type: 'infrastructure' } },
              allow: [
                ...toTypes('shared-domain', 'shared-http', 'shared-query', 'shared-lib', 'shared-config'),
                sameModule('domain'),
                sameModule('application'),
                sameModule('infrastructure'),
              ],
            },

            // 4. ui: application y domain de su módulo, shared de UI; otros módulos solo por su index.ts.
            {
              from: { element: { type: ['ui', 'pages'] } },
              allow: [
                ...toTypes('shared-domain', 'shared-ui', 'shared-hooks', 'shared-lib', 'module-index'),
                sameModule('domain'),
                sameModule('application'),
                sameModule('ui'),
              ],
            },
            { from: { element: { type: 'pages' } }, allow: sameModule('pages') },

            // 5. API pública del módulo: compone sus capas. No exporta páginas (D-35).
            {
              from: { element: { type: 'module-index' } },
              allow: [
                ...toTypes(...SHARED),
                sameModule('domain'),
                sameModule('application'),
                sameModule('infrastructure'),
                sameModule('ui'),
              ],
            },

            // 6. shared no importa nada de modules.
            { from: { element: { type: 'shared-domain' } }, allow: toTypes('shared-domain') },
            {
              from: { element: { type: SHARED.filter((type) => type !== 'shared-domain') } },
              allow: toTypes(...SHARED),
            },

            // app: compone módulos por su index.ts; solo el router importa páginas (dinámicamente, D-35).
            { from: { element: { type: ['app', 'app-router'] } }, allow: toTypes(...SHARED, 'module-index', 'app') },
            { from: { element: { type: 'app-router' } }, allow: toTypes('app-router', 'pages') },
            { from: { element: { type: 'entry' } }, allow: toTypes(...SHARED, 'app', 'app-router', 'entry') },

            // Tests: pueden usar los mocks y la infraestructura de su módulo.
            { from: { file: { categories: 'test' } }, allow: [sameModule('infrastructure')] },
          ],
        },
      ],
    },
  },

  // Calidad y seguridad en todo src.
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-console': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'no-restricted-syntax': ['error', ...NO_DEFAULT_EXPORT, ...SECURITY_SYNTAX],
      'no-restricted-globals': [
        'error',
        { name: 'localStorage', message: STORAGE_MESSAGE },
        { name: 'sessionStorage', message: STORAGE_MESSAGE },
        {
          name: 'process',
          message: 'El código del navegador no lee process.env: usa shared/config (import.meta.env).',
        },
      ],
      'no-restricted-properties': [
        'error',
        ...STORAGE_PROPERTIES,
        { object: 'document', property: 'cookie', message: 'Prohibido document.cookie.' },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'axios', message: 'Axios solo en infrastructure y shared/infrastructure/http (§3.4).' }],
        },
      ],
    },
  },
  {
    files: ['src/modules/*/infrastructure/**/*.{ts,tsx}', 'src/shared/infrastructure/http/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': 'off' },
  },

  // Ficheros de configuración de herramientas: exigen export default.
  {
    files: ['*.config.{ts,js}'],
    rules: { 'no-restricted-syntax': 'off' },
  },
);
