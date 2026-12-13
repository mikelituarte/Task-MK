// Paginación genérica (plan-frontend F3, tarea 7). La página vive en la URL (D-02): quien la usa
// recibe `onPageChange` y actualiza los parámetros de búsqueda.
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';

import { Button } from '@/shared/ui/button';
import { sharedTexts } from '@/shared/ui/texts';

interface PaginationProps {
  // Página actual, empezando en 1.
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}

export function totalPagesOf(total: number, pageSize: number): number {
  return pageSize > 0 ? Math.max(1, Math.ceil(total / pageSize)) : 1;
}

export function Pagination({ page, pageSize, total, onPageChange }: PaginationProps) {
  const totalPages = totalPagesOf(total, pageSize);
  const current = Math.min(Math.max(1, page), totalPages);

  return (
    <nav aria-label={sharedTexts.pagination.label} className="flex items-center justify-between gap-2">
      <Button variant="outline" size="sm" disabled={current <= 1} onClick={() => onPageChange(current - 1)}>
        <ChevronLeftIcon aria-hidden="true" />
        {sharedTexts.pagination.previous}
      </Button>
      <span className="text-sm text-muted-foreground" aria-live="polite">
        {sharedTexts.pagination.pageOf(current, totalPages)}
      </span>
      <Button variant="outline" size="sm" disabled={current >= totalPages} onClick={() => onPageChange(current + 1)}>
        {sharedTexts.pagination.next}
        <ChevronRightIcon aria-hidden="true" />
      </Button>
    </nav>
  );
}
