import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { sharedTexts } from '@/shared/ui/texts';

import { AppErrorBoundary } from './AppErrorBoundary';

function Broken(): never {
  throw new Error('fallo interno');
}

describe('AppErrorBoundary', () => {
  it('sustituye el árbol roto por un error genérico con opción de recargar', async () => {
    // React informa del error capturado por consola; aquí se silencia.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onReload = vi.fn();
    render(
      <AppErrorBoundary onReload={onReload}>
        <Broken />
      </AppErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(sharedTexts.states.unexpectedError);
    expect(screen.queryByText(/fallo interno/u)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: sharedTexts.pages.reload }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('sin errores muestra sus hijos', () => {
    render(
      <AppErrorBoundary>
        <p>contenido</p>
      </AppErrorBoundary>,
    );
    expect(screen.getByText('contenido')).toBeInTheDocument();
  });
});
