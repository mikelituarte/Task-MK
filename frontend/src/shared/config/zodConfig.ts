// Zod sin compilador JIT (REQ-C06; CSP `script-src 'self'`, sin `'unsafe-eval'`).
//
// Al construir el primer `z.object`, zod 4 prueba `new Function("")` para decidir si compila
// validadores rápidos. La CSP lo bloquea y zod captura el error, pero el navegador registra igual
// una violación de `script-src` (la detectó el humo de CSP de FE-F4). Con `jitless`, zod se salta
// la prueba y valida sin `eval`.
//
// Debe ejecutarse antes de crear cualquier esquema: `main.tsx` lo importa en primer lugar.
import { z } from 'zod';

z.config({ jitless: true });
