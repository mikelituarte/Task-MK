'use strict';
// Resolver local para eslint-plugin-boundaries (sin dependencias nuevas).
// Traduce los imports del código TypeScript a su fichero fuente:
// - `#src/<ruta>.js` → `src/<ruta>.ts` (alias D-02; Node lo resuelve a dist/ en ejecución).
// - `./<ruta>.js` relativo → `./<ruta>.ts`.
// Lo demás (paquetes y módulos de Node) lo resuelve después el resolver `node`.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

const toSource = (file) => {
  const candidates = [file.replace(/\.js$/, '.ts'), file];
  return candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
};

exports.interfaceVersion = 2;

exports.resolve = (source, file) => {
  let target;
  if (source.startsWith('#src/')) {
    target = path.join(ROOT, 'src', source.slice('#src/'.length));
  } else if (source.startsWith('./') || source.startsWith('../')) {
    target = path.resolve(path.dirname(file), source);
  } else {
    return { found: false };
  }
  const resolved = toSource(target);
  return resolved ? { found: true, path: resolved } : { found: false };
};
