import {
  CONSENT_VERSION,
  FACE_DESCRIPTOR_LENGTH,
  FACE_MODEL_VERSION,
  INVALID_CODE_MESSAGE,
  RegisterCompleteBodySchema,
  type EmployeeClaim,
} from '@lk/shared';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/errors';
import { validateDetails, validateNewPassword } from './validateDetails';
import {
  EMAIL_TAKEN_MESSAGE,
  FACE_REJECTED_MESSAGE,
  buildCompleteBody,
  claimErrorMessage,
  initialWizard,
  wizardReducer,
  type Details,
  type WizardAction,
  type WizardState,
} from './wizardState';

const ROLE = '6f1c2c55-6a55-4c1b-9d55-0d6b0c0a0a10';

const claim: EmployeeClaim = {
  kind: 'EMPLOYEE',
  registrationToken: 'reg-token',
  expiresAt: '2026-10-18T10:30:00.000Z',
  deviceMode: 'PERSONAL',
  workType: 'OFFICE',
  presetJobRoleId: null,
  jobRoles: [{ id: ROLE, key: 'video_editor', label: 'Video editor', departmentId: null }],
  faceEnrollmentRequired: false,
};

const details: Details = {
  name: 'Rahul Sharma',
  email: 'rahul@example.com',
  password: 'Mango-River-Lamp-73',
  passwordConfirm: 'Mango-River-Lamp-73',
  jobRoleId: ROLE,
  phone: '+91 98765 43210',
  emergencyContactName: 'Sunita Sharma',
  emergencyContactPhone: '+91 91234 56789',
  deviceConfirmed: true,
};

const run = (...actions: WizardAction[]) => actions.reduce(wizardReducer, initialWizard);
const atFace = (): WizardState =>
  run(
    { type: 'claimed', claim },
    { type: 'details', details },
    { type: 'consent', version: CONSENT_VERSION },
  );

describe('wizardReducer', () => {
  it('goes code -> details -> consent -> face -> done', () => {
    expect(run().step).toBe('code');
    expect(run({ type: 'claimed', claim }).step).toBe('details');
    expect(run({ type: 'claimed', claim }, { type: 'details', details }).step).toBe('consent');
    expect(atFace().step).toBe('face');
    expect(
      wizardReducer(atFace(), { type: 'registered', deviceMode: 'PERSONAL', workType: 'OFFICE' })
        .step,
    ).toBe('done');
  });

  it('pre-fills and keeps the role the owner preset', () => {
    const s = run({ type: 'claimed', claim: { ...claim, presetJobRoleId: ROLE } });
    expect(s.details.jobRoleId).toBe(ROLE);
  });

  it('cannot go back to the code step (the code is used up)', () => {
    const s = run({ type: 'claimed', claim });
    expect(wizardReducer(s, { type: 'back' }).step).toBe('details');
    expect(wizardReducer(atFace(), { type: 'back' }).step).toBe('consent');
  });

  it('forgets the password and token once registered', () => {
    const done = wizardReducer(atFace(), {
      type: 'registered',
      deviceMode: 'COMPANY_MACBOOK',
      workType: 'FREELANCER',
    });
    expect(done.details.password).toBe('');
    expect(done.details.passwordConfirm).toBe('');
    expect(done.claim).toBeNull();
    expect(JSON.stringify(done)).not.toContain(details.password);
    expect(done.registeredDeviceMode).toBe('COMPANY_MACBOOK');
    expect(done.registeredWorkType).toBe('FREELANCER');
  });

  it('EMAIL_TAKEN returns to the details step with the specific message', () => {
    const s = wizardReducer(atFace(), { type: 'failed', code: 'EMAIL_TAKEN', message: 'x' });
    expect(s.step).toBe('details');
    expect(s.error).toBe(EMAIL_TAKEN_MESSAGE);
    expect(s.details.email).toBe(details.email);
  });

  it('an expired or revoked registration restarts with the generic code message', () => {
    const s = wizardReducer(atFace(), { type: 'failed', code: 'INVALID_CODE', message: 'x' });
    expect(s.step).toBe('code');
    expect(s.error).toBe(INVALID_CODE_MESSAGE);
    expect(s.claim).toBeNull();
    expect(s.details.password).toBe('');
  });

  it('a changed consent text sends the employee back to read it', () => {
    const s = wizardReducer(atFace(), { type: 'failed', code: 'CONSENT_OUTDATED', message: 'x' });
    expect(s.step).toBe('consent');
    expect(s.consentVersion).toBeNull();
  });

  it('a network failure keeps the step so Finish can be pressed again', () => {
    const s = wizardReducer(atFace(), { type: 'failed', code: 'NETWORK_ERROR', message: 'x' });
    expect(s.step).toBe('face');
    expect(s.error).toMatch(/Cannot reach the server/);
  });
});

describe('claimErrorMessage', () => {
  it('shows the same message for every kind of invalid code', () => {
    for (const err of [
      new ApiError(400, 'INVALID_CODE', 'This code is invalid or has expired.'),
      new ApiError(400, 'VALIDATION_ERROR', 'code: too long'),
      new ApiError(500, 'INTERNAL_ERROR', 'boom'),
      new Error('anything'),
    ]) {
      expect(claimErrorMessage(err)).toBe(INVALID_CODE_MESSAGE);
    }
  });

  it('explains rate limiting and network trouble (no hint about the code)', () => {
    expect(claimErrorMessage(new ApiError(429, 'RATE_LIMITED', 'x'))).toMatch(/15 minutes/);
    expect(claimErrorMessage(new ApiError(0, 'NETWORK_ERROR', 'x'))).toMatch(/Cannot reach/);
  });
});

describe('buildCompleteBody', () => {
  it('passes the strict server schema and never includes the device mode', () => {
    const body = buildCompleteBody(atFace());
    expect(RegisterCompleteBodySchema.safeParse(body).success).toBe(true);
    expect(body).not.toHaveProperty('deviceMode');
    expect(body).not.toHaveProperty('deviceConfirmed');
    expect(body).not.toHaveProperty('passwordConfirm');
  });
});

describe('validateDetails', () => {
  it('accepts good details', () => {
    expect(validateDetails(details)).toEqual({});
  });

  it('catches each problem', () => {
    const errors = validateDetails({
      ...details,
      name: 'R',
      email: 'not-an-email',
      phone: '12',
      emergencyContactName: '',
      emergencyContactPhone: 'abc',
      jobRoleId: '',
      deviceConfirmed: false,
    });
    expect(Object.keys(errors).sort()).toEqual(
      [
        'deviceConfirmed',
        'email',
        'emergencyContactName',
        'emergencyContactPhone',
        'jobRoleId',
        'name',
        'phone',
      ].sort(),
    );
  });

  it('asks a field worker for no device confirmation (no desktop agent)', () => {
    const unconfirmed = { ...details, deviceConfirmed: false };
    expect(validateDetails(unconfirmed, 'FIELD')).toEqual({});
    expect(validateDetails(unconfirmed, 'FREELANCER')).toHaveProperty('deviceConfirmed');
    expect(validateDetails(unconfirmed, 'OFFICE')).toHaveProperty('deviceConfirmed');
  });

  it('password rules: mismatch, common, contains the email name', () => {
    expect(
      validateDetails({ ...details, passwordConfirm: 'other-password-1' }).passwordConfirm,
    ).toMatch(/do not match/);
    expect(
      validateDetails({ ...details, password: 'password123', passwordConfirm: 'password123' })
        .password,
    ).toMatch(/too common/);
    expect(
      validateDetails({
        ...details,
        password: 'rahul-is-great-9',
        passwordConfirm: 'rahul-is-great-9',
      }).password,
    ).toMatch(/email name/);
  });

  it('validateNewPassword (forgot password)', () => {
    expect(validateNewPassword('a@b.com', 'short', 'short').password).toMatch(/at least 10/);
    expect(validateNewPassword('a@b.com', 'Mango-River-Lamp-73', 'x').confirm).toMatch(/match/);
    expect(validateNewPassword('a@b.com', 'Mango-River-Lamp-73', 'Mango-River-Lamp-73')).toEqual(
      {},
    );
  });
});

describe('face step', () => {
  const face = {
    template: {
      modelVersion: FACE_MODEL_VERSION,
      descriptors: [Array.from({ length: FACE_DESCRIPTOR_LENGTH }, (_, i) => Math.sin(i))],
    },
    profilePhoto: '/9j/4AAQSkZJRg==',
  };

  it('sends the scanned template and photo with the registration', () => {
    const s = wizardReducer(atFace(), { type: 'face_scanned', face });
    const body = buildCompleteBody(s);
    expect(body.faceTemplate).toEqual(face.template);
    expect(body.profilePhoto).toBe(face.profilePhoto);
    expect(RegisterCompleteBodySchema.safeParse(body).success).toBe(true);
  });

  it('without a scan, sends neither', () => {
    const body = buildCompleteBody(atFace());
    expect(body).not.toHaveProperty('faceTemplate');
    expect(body).not.toHaveProperty('profilePhoto');
  });

  it('a refused face cancels the code: back to the start with the plain message', () => {
    const s = wizardReducer(wizardReducer(atFace(), { type: 'face_scanned', face }), {
      type: 'failed',
      code: 'FACE_REJECTED',
      message: 'x',
    });
    expect(s).toMatchObject({ step: 'code', face: null, error: FACE_REJECTED_MESSAGE });
    expect(s.details.password).toBe('');
  });

  it('a bad photo or old model: scan again on the same step', () => {
    for (const code of ['BAD_PHOTO', 'FACE_MODEL_OUTDATED']) {
      const s = wizardReducer(wizardReducer(atFace(), { type: 'face_scanned', face }), {
        type: 'failed',
        code,
        message: 'Scan again',
      });
      expect(s).toMatchObject({ step: 'face', face: null, error: 'Scan again' });
    }
  });

  it('success forgets the face too', () => {
    const s = wizardReducer(wizardReducer(atFace(), { type: 'face_scanned', face }), {
      type: 'registered',
      deviceMode: 'PERSONAL',
      workType: 'OFFICE',
    });
    expect(s.face).toBeNull();
  });
});
