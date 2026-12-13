// Detección de fallos al cargar un chunk (D-29). Tras un despliegue, los chunks antiguos ya no
// existen: nginx responde 404 en `/assets/` y el `import()` dinámico falla. Cada navegador lo
// expresa con un mensaje distinto; Vite añade el suyo si falla la precarga de CSS.
const CHUNK_ERROR_PATTERNS = [
  /Failed to fetch dynamically imported module/iu, // Chromium
  /error loading dynamically imported module/iu, // Firefox
  /Importing a module script failed/iu, // Safari
  /Unable to preload CSS/iu, // Vite
] as const;

export function isChunkLoadError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'ChunkLoadError' || CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(error.message)))
  );
}
