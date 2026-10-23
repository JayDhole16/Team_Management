import { describe, expect, it } from 'vitest';
import { IdleEventBodySchema } from './alerts';
import { CONSENT_VERSION } from './consent';
import {
  averageDescriptors,
  bestFaceDistance,
  FACE_DESCRIPTOR_LENGTH,
  FACE_MODEL_VERSION,
  faceDistance,
  FaceTemplateSchema,
  normaliseDescriptor,
  ProfilePhotoSchema,
} from './face';
import { FaceTemplateUploadBodySchema, RegisterCompleteBodySchema } from './register';

const vec = (f: (i: number) => number) =>
  Array.from({ length: FACE_DESCRIPTOR_LENGTH }, (_, i) => f(i));
const a = vec((i) => Math.sin(i));
const b = vec((i) => Math.cos(i));
const template = { modelVersion: FACE_MODEL_VERSION, descriptors: [a] };

describe('face maths', () => {
  it('normalises to unit length', () => {
    const n = normaliseDescriptor([3, 4]);
    expect(n).toEqual([0.6, 0.8]);
    expect(normaliseDescriptor([0, 0])).toEqual([0, 0]);
  });

  it('distance is 0 for the same face at any scale and up to 2 for opposite ones', () => {
    expect(
      faceDistance(
        a,
        a.map((x) => x * 7),
      ),
    ).toBeCloseTo(0, 10);
    expect(
      faceDistance(
        a,
        a.map((x) => -x),
      ),
    ).toBeCloseTo(2, 10);
    expect(faceDistance(a, b)).toBeGreaterThan(0.5);
  });

  it('refuses descriptors of different length', () => {
    expect(() => faceDistance([1, 2], [1, 2, 3])).toThrow();
  });

  it('best distance takes the closest pair of probe and look', () => {
    const near = a.map((x, i) => x + (i % 2 ? 0.01 : -0.01));
    expect(bestFaceDistance([b, near], [b.map((x) => -x), a])).toBeCloseTo(faceDistance(near, a));
    expect(bestFaceDistance([], [a])).toBe(Infinity);
  });

  it('averages frames into one normalised look', () => {
    const avg = averageDescriptors([
      [2, 0],
      [0, 2],
    ]);
    expect(avg[0]).toBeCloseTo(Math.SQRT1_2);
    expect(avg[1]).toBeCloseTo(Math.SQRT1_2);
    expect(() => averageDescriptors([])).toThrow();
  });
});

describe('FaceTemplateSchema', () => {
  it('takes one or two looks of the exact length', () => {
    expect(FaceTemplateSchema.safeParse(template).success).toBe(true);
    expect(FaceTemplateSchema.safeParse({ ...template, descriptors: [a, b] }).success).toBe(true);
    expect(FaceTemplateSchema.safeParse({ ...template, descriptors: [] }).success).toBe(false);
    expect(FaceTemplateSchema.safeParse({ ...template, descriptors: [a, b, a] }).success).toBe(
      false,
    );
    expect(FaceTemplateSchema.safeParse({ ...template, descriptors: [a.slice(1)] }).success).toBe(
      false,
    );
  });

  it('refuses NaN and unknown fields (no image can ride along)', () => {
    expect(
      FaceTemplateSchema.safeParse({ ...template, descriptors: [vec(() => Number.NaN)] }).success,
    ).toBe(false);
    expect(FaceTemplateSchema.safeParse({ ...template, image: 'x' }).success).toBe(false);
  });
});

describe('ProfilePhotoSchema', () => {
  it('accepts base64 and refuses other text or a data URL', () => {
    expect(ProfilePhotoSchema.safeParse('/9j/4AAQSkZJRg==').success).toBe(true);
    expect(ProfilePhotoSchema.safeParse('data:image/jpeg;base64,/9j/').success).toBe(false);
  });

  it('refuses more than 200 KB', () => {
    expect(ProfilePhotoSchema.safeParse('A'.repeat(300_000)).success).toBe(false);
  });
});

describe('face fields of the register and re-scan bodies', () => {
  const body = {
    token: 'tok',
    name: 'Rahul Sharma',
    email: 'rahul@example.com',
    password: 'Mango-River-Lamp-73',
    jobRoleId: '7b0f1c9e-2a8d-4c3e-9f1a-1b2c3d4e5f60',
    phone: '+91 98765 43210',
    emergencyContactName: 'Sunita Sharma',
    emergencyContactPhone: '9123456789',
    consentAccepted: true,
    consentVersion: CONSENT_VERSION,
  };

  it('needs the template and the photo together, or neither', () => {
    expect(RegisterCompleteBodySchema.safeParse(body).success).toBe(true);
    expect(
      RegisterCompleteBodySchema.safeParse({
        ...body,
        faceTemplate: template,
        profilePhoto: 'AA==',
      }).success,
    ).toBe(true);
    expect(RegisterCompleteBodySchema.safeParse({ ...body, faceTemplate: template }).success).toBe(
      false,
    );
    expect(RegisterCompleteBodySchema.safeParse({ ...body, profilePhoto: 'AA==' }).success).toBe(
      false,
    );
  });

  it('a re-scan always carries a photo', () => {
    expect(FaceTemplateUploadBodySchema.safeParse({ code: 'K7M4-Q9XB', template }).success).toBe(
      false,
    );
    expect(
      FaceTemplateUploadBodySchema.safeParse({ code: 'K7M4-Q9XB', template, profilePhoto: 'AA==' })
        .success,
    ).toBe(true);
  });
});

describe('IdleEventBodySchema', () => {
  const at = '2026-10-23T10:00:00.000Z';

  it('screenLocked only goes with NO_ACTIVITY', () => {
    expect(
      IdleEventBodySchema.safeParse({ at, reason: 'NO_ACTIVITY', screenLocked: true }).success,
    ).toBe(true);
    expect(
      IdleEventBodySchema.safeParse({ at, reason: 'NO_FACE', screenLocked: true }).success,
    ).toBe(false);
  });

  it('may carry the employee acknowledgement', () => {
    expect(
      IdleEventBodySchema.safeParse({ at, reason: 'NO_FACE', employeeAckAt: at }).success,
    ).toBe(true);
  });
});
