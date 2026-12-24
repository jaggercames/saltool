// Runtime checks for input. Types vanish at runtime, so these take `unknown`.

import { InvalidInputError } from './errors.js';

/** Non-empty string. Some ORMs drop a filter whose value is undefined or null. */
export function checkId(field: string, value: unknown): void {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new InvalidInputError(field, 'it must be a non-empty string');
  }
}

/** Whole number greater than zero. */
export function checkVersion(value: unknown, field = 'version'): void {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new InvalidInputError(field, 'it must be a whole number greater than zero');
  }
}

/**
 * Plain object, without an own `__proto__` key: JSON.parse creates one, and a later
 * Object.assign would treat it as the prototype.
 */
export function checkData(field: string, value: unknown): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new InvalidInputError(field, 'it must be a plain object');
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new InvalidInputError(field, 'it must be a plain object');
  }
  if (Object.hasOwn(value, '__proto__')) {
    throw new InvalidInputError(field, 'the field name __proto__ is not allowed');
  }
}
