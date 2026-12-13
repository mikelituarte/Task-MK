import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/shared/ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/shared/ui/sheet';
import { Toaster } from '@/shared/ui/sonner';

import { lockAttribute, lockDeclarations, RemoveScrollBar, removedBarSizeVariable } from './RemoveScrollBar';

const styleElements = () => document.querySelectorAll('style').length;

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.removeAttribute('style');
});

describe('lockDeclarations', () => {
  const gap = { left: 1, top: 2, right: 3, gap: 15 };

  it('modo margin: las mismas declaraciones que el original', () => {
    expect(lockDeclarations(gap, {})).toEqual([
      ['overflow', 'hidden', true],
      ['overscroll-behavior', 'contain', false],
      ['position', 'relative', true],
      ['padding-left', '1px', false],
      ['padding-top', '2px', false],
      ['padding-right', '3px', false],
      ['margin-left', '0', false],
      ['margin-top', '0', false],
      ['margin-right', '15px', true],
      [removedBarSizeVariable, '15px', false],
    ]);
  });

  it('modo padding, sin position relative y sin !important', () => {
    expect(lockDeclarations(gap, { gapMode: 'padding', noRelative: true, noImportant: true })).toEqual([
      ['overflow', 'hidden', false],
      ['overscroll-behavior', 'contain', false],
      ['padding-right', '15px', false],
      [removedBarSizeVariable, '15px', false],
    ]);
  });
});

describe('RemoveScrollBar', () => {
  it('bloquea el scroll del body con estilos en línea, sin <style>, y lo restaura al desmontar', () => {
    document.body.style.setProperty('padding-left', '7px');
    const before = styleElements();

    const { unmount } = render(<RemoveScrollBar />);
    expect(document.body).toHaveAttribute(lockAttribute, '1');
    expect(document.body.style.getPropertyValue('overflow')).toBe('hidden');
    expect(document.body.style.getPropertyPriority('overflow')).toBe('important');
    // jsdom no tiene barra de desplazamiento real: solo se comprueba que la variable lleva un ancho.
    expect(document.body.style.getPropertyValue(removedBarSizeVariable)).toMatch(/^\d+px$/u);
    expect(styleElements()).toBe(before);

    unmount();
    expect(document.body).not.toHaveAttribute(lockAttribute);
    expect(document.body.style.getPropertyValue('overflow')).toBe('');
    expect(document.body.style.getPropertyValue('padding-left')).toBe('7px');
  });

  it('con bloqueos anidados, solo el último en salir restaura', () => {
    const first = render(<RemoveScrollBar />);
    const second = render(<RemoveScrollBar />);
    expect(document.body).toHaveAttribute(lockAttribute, '2');

    second.unmount();
    expect(document.body).toHaveAttribute(lockAttribute, '1');
    expect(document.body.style.getPropertyValue('overflow')).toBe('hidden');

    first.unmount();
    expect(document.body.style.getPropertyValue('overflow')).toBe('');
  });
});

// Con el alias de vite.config.ts, los componentes modales de Radix usan el sustituto.
describe('componentes de shadcn con la CSP de estilos', () => {
  it('Dialog bloquea el scroll sin crear <style>', async () => {
    const before = styleElements();
    render(
      <Dialog>
        <DialogTrigger>Abrir</DialogTrigger>
        <DialogContent>
          <DialogTitle>Título</DialogTitle>
          <DialogDescription>Descripción</DialogDescription>
        </DialogContent>
      </Dialog>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(document.body).toHaveAttribute(lockAttribute);
    expect(document.body.style.getPropertyValue('overflow')).toBe('hidden');
    expect(styleElements()).toBe(before);

    await userEvent.keyboard('{Escape}');
    expect(document.body).not.toHaveAttribute(lockAttribute);
    expect(document.body.style.getPropertyValue('overflow')).toBe('');
  });

  it('Sheet tampoco crea <style>', () => {
    const before = styleElements();
    render(
      <Sheet open>
        <SheetContent>
          <SheetTitle>Panel</SheetTitle>
          <SheetDescription>Descripción</SheetDescription>
        </SheetContent>
      </Sheet>,
    );
    expect(document.body).toHaveAttribute(lockAttribute);
    expect(styleElements()).toBe(before);
  });

  it('sonner no inserta su CSS en un <style>', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const before = styleElements();
    render(<Toaster />);
    act(() => undefined);
    expect(styleElements()).toBe(before);
    expect([...document.querySelectorAll('style')].some((style) => style.textContent.includes('data-sonner'))).toBe(
      false,
    );
  });
});
