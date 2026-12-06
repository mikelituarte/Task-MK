'use strict';
// Resolver local para eslint-plugin-boundaries (sin dependencias nuevas).
// Traduce los imports del código a su fichero fuente:
// - `@/<ruta>` → `src/<ruta>` (alias de tsconfig y Vite).
// - `./<ruta>` y `../<ruta>` relativos.
// Prueba las extensiones .ts, .tsx y el index de una carpeta, como hace Vite.
// Lo demás (paquetes y módulos de Node) lo resuelve después el resolver `node`.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SUFFIXES = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];

const toSource = (target) =>
  SUFFIXES.map((suffix) => target + suffix).find(
    (candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
  );

exports.interfaceVersion = 2;

exports.resolve = (source, file) => {
  let target;
  if (source.startsWith('@/')) {
    target = path.join(ROOT, 'src', source.slice('@/'.length));
  } else if (source.startsWith('./') || source.startsWith('../')) {
    target = path.resolve(path.dirname(file), source);
  } else {
    return { found: false };
  }
  const resolved = toSource(target);
  return resolved ? { found: true, path: resolved } : { found: false };
};
