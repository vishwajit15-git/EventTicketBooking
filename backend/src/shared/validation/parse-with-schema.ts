import type { z } from 'zod';
import { ValidationError } from '../errors/app-error.js';

export type ValidationIssueCode =
  'INVALID_FORMAT' | 'INVALID_TYPE' | 'INVALID_VALUE' | 'UNRECOGNIZED_FIELD' | 'VALIDATION_RULE';

export interface ValidationIssueDetail {
  code: ValidationIssueCode;
  field: string;
  path: Array<string | number>;
  message: string;
}

function mapIssueCode(zodCode: string): ValidationIssueCode {
  switch (zodCode) {
    case 'invalid_format':
      return 'INVALID_FORMAT';
    case 'invalid_type':
      return 'INVALID_TYPE';
    case 'unrecognized_keys':
      return 'UNRECOGNIZED_FIELD';
    case 'custom':
      return 'VALIDATION_RULE';
    default:
      return 'INVALID_VALUE';
  }
}

function normalizePath(rawPath: ReadonlyArray<PropertyKey>): Array<string | number> {
  return rawPath.filter(
    (segment): segment is string | number =>
      typeof segment === 'string' || typeof segment === 'number',
  );
}

function extractFirstUnknownKey(issue: z.core.$ZodIssue): string | null {
  if ('keys' in issue && Array.isArray(issue.keys) && typeof issue.keys[0] === 'string') {
    return issue.keys[0];
  }
  return null;
}

function resolveField(issue: z.core.$ZodIssue, path: Array<string | number>): string {
  if (issue.code === 'unrecognized_keys') {
    const firstUnknownKey = extractFirstUnknownKey(issue);
    if (firstUnknownKey !== null) {
      return path.length > 0 ? `${path.join('.')}.${firstUnknownKey}` : firstUnknownKey;
    }
  }
  return path.length > 0 ? path.join('.') : '_root';
}

function resolveMessage(issue: z.core.$ZodIssue): string {
  if (issue.code === 'unrecognized_keys') {
    return 'Unknown field is not allowed.';
  }

  if (issue.code === 'invalid_type') {
    if ('input' in issue && issue.input === undefined) {
      return 'This field is required.';
    }
    if (issue.message.startsWith('Invalid input: expected ')) {
      return issue.message.endsWith(', received undefined')
        ? 'This field is required.'
        : 'Invalid value type.';
    }
  }

  return issue.message;
}

function toValidationIssueDetail(issue: z.core.$ZodIssue): ValidationIssueDetail {
  const path = normalizePath(issue.path);
  return {
    code: mapIssueCode(issue.code),
    field: resolveField(issue, path),
    path,
    message: resolveMessage(issue),
  };
}

/**
 * Parses unknown input with a Zod schema and throws a ValidationError
 * containing normalized, application-owned issue details on failure.
 */
export function parseWithSchema<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const details = parsed.error.issues.map(toValidationIssueDetail);
    throw new ValidationError('Request validation failed.', details);
  }
  return parsed.data;
}
