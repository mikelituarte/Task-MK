import { act, render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Toaster } from './sonner';
import { useThemeStore } from './theme/themeStore';

afterEach(() => {
  useThemeStore.setState({ theme: 'system' });
  toast.dismiss();
});

// Variante de shadcn (D-05): el tema de los toasts sale de themeStore, sin next-themes.
describe('Toaster', () => {
  it.each(['light', 'dark'] as const)('usa el tema %s de themeStore', async (theme) => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    useThemeStore.setState({ theme });
    render(<Toaster />);
    act(() => {
      toast('Aviso de prueba');
    });

    expect(await screen.findByText('Aviso de prueba')).toBeInTheDocument();
    expect(document.querySelector('[data-sonner-toaster]')).toHaveAttribute('data-sonner-theme', theme);
  });
});
