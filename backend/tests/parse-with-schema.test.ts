import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ValidationError } from '../src/shared/errors/app-error.js';
import {
  parseWithSchema,
  type ValidationIssueDetail,
} from '../src/shared/validation/parse-with-schema.js';

function assertNormalizedShape(details: ValidationIssueDetail[]): void {
  expect(details.length).toBeGreaterThan(0);
  for (const issue of details) {
    expect(Object.keys(issue).sort()).toEqual(['code', 'field', 'message', 'path']);
  }
}

function catchValidationDetails(fn: () => unknown): ValidationIssueDetail[] {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(ValidationError);
    const validationErr = err as ValidationError;
    const details = validationErr.details as ValidationIssueDetail[];
    assertNormalizedShape(details);
    return details;
  }
  throw new Error('Expected ValidationError to be thrown');
}

describe('parseWithSchema', () => {
  it('returns parsed data when input is valid', () => {
    const schema = z.strictObject({ name: z.string().trim().min(1) });
    expect(parseWithSchema(schema, { name: '  Alice  ' })).toEqual({ name: 'Alice' });
  });

  it('maps invalid email and invalid UUID to INVALID_FORMAT without Zod internal metadata', () => {
    const emailSchema = z.strictObject({ email: z.email('Invalid email format') });
    const emailDetails = catchValidationDetails(() =>
      parseWithSchema(emailSchema, { email: 'not-an-email' }),
    );
    expect(emailDetails).toEqual([
      {
        code: 'INVALID_FORMAT',
        field: 'email',
        path: ['email'],
        message: 'Invalid email format',
      },
    ]);

    const uuidSchema = z.strictObject({ id: z.uuid('Invalid ID format') });
    const uuidDetails = catchValidationDetails(() => parseWithSchema(uuidSchema, { id: 'bad-id' }));
    expect(uuidDetails).toEqual([
      {
        code: 'INVALID_FORMAT',
        field: 'id',
        path: ['id'],
        message: 'Invalid ID format',
      },
    ]);
  });

  it('maps missing required field to INVALID_TYPE and unmapped constraint (too_small) to INVALID_VALUE', () => {
    const schema = z.strictObject({
      name: z.string(),
      password: z.string().min(8, 'Password must be at least 8 characters'),
    });

    const missingDetails = catchValidationDetails(() =>
      parseWithSchema(schema, { password: 'password123' }),
    );
    expect(missingDetails).toEqual([
      {
        code: 'INVALID_TYPE',
        field: 'name',
        path: ['name'],
        message: 'This field is required.',
      },
    ]);

    const tooSmallDetails = catchValidationDetails(() =>
      parseWithSchema(schema, { name: 'Alice', password: 'short' }),
    );
    expect(tooSmallDetails).toEqual([
      {
        code: 'INVALID_VALUE',
        field: 'password',
        path: ['password'],
        message: 'Password must be at least 8 characters',
      },
    ]);
  });

  it('maps unknown object properties to UNRECOGNIZED_FIELD using the first unknown key as field', () => {
    const schema = z.strictObject({ name: z.string() });
    const details = catchValidationDetails(() =>
      parseWithSchema(schema, { name: 'Alice', extraOne: true, extraTwo: false }),
    );
    expect(details).toEqual([
      {
        code: 'UNRECOGNIZED_FIELD',
        field: 'extraOne',
        path: [],
        message: 'Unknown field is not allowed.',
      },
    ]);
  });

  it('combines parent path and first unknown key for nested strict objects without mutating path', () => {
    const schema = z.strictObject({
      profile: z.strictObject({
        name: z.string(),
      }),
    });
    const details = catchValidationDetails(() =>
      parseWithSchema(schema, {
        profile: { name: 'Alice', unexpectedField: 'value' },
      }),
    );
    expect(details).toEqual([
      {
        code: 'UNRECOGNIZED_FIELD',
        field: 'profile.unexpectedField',
        path: ['profile'],
        message: 'Unknown field is not allowed.',
      },
    ]);
  });

  it('maps custom cross-field and root-level refinements to VALIDATION_RULE with _root fallback', () => {
    const crossFieldSchema = z
      .strictObject({ minPrice: z.number(), maxPrice: z.number() })
      .superRefine((data, ctx) => {
        if (data.minPrice > data.maxPrice) {
          ctx.addIssue({
            code: 'custom',
            path: ['minPrice'],
            message: 'minPrice must be less than or equal to maxPrice',
          });
        }
      });

    const crossDetails = catchValidationDetails(() =>
      parseWithSchema(crossFieldSchema, { minPrice: 100, maxPrice: 10 }),
    );
    expect(crossDetails).toEqual([
      {
        code: 'VALIDATION_RULE',
        field: 'minPrice',
        path: ['minPrice'],
        message: 'minPrice must be less than or equal to maxPrice',
      },
    ]);

    const rootSchema = z.strictObject({ a: z.number() }).refine((v) => v.a > 0, 'Must be positive');
    const rootDetails = catchValidationDetails(() => parseWithSchema(rootSchema, { a: 0 }));
    expect(rootDetails).toEqual([
      {
        code: 'VALIDATION_RULE',
        field: '_root',
        path: [],
        message: 'Must be positive',
      },
    ]);
  });
});
