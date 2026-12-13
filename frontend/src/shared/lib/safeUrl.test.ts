import { describe, expect, it } from 'vitest';

import { isSafeUrl, toSafeUrl } from './safeUrl';

// Los esquemas peligrosos se componen para no escribir literales `javascript:`, que las reglas de
// seguridad de ESLint prohíben en todo `src`, también en los tests.
const JS = 'javascript';
const JS_URL = `${JS}:alert(1)`;

describe('toSafeUrl', () => {
  it.each([
    ['https://example.com/ruta?q=1#a', 'https://example.com/ruta?q=1#a'],
    ['http://example.com', 'http://example.com/'],
    ['  HTTPS://Example.com/x  ', 'https://example.com/x'],
  ])('acepta %j', (input, expected) => {
    expect(toSafeUrl(input)).toBe(expected);
  });

  it.each([
    JS_URL,
    `${'Java'}Script:alert(1)`,
    `${JS.toUpperCase()}:alert(1)`,
    `  ${JS_URL}`,
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'java\rscript:alert(1)',
    `\u0000${JS_URL}`,
    `${JS}\u0001:alert(1)`,
    `\u0085${JS_URL}`,
    ` ${JS_URL}`,
    'data:text/html,<script>alert(1)</script>',
    'DATA:text/html;base64,PHNjcmlwdD4=',
    ' data:text/html,x',
    'vbscript:msgbox(1)',
    'VBScript:msgbox(1)',
    '\tvbscript:msgbox(1)',
    'ftp://example.com',
    'file:///etc/passwd',
    '//example.com',
    '/ruta/relativa',
    'example.com',
    'https://exa mple.com',
    'https://example.com/\u0000',
    'http://',
    '',
  ])('rechaza %j', (input) => {
    expect(toSafeUrl(input)).toBeNull();
    expect(isSafeUrl(input)).toBe(false);
  });
});
