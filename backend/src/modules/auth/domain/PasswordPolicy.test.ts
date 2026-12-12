import { describe, expect, it } from 'vitest';

import { PasswordPolicyError } from '#src/modules/auth/domain/errors.js';
import { PasswordPolicy } from '#src/modules/auth/domain/PasswordPolicy.js';

const policy = new PasswordPolicy({ contains: (password) => password === 'passwordpassword' });
const owner = { email: 'Ana.Lopez@example.com', name: '  Ana López García  ' };

const violation = (password: string): string | null => {
  try {
    policy.check(password, owner);
    return null;
  } catch (error) {
    expect(error).toBeInstanceOf(PasswordPolicyError);
    return (error as PasswordPolicyError).violation;
  }
};

describe('PasswordPolicy (D-05)', () => {
  it('rechaza la lista común, el email y el nombre sin distinguir mayúsculas', () => {
    expect(violation('PasswordPassword')).toBe('common');
    expect(violation('ana.lopez@EXAMPLE.com')).toBe('matches_email');
    expect(violation('ANA LÓPEZ GARCÍA')).toBe('matches_name');
  });

  it('admite cualquier otra, sin reglas de composición', () => {
    expect(violation('una frase larga sin numeros')).toBeNull();
    expect(violation('ana.lopez@example.com!')).toBeNull();
  });

  it('el error es VALIDATION_ERROR con un mensaje en español', () => {
    const error = new PasswordPolicyError('common');
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.message).toBe('La contraseña es demasiado común');
  });
});
