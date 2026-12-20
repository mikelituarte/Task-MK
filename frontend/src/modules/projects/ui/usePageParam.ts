// Página de un listado en la URL (D-02): `?page=N`, sin `page` para la primera. La comparten el
// listado de proyectos y `/invitations`.
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';

import type { Paginated } from '@/shared/domain';
import { totalPagesOf } from '@/shared/ui/Pagination';

import { parsePageParam, withPage } from './pageParam';

export function usePageParam() {
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parsePageParam(searchParams.get('page'));
  const goTo = (target: number) => void setSearchParams((params) => withPage(params, target));
  return { page, goTo };
}

interface PagedQuery {
  readonly data: Paginated<unknown> | undefined;
  readonly isPlaceholderData: boolean;
}

// Página fuera de rango (vacía con elementos): se sustituye en la URL por la última con datos.
export function useClampToLastPage(page: number, query: PagedQuery): void {
  const [, setSearchParams] = useSearchParams();
  const result = query.isPlaceholderData ? undefined : query.data;
  const lastPage = result ? totalPagesOf(result.meta.total, result.meta.pageSize) : 1;
  const outOfRange = result !== undefined && result.data.length === 0 && result.meta.total > 0 && page > lastPage;
  useEffect(() => {
    if (outOfRange) {
      void setSearchParams((params) => withPage(params, lastPage), { replace: true });
    }
  }, [outOfRange, lastPage, setSearchParams]);
}
