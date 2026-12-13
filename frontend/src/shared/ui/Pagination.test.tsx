import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Pagination, totalPagesOf } from './Pagination';
import { sharedTexts } from './texts';

describe('Pagination', () => {
  it('calcula el número de páginas (al menos una)', () => {
    expect(totalPagesOf(0, 20)).toBe(1);
    expect(totalPagesOf(20, 20)).toBe(1);
    expect(totalPagesOf(21, 20)).toBe(2);
    expect(totalPagesOf(5, 0)).toBe(1);
  });

  it('avanza y retrocede, y desactiva los extremos', async () => {
    const onPageChange = vi.fn();
    const { rerender } = render(<Pagination page={1} pageSize={10} total={25} onPageChange={onPageChange} />);

    expect(screen.getByText('Página 1 de 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: sharedTexts.pagination.previous })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: sharedTexts.pagination.next }));
    expect(onPageChange).toHaveBeenLastCalledWith(2);

    rerender(<Pagination page={3} pageSize={10} total={25} onPageChange={onPageChange} />);
    expect(screen.getByRole('button', { name: sharedTexts.pagination.next })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: sharedTexts.pagination.previous }));
    expect(onPageChange).toHaveBeenLastCalledWith(2);
  });

  it('acota una página fuera de rango', () => {
    render(<Pagination page={9} pageSize={10} total={25} onPageChange={vi.fn()} />);
    expect(screen.getByText('Página 3 de 3')).toBeInTheDocument();
  });
});
