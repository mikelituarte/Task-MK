// Campos de formulario con etiqueta, ayuda y error accesibles (aria-invalid y aria-describedby).
// `FormField` envuelve un `Input` y `FormTextareaField` un `Textarea`, con la misma estructura.
import { useId, type ComponentProps, type ReactNode } from 'react';

import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { Textarea } from '@/shared/ui/textarea';

interface FieldTexts {
  readonly label: string;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
}

interface ControlProps {
  readonly id: string;
  readonly 'aria-invalid': true | undefined;
  readonly 'aria-describedby': string | undefined;
}

function Field({ label, error, hint, children }: FieldTexts & { children: (props: ControlProps) => ReactNode }) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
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

type FormFieldProps = FieldTexts & Omit<ComponentProps<typeof Input>, 'id'>;

export function FormField({ label, error, hint, ...inputProps }: FormFieldProps) {
  return (
    <Field label={label} error={error} hint={hint}>
      {(control) => <Input {...control} {...inputProps} />}
    </Field>
  );
}

type FormTextareaFieldProps = FieldTexts & Omit<ComponentProps<typeof Textarea>, 'id'>;

export function FormTextareaField({ label, error, hint, ...textareaProps }: FormTextareaFieldProps) {
  return (
    <Field label={label} error={error} hint={hint}>
      {(control) => <Textarea {...control} {...textareaProps} />}
    </Field>
  );
}
