// Esquemas de los formularios de auth (plan-frontend F4, tarea 8; REQ-A07).
import { describe, expect, it } from 'vitest';

import { authTexts } from '../texts';

import { changePasswordSchema } from './changePassword.schema';
import { deleteAccountSchema } from './deleteAccount.schema';
import { loginSchema } from './login.schema';
import { registerSchema } from './register.schema';
import { resetPasswordSchema } from './resetPassword.schema';

const secret = (length: number) => 'a'.repeat(length);
const v = authTexts.validation;

function firstError(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.success ? undefined : result.error?.issues[0]?.message;
}

describe('contraseña nueva: de 15 a 128 caracteres, sin reglas de composición', () => {
  it.each([
    [14, v.newPasswordTooShort],
    [15, undefined],
    [128, undefined],
    [129, v.newPasswordTooLong],
  ])('%i caracteres → %s', (length, expected) => {
    expect(firstError(resetPasswordSchema.safeParse({ password: secret(length) }))).toBe(expected);
    expect(firstError(registerSchema.safeParse({ name: 'Ana', password: secret(length) }))).toBe(expected);
    expect(firstError(changePasswordSchema.safeParse({ currentPassword: 'actual', newPassword: secret(length) }))).toBe(
      expected,
    );
  });

  it('acepta una frase solo de minúsculas y espacios', () => {
    expect(resetPasswordSchema.safeParse({ password: 'una frase larga sin numeros' }).success).toBe(true);
  });
});

describe('nombre: de 2 a 80 caracteres tras recortar espacios', () => {
  it.each([
    ['a', v.nameTooShort],
    ['ab', undefined],
    ['a'.repeat(80), undefined],
    ['a'.repeat(81), v.nameTooLong],
    ['  a  ', v.nameTooShort],
  ])('«%s» → %s', (name, expected) => {
    expect(firstError(registerSchema.safeParse({ name, password: secret(15) }))).toBe(expected);
  });

  it('recorta los espacios de los extremos', () => {
    expect(registerSchema.parse({ name: '  Ana  ', password: secret(15) }).name).toBe('Ana');
  });
});

describe('login', () => {
  it('exige email válido y contraseña presente, sin mínimo de 15', () => {
    expect(loginSchema.safeParse({ email: 'ana@example.com', password: 'corta' }).success).toBe(true);
    expect(firstError(loginSchema.safeParse({ email: '', password: 'x' }))).toBe(v.emailRequired);
    expect(firstError(loginSchema.safeParse({ email: 'no-es-email', password: 'x' }))).toBe(v.emailInvalid);
    expect(firstError(loginSchema.safeParse({ email: 'ana@example.com', password: '' }))).toBe(v.passwordRequired);
    expect(firstError(loginSchema.safeParse({ email: 'ana@example.com', password: secret(129) }))).toBe(
      v.passwordTooLong,
    );
  });
});

describe('baja de cuenta', () => {
  it('exige la contraseña actual', () => {
    expect(firstError(deleteAccountSchema.safeParse({ currentPassword: '' }))).toBe(v.passwordRequired);
    expect(deleteAccountSchema.safeParse({ currentPassword: 'actual' }).success).toBe(true);
  });
});
