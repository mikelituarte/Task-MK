import { describe, expect, it } from 'vitest';

import { API_BASE_URL, appConfig, parseConfig } from './config';

describe('configuración', () => {
  it('baseURL es la constante /api/v1, sin variables VITE_* (D-30)', () => {
    expect(API_BASE_URL).toBe('/api/v1');
    expect(appConfig.apiBaseUrl).toBe('/api/v1');
  });

  it('valida las variables de Vite', () => {
    expect(parseConfig({ MODE: 'production', DEV: false, PROD: true })).toEqual({
      apiBaseUrl: '/api/v1',
      mode: 'production',
      isDev: false,
    });
    expect(() => parseConfig({ MODE: '', DEV: 'no' })).toThrow();
  });
});
