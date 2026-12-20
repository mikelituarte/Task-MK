// Página del listado en la URL (D-02): `?page=N`. Un valor no válido se trata como 1 y no se envía
// al backend, que daría 400.
export const MAX_PAGE = 1000;

export function parsePageParam(value: string | null): number {
  if (value === null || !/^[1-9][0-9]{0,3}$/u.test(value)) {
    return 1;
  }
  const page = Number(value);
  return page <= MAX_PAGE ? page : 1;
}

// Parámetros de búsqueda con `page`. La primera página no aparece en la URL.
export function withPage(params: URLSearchParams, page: number): URLSearchParams {
  const next = new URLSearchParams(params);
  if (page <= 1) {
    next.delete('page');
  } else {
    next.set('page', String(page));
  }
  return next;
}
