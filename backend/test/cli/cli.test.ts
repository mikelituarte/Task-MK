import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

import type { Db } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EXIT_FAILURE, EXIT_OK, EXIT_USAGE, runCli } from '#src/cli/run.js';
import { LogCapture, TEST_ENV } from '../support/app.js';
import { insertUser, newEmail } from '../support/auth.js';
import { migratedDatabase, startMongo, uniqueDatabaseName, type TestMongo } from '../support/mongo.js';

/** Contrato del CLI (plan-backend §8.12; S-12, B6): stdout solo con el enlace, logs en stderr. */

class Capture {
  text = '';
  write(chunk: string): boolean {
    this.text += chunk;
    return true;
  }
}

const LINK = /^http:\/\/localhost:5173\/(register|reset-password)#token=[A-Za-z0-9_-]{43}\n$/;

describe('CLI de administración', () => {
  let mongo: TestMongo;
  let db: Db;
  let env: Record<string, string>;

  beforeAll(async () => {
    mongo = await startMongo();
    const name = uniqueDatabaseName();
    db = await migratedDatabase(mongo, name);
    env = { ...TEST_ENV, MONGODB_URI: mongo.uriFor(name) };
  });

  afterAll(async () => {
    await mongo.stop();
  });

  const run = async (...args: string[]) => {
    const stdout = new Capture();
    const stderr = new Capture();
    const logs = new LogCapture();
    const code = await runCli(args, env, { stdout, stderr, logDestination: logs });
    return { code, stdout: stdout.text, stderr: stderr.text, logs };
  };

  it('invite-user: stdout solo con APP_URL/register#token=…, código 0; el token no va a los logs', async () => {
    const email = newEmail('cli');
    const result = await run('invite-user', email);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toMatch(LINK);
    expect(result.stdout.startsWith('http://localhost:5173/register#token=')).toBe(true);
    const token = result.stdout.trim().split('#token=')[1] ?? '';
    expect(result.stderr).toBe('');
    expect(result.logs.text).not.toContain(token);
    expect(JSON.stringify(await db.collection('account_tokens').find({}).toArray())).not.toContain(token);
    expect(await db.collection('account_tokens').findOne({ email })).toMatchObject({ type: 'invite', usedAt: null });
  });

  it('D-42: invite-user sobre una cuenta existente termina con error y sin enlace', async () => {
    const user = await insertUser(db);
    const before = await db.collection('account_tokens').countDocuments({});
    const result = await run('invite-user', user.email.toUpperCase());
    expect(result.code).toBe(EXIT_FAILURE);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('Ya existe una cuenta con este email\n');
    expect(await db.collection('account_tokens').countDocuments({})).toBe(before);
  });

  it('reset-password: enlace /reset-password para una cuenta existente; sin cuenta, error', async () => {
    const user = await insertUser(db);
    const result = await run('reset-password', user.email);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toMatch(LINK);
    expect(result.stdout).toContain('/reset-password#token=');
    const missing = await run('reset-password', 'no-existe-cli@example.com');
    expect(missing).toMatchObject({ code: EXIT_FAILURE, stdout: '' });
  });

  it('disable-user y enable-user: confirmación, código 0 y eventos con IP y requestId nulos', async () => {
    const user = await insertUser(db);
    const disabled = await run('disable-user', user.email);
    expect(disabled).toMatchObject({ code: EXIT_OK, stdout: 'Cuenta desactivada y sesiones revocadas\n' });
    expect(disabled.logs.entries()).toEqual([
      expect.objectContaining({ event: 'account.disabled', userId: user.id, ip: null, requestId: null }),
    ]);
    const enabled = await run('enable-user', user.email);
    expect(enabled).toMatchObject({ code: EXIT_OK, stdout: 'Cuenta reactivada\n' });
    expect(enabled.logs.entries()).toEqual([expect.objectContaining({ event: 'account.enabled', userId: user.id })]);
    expect((await run('disable-user', 'nadie-cli@example.com')).code).toBe(EXIT_FAILURE);
  });

  it.each([
    [[]],
    [['invite-user']],
    [['otro-comando', 'a@example.com']],
    [['invite-user', 'a@example.com', 'extra']],
    [['invite-user', 'no-es-un-email']],
  ])('uso no válido %j: código 2, stdout vacío', async (args) => {
    const result = await run(...args);
    expect(result).toMatchObject({ code: EXIT_USAGE, stdout: '' });
    expect(result.stderr).not.toBe('');
  });

  it('usa la misma validación de configuración que la API y no muestra secretos', async () => {
    const stdout = new Capture();
    const stderr = new Capture();
    const code = await runCli(
      ['invite-user', 'a@example.com'],
      { ...env, CSRF_SECRET: 'corto-centinela' },
      { stdout, stderr },
    );
    expect(code).toBe(EXIT_FAILURE);
    expect(stdout.text).toBe('');
    expect(stderr.text).toContain('CSRF_SECRET: debe medir al menos 32 bytes');
    expect(stderr.text).not.toContain('corto-centinela');
  });

  it('proceso real: stdout lleva solo el enlace y los logs van a stderr; los códigos de salida se respetan', async () => {
    const backendDir = fileURLToPath(new URL('../../', import.meta.url));
    const exec = async (...args: string[]) => {
      const child = spawn(process.execPath, ['--import', 'tsx', 'src/cli/index.ts', ...args], {
        cwd: backendDir,
        env: { PATH: process.env['PATH'], ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
      child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
      const [code] = (await once(child, 'exit')) as [number | null];
      return { code, stdout, stderr };
    };
    const email = newEmail('proceso');
    const invited = await exec('invite-user', email);
    expect(invited.code).toBe(0);
    expect(invited.stdout).toMatch(LINK);
    const repeated = await exec('invite-user', email);
    expect(repeated.code).toBe(0);
    const user = await insertUser(db);
    const again = await exec('invite-user', user.email);
    expect(again.code).not.toBe(0);
    expect(again.stdout).toBe('');
    const disabled = await exec('disable-user', user.email);
    expect(disabled.code).toBe(0);
    expect(disabled.stdout).toBe('Cuenta desactivada y sesiones revocadas\n');
    expect(disabled.stderr).toContain('"event":"account.disabled"');
  }, 60_000);
});
