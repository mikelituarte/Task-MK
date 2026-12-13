import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { lazy } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { AppError } from '@/shared/domain';
import { sharedTexts } from '@/shared/ui/texts';

import { isChunkLoadError } from './chunkError';
import { RouteErrorBoundary } from './RouteErrorBoundary';

function renderFailingRoute(error: unknown, onReload = vi.fn()) {
  // Simula el `import()` de un chunk que ya no existe tras un despliegue.
  const Failing = lazy(() => Promise.reject(error as Error));
  const router = createMemoryRouter([
    { path: '/', element: <Failing />, errorElement: <RouteErrorBoundary onReload={onReload} /> },
  ]);
  render(<RouterProvider router={router} />);
  return onReload;
}

describe('isChunkLoadError', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://example.test/assets/tasksPages-abc.js',
    'error loading dynamically imported module: https://example.test/assets/tasksPages-abc.js',
    'Importing a module script failed.',
    'Unable to preload CSS for /assets/index-abc.css',
  ])('reconoce «%s»', (message) => {
    expect(isChunkLoadError(new TypeError(message))).toBe(true);
  });

  it('no confunde otros errores', () => {
    expect(isChunkLoadError(new Error('Algo distinto'))).toBe(false);
    expect(isChunkLoadError('Failed to fetch dynamically imported module')).toBe(false);
  });
});

describe('RouteErrorBoundary', () => {
  it('ante un fallo al cargar un chunk ofrece recargar y no recarga sola', async () => {
    const onReload = renderFailingRoute(new TypeError('Failed to fetch dynamically imported module: /assets/x.js'));

    const button = await screen.findByRole('button', { name: sharedTexts.pages.reload });
    expect(screen.getByRole('heading', { name: sharedTexts.pages.chunkErrorTitle })).toBeInTheDocument();
    expect(onReload).not.toHaveBeenCalled();

    await userEvent.click(button);
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('un error de la aplicación muestra su mensaje y su requestId', async () => {
    renderFailingRoute(new AppError({ kind: 'server', message: 'Servicio no disponible', requestId: 'req-123' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Servicio no disponible');
    expect(screen.getByText('req-123')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: sharedTexts.pages.reload })).not.toBeInTheDocument();
  });

  it('un error desconocido no enseña su mensaje interno', async () => {
    renderFailingRoute(new Error('detalle interno'));

    expect(await screen.findByRole('alert')).toHaveTextContent(sharedTexts.states.unexpectedError);
    expect(screen.queryByText(/detalle interno/u)).not.toBeInTheDocument();
  });
});
