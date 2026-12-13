// Sustituto de `react-remove-scroll-bar` 2.3.8 sin elementos <style> (CSP `style-src 'self'`,
// D-28). `vite.config.ts` lo pone en lugar del paquete original, que usa `react-remove-scroll`
// (y, a través de él, los componentes modales de Radix).
//
// Misma API que el índice del paquete original. En vez de insertar un <style> con el ancho de la
// barra de desplazamiento (contenido variable, imposible de fijar con un hash), aplica los mismos
// valores como estilos en línea del <body> mediante CSSOM, que la CSP no bloquea, y los restaura
// al quitar el último bloqueo. Las reglas de clase están en `removeScrollBar.css`.
import { useEffect } from 'react';

import './removeScrollBar.css';

export const zeroRightClassName = 'right-scroll-bar-position';
export const fullWidthClassName = 'width-before-scroll-bar';
export const noScrollbarsClassName = 'with-scroll-bars-hidden';
export const removedBarSizeVariable = '--removed-body-scroll-bar-size';
export const lockAttribute = 'data-scroll-locked';

export type GapMode = 'padding' | 'margin';

export interface GapOffset {
  left: number;
  top: number;
  right: number;
  gap: number;
}

interface RemoveScrollBarProps {
  noRelative?: boolean;
  noImportant?: boolean;
  gapMode?: GapMode;
}

const parse = (value: string): number => parseInt(value, 10) || 0;

// Igual que el original: márgenes (o rellenos) actuales del body y ancho de la barra.
export function getGapWidth(gapMode: GapMode = 'margin'): GapOffset {
  if (typeof window === 'undefined') {
    return { left: 0, top: 0, right: 0, gap: 0 };
  }
  const style = window.getComputedStyle(document.body);
  const left = parse(gapMode === 'padding' ? style.paddingLeft : style.marginLeft);
  const top = parse(gapMode === 'padding' ? style.paddingTop : style.marginTop);
  const right = parse(gapMode === 'padding' ? style.paddingRight : style.marginRight);
  const documentWidth = document.documentElement.clientWidth;
  return { left, top, right, gap: Math.max(0, window.innerWidth - documentWidth + right - left) };
}

type Declaration = readonly [property: string, value: string, important: boolean];

// Las mismas declaraciones que el original pone en `body[data-scroll-locked]`.
export function lockDeclarations(
  { left, top, right, gap }: GapOffset,
  { noRelative = false, noImportant = false, gapMode = 'margin' }: RemoveScrollBarProps,
): Declaration[] {
  const important = !noImportant;
  const declarations: Declaration[] = [
    ['overflow', 'hidden', important],
    ['overscroll-behavior', 'contain', false],
  ];
  if (!noRelative) {
    declarations.push(['position', 'relative', important]);
  }
  if (gapMode === 'margin') {
    declarations.push(
      ['padding-left', `${left}px`, false],
      ['padding-top', `${top}px`, false],
      ['padding-right', `${right}px`, false],
      ['margin-left', '0', false],
      ['margin-top', '0', false],
      ['margin-right', `${gap}px`, important],
    );
  } else {
    declarations.push(['padding-right', `${gap}px`, important]);
  }
  declarations.push([removedBarSizeVariable, `${gap}px`, false]);
  return declarations;
}

// Estado compartido entre bloqueos anidados: como el original, solo cuenta la primera medida.
let lockCount = 0;
let saved: (readonly [property: string, value: string, priority: string])[] = [];

function lock(props: RemoveScrollBarProps): void {
  const body = document.body;
  lockCount += 1;
  body.setAttribute(lockAttribute, String(lockCount));
  if (lockCount > 1) {
    return;
  }
  const declarations = lockDeclarations(getGapWidth(props.gapMode), props);
  saved = declarations.map(([property]) => [
    property,
    body.style.getPropertyValue(property),
    body.style.getPropertyPriority(property),
  ]);
  for (const [property, value, important] of declarations) {
    body.style.setProperty(property, value, important ? 'important' : '');
  }
}

function unlock(): void {
  const body = document.body;
  lockCount = Math.max(0, lockCount - 1);
  if (lockCount > 0) {
    body.setAttribute(lockAttribute, String(lockCount));
    return;
  }
  body.removeAttribute(lockAttribute);
  for (const [property, value, priority] of saved) {
    if (value === '') {
      body.style.removeProperty(property);
    } else {
      body.style.setProperty(property, value, priority);
    }
  }
  saved = [];
}

// Quita la barra de desplazamiento de la página y bloquea su scroll mientras está montado.
export function RemoveScrollBar({ noRelative, noImportant, gapMode }: RemoveScrollBarProps) {
  useEffect(() => {
    lock({ noRelative, noImportant, gapMode });
    return unlock;
  }, [noRelative, noImportant, gapMode]);
  return null;
}
