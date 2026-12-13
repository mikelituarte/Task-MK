// Validación de URL introducidas por usuarios (plan-frontend F2, tarea 5; SEC-012, REQ-C07).
//
// Solo acepta URL absolutas `http:` y `https:` con host. Rechaza cualquier carácter de control o
// espacio dentro del texto: el parser de URL los eliminaría (`java\tscript:` → `javascript:`), y es
// más seguro no adivinar. Los espacios de los extremos se recortan.
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);
const WHITESPACE = /\s/u;

// C0 y espacio (≤ U+0020), DEL y C1 (U+007F a U+009F) y cualquier espacio de Unicode.
function isForbiddenCharacter(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return code <= 0x20 || (code >= 0x7f && code <= 0x9f) || WHITESPACE.test(character);
}

// Devuelve la URL normalizada si es segura, o `null`. Usa siempre el valor devuelto, no la entrada.
export function toSafeUrl(input: string): string | null {
  const value = input.trim();
  if (value === '' || Array.from(value).some(isForbiddenCharacter) || !URL.canParse(value)) {
    return null;
  }
  const url = new URL(value);
  if (!ALLOWED_PROTOCOLS.has(url.protocol) || url.hostname === '') {
    return null;
  }
  return url.href;
}

export function isSafeUrl(input: string): boolean {
  return toSafeUrl(input) !== null;
}
