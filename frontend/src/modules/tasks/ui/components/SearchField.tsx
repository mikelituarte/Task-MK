// Búsqueda `q` con espera antes de lanzar la consulta (plan-frontend F7, tarea 4). El valor se
// recorta; vacío o de solo espacios, se quita de la URL. Como mucho 100 caracteres.
import { SearchIcon } from 'lucide-react';
import { useEffect, useId, useState } from 'react';

import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';

import { normalizeSearch, SEARCH_MAX } from '../../domain';
import { tasksTexts } from '../texts';

// Espera tras la última pulsación antes de cambiar la URL y pedir la lista.
export const SEARCH_DEBOUNCE_MS = 300;

const texts = tasksTexts.filters;

interface SearchFieldProps {
  readonly value: string | undefined;
  readonly onSearch: (q: string | undefined) => void;
}

export function SearchField({ value, onSearch }: SearchFieldProps) {
  const id = useId();
  const [text, setText] = useState(value ?? '');
  const [applied, setApplied] = useState(value);

  // La URL ha cambiado por otra vía (p. ej. «Quitar filtros» o atrás): el campo la sigue, salvo si
  // ya equivale a lo escrito (no se borran los espacios mientras se teclea).
  if (value !== applied) {
    setApplied(value);
    if (normalizeSearch(text) !== value) {
      setText(value ?? '');
    }
  }

  useEffect(() => {
    const next = normalizeSearch(text);
    if (next === value) {
      return undefined;
    }
    const timer = setTimeout(() => onSearch(next), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, value, onSearch]);

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{texts.search}</Label>
      <div className="relative">
        <SearchIcon aria-hidden="true" className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
        <Input
          id={id}
          type="search"
          className="pl-8"
          autoComplete="off"
          maxLength={SEARCH_MAX}
          placeholder={texts.searchPlaceholder}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
    </div>
  );
}
