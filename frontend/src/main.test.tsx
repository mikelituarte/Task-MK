import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { sharedTexts } from '@/shared/ui/texts';

describe('entorno DOM de Vitest', () => {
  it('renderiza con React Testing Library y jest-dom', () => {
    render(<main>{sharedTexts.appName}</main>);
    expect(screen.getByRole('main')).toHaveTextContent('Task-MK');
  });
});
