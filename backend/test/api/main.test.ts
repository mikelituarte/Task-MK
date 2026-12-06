import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TEST_ENV } from '../support/app.js';

/** Arranque y parada del proceso real (plan-backend F1, tarea 12). */
const backendDir = fileURLToPath(new URL('../../', import.meta.url));

const freePort = async (): Promise<number> => {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  server.close();
  if (address === null || typeof address === 'string') {
    throw new Error('Sin puerto');
  }
  return address.port;
};

interface Started {
  child: ChildProcess;
  output: () => string;
}

/** Ejecuta src/main.ts en un único proceso de Node, con el cargador de tsx. */
const startMain = (env: Record<string, string | undefined>): Started => {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
    cwd: backendDir,
    env: { PATH: process.env['PATH'], ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
  child.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));
  return { child, output: () => output };
};

const exitCode = async (child: ChildProcess): Promise<number | null> => {
  if (child.exitCode !== null) {
    return child.exitCode;
  }
  const [code] = (await once(child, 'exit')) as [number | null];
  return code;
};

const waitForHealth = async (port: number): Promise<Response> => {
  const deadline = Date.now() + 20_000;
  for (;;) {
    try {
      return await fetch(`http://127.0.0.1:${port}/health`);
    } catch (error) {
      if (Date.now() > deadline) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
};

describe('main.ts', () => {
  let mongod: MongoMemoryServer;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
  });

  afterAll(async () => {
    await mongod.stop();
  });

  it('arranca, responde en /health y SIGTERM termina con código 0', async () => {
    const port = await freePort();
    const { child, output } = startMain({ ...TEST_ENV, PORT: String(port), MONGODB_URI: mongod.getUri('taskmk') });
    try {
      const response = await waitForHealth(port);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: 'ok', db: 'up' });
      child.kill('SIGTERM');
      expect(await exitCode(child)).toBe(0);
      expect(output()).toContain('Parada ordenada');
    } finally {
      child.kill('SIGKILL');
    }
  }, 30_000);

  it('con configuración inválida sale con código 1 y no muestra secretos', async () => {
    const leaked = 'secreto-corto-centinela';
    const { child, output } = startMain({
      ...TEST_ENV,
      CSRF_SECRET: leaked,
      MONGO_INITDB_ROOT_PASSWORD: 'centinela-root-password',
      TRUST_PROXY: 'true',
    });
    expect(await exitCode(child)).toBe(1);
    expect(output()).toContain('Configuración inválida');
    expect(output()).toContain('CSRF_SECRET: debe medir al menos 32 bytes');
    expect(output()).toContain('MONGO_INITDB_ROOT_PASSWORD: variable prohibida');
    expect(output()).toContain('TRUST_PROXY: debe ser un entero mayor o igual que 0');
    expect(output()).not.toContain(leaked);
    expect(output()).not.toContain('centinela-root-password');
    for (const key of ['JWT_ACCESS_SECRET', 'LOGIN_THROTTLE_SECRET'] as const) {
      expect(output()).not.toContain(TEST_ENV[key]);
    }
  }, 30_000);

  it('sin MongoDB accesible sale con código distinto de 0 sin mostrar la contraseña del URI', async () => {
    const port = await freePort();
    const { child, output } = startMain({
      ...TEST_ENV,
      MONGODB_URI: `mongodb://app:centinela-uri-password@127.0.0.1:${port}/taskmk`,
    });
    expect(await exitCode(child)).toBe(1);
    expect(output()).toContain('No se pudo conectar con MongoDB');
    expect(output()).not.toContain('centinela-uri-password');
  }, 30_000);
});
