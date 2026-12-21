// `Select` de shadcn con etiqueta, ayuda y error accesibles, para los filtros y el formulario. Pasa por
// la solución B + C de la CSP de estilos (FE-F3): el bloqueo de scroll de Radix usa el sustituto de
// react-remove-scroll-bar.
import { useId } from 'react';

import { cn } from '@/shared/lib';
import { Label } from '@/shared/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';

export interface SelectOption {
  readonly value: string;
  readonly label: string;
}

interface OptionSelectProps {
  readonly label: string;
  readonly value: string;
  readonly options: readonly SelectOption[];
  readonly onValueChange: (value: string) => void;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly size?: 'sm' | 'default';
}

export function OptionSelect({
  label,
  value,
  options,
  onValueChange,
  error,
  hint,
  disabled,
  className,
  size,
}: OptionSelectProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onValueChange} disabled={disabled}>
        <SelectTrigger
          id={id}
          size={size}
          className="w-full min-w-36"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint ? (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
