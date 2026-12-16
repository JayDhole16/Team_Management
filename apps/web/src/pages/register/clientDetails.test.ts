import { describe, expect, it } from 'vitest';
import {
  clientRegisterBody,
  emptyClientDetails,
  validateClientDetails,
  type ClientDetails,
} from './clientDetails';

const ok: ClientDetails = {
  name: 'Anita Rao',
  companyName: '',
  email: 'Anita@Acme.example ',
  phone: '',
  password: 'Mango-River-Lamp-73',
  passwordConfirm: 'Mango-River-Lamp-73',
};

describe('client registration form (Phase 19)', () => {
  it('company and phone are optional', () => {
    expect(validateClientDetails(ok)).toEqual({});
  });

  it('names every problem', () => {
    const errors = validateClientDetails({
      ...emptyClientDetails,
      phone: 'abc',
      password: 'short',
      passwordConfirm: 'other',
    });
    expect(Object.keys(errors).sort()).toEqual(['email', 'name', 'password', 'phone']);
    expect(validateClientDetails({ ...ok, passwordConfirm: 'x' }).passwordConfirm).toBe(
      'The two passwords do not match.',
    );
    expect(
      validateClientDetails({ ...ok, companyName: 'x'.repeat(121) }).companyName,
    ).toBeDefined();
  });

  it('the body leaves out empty optional fields and never carries a role', () => {
    expect(clientRegisterBody('tok', ok, 'client-2026-12-v1')).toEqual({
      token: 'tok',
      name: 'Anita Rao',
      email: 'anita@acme.example',
      password: 'Mango-River-Lamp-73',
      termsAccepted: true,
      termsVersion: 'client-2026-12-v1',
    });
    expect(
      clientRegisterBody('tok', { ...ok, companyName: ' Acme ', phone: '+91 99887 76655' }, 'v'),
    ).toMatchObject({ companyName: 'Acme', phone: '+91 99887 76655' });
  });
});
