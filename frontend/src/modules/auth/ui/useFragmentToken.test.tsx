// Lectura y limpieza del token del fragmento (plan-frontend F4, tarea 5; D-38).
import { render, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { createBrowserRouter, createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';

import { readFragmentToken, useFragmentToken } from './useFragmentToken';

describe('readFragmentToken', () => {
  it.each([
    ['#token=abc_DEF-123', 'abc_DEF-123'],
    ['token=abc', 'abc'],
    ['#otra=1&token=abc', 'abc'],
    ['', null],
    ['#', null],
    ['#token=', null],
    ['#token=con%20espacio', null],
    ['#token=<script>', null],
    [`#token=${'a'.repeat(257)}`, null],
  ])('%s → %s', (hash, expected) => {
    expect(readFragmentToken(hash)).toBe(expected);
  });
});

const seen: (string | null)[] = [];

function Probe() {
  seen.push(useFragmentToken());
  return null;
}

afterEach(() => {
  seen.length = 0;
});

describe('useFragmentToken', () => {
  it('con StrictMode lee el token una vez y lo quita de la URL del router', async () => {
    const router = createMemoryRouter([{ path: '/register', element: <Probe /> }], {
      initialEntries: ['/register?x=1#token=abc'],
    });
    render(
      <StrictMode>
        <RouterProvider router={router} />
      </StrictMode>,
    );

    await waitFor(() => expect(router.state.location.hash).toBe(''));
    expect(router.state.location.pathname).toBe('/register');
    expect(router.state.location.search).toBe('?x=1');
    expect(new Set(seen)).toEqual(new Set(['abc']));
  });

  it('en el navegador limpia con history.replaceState, sin añadir entradas al historial', async () => {
    window.history.replaceState(null, '', '/reset-password#token=abc');
    const lengthBefore = window.history.length;
    const router = createBrowserRouter([{ path: '/reset-password', element: <Probe /> }]);
    render(<RouterProvider router={router} />);

    await waitFor(() => expect(window.location.hash).toBe(''));
    expect(window.location.href).not.toContain('abc');
    expect(window.location.pathname).toBe('/reset-password');
    expect(window.history.length).toBe(lengthBefore);
    expect(seen.at(-1)).toBe('abc');
    router.dispose();
  });

  it('tras recargar (sin fragmento) no hay token', () => {
    const router = createMemoryRouter([{ path: '/register', element: <Probe /> }], { initialEntries: ['/register'] });
    render(<RouterProvider router={router} />);
    expect(seen).toEqual([null]);
  });
});
