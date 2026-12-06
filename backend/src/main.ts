import { createApp } from '#src/app.js';

// Arranque mínimo de F0. F1 lo sustituye por la configuración validada con Zod,
// el logger y la parada ordenada (plan-backend F1).
const port = Number(process.env['PORT']);
if (!Number.isInteger(port) || port <= 0) {
  process.stderr.write('Configuración inválida: PORT es obligatoria y debe ser un entero positivo\n');
  process.exit(1);
}

const server = createApp().listen(port);

const shutdown = (): void => {
  server.close(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
