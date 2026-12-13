import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AppError } from '@/shared/domain';

import { ErrorState } from './ErrorState';
import { sharedTexts } from './texts';

describe('ErrorState', () => {
  it('muestra el mensaje y el requestId de un AppError', () => {
    render(<ErrorState error={new AppError({ kind: 'server', message: 'No disponible', requestId: 'req-9' })} />);
    expect(screen.getByRole('alert')).toHaveTextContent('No disponible');
    expect(screen.getByText(sharedTexts.states.requestId, { exact: false })).toHaveTextContent('req-9');
  });

  it('sin requestId no muestra la referencia', () => {
    render(<ErrorState error={new AppError({ kind: 'network', message: 'Sin conexión' })} />);
    expect(screen.queryByText(sharedTexts.states.requestId, { exact: false })).not.toBeInTheDocument();
  });

  it('no enseña el mensaje de un error que no es AppError', () => {
    render(<ErrorState error={new Error('stack interno')} />);
    expect(screen.getByRole('alert')).toHaveTextContent(sharedTexts.states.unexpectedError);
  });
});
