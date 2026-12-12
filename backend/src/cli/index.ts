import { runCli } from '#src/cli/run.js';

/**
 * Punto de entrada del CLI (plan-backend §8.12). Producción y E2E:
 * `docker compose exec -T backend node dist/cli/index.js <comando> <email>`.
 * Desarrollo: `docker compose exec -T backend npx --no tsx src/cli/index.ts <comando> <email>`.
 * Fija `process.exitCode` en lugar de llamar a `process.exit`, para que stdout y stderr se vacíen.
 */
process.exitCode = await runCli(process.argv.slice(2), process.env, {
  stdout: process.stdout,
  stderr: process.stderr,
});
