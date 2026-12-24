import { describe, expect, it } from 'vitest';
import { checkData, checkId, checkVersion } from './check-input.js';
import { InvalidInputError } from './errors.js';

// Values a JSON body could send where the type says string.
const notAnId: unknown[] = [undefined, null, '', '   ', 123, {}, ['req-1'], true];

describe('checkId', () => {
  it('accepts a non-empty string', () => {
    expect(() => checkId('instanceId', 'req-1')).not.toThrow();
  });

  it.each(notAnId)('refuses %j, naming the field', (value) => {
    expect(() => checkId('instanceId', value)).toThrow(
      new InvalidInputError('instanceId', 'it must be a non-empty string'),
    );
  });
});

describe('checkVersion', () => {
  it('accepts a whole number greater than zero', () => {
    expect(() => checkVersion(1)).not.toThrow();
    expect(() => checkVersion(42)).not.toThrow();
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '1', undefined, null])(
    'refuses %j',
    (value) => {
      expect(() => checkVersion(value)).toThrow(
        new InvalidInputError('version', 'it must be a whole number greater than zero'),
      );
    },
  );

  it('names another field when told to', () => {
    expect(() => checkVersion(undefined, 'expectedInstanceVersion')).toThrow(
      'Invalid expectedInstanceVersion: it must be a whole number greater than zero',
    );
  });
});

describe('checkData', () => {
  it('accepts a plain object, empty or not, and one without prototype', () => {
    expect(() => checkData('data', {})).not.toThrow();
    expect(() => checkData('data', { item: 'Notebook', delivery: { city: 'Recife' } })).not.toThrow();
    expect(() => checkData('data', Object.create(null))).not.toThrow();
  });

  it.each([undefined, null, 'abc', 42, ['a'], new Date(), new Map()])('refuses %j', (value) => {
    expect(() => checkData('changes', value)).toThrow(
      new InvalidInputError('changes', 'it must be a plain object'),
    );
  });

  it('refuses an own __proto__ key, as JSON.parse creates it', () => {
    const fromJson = JSON.parse('{"__proto__": {"admin": true}, "item": "Notebook"}');

    expect(() => checkData('changes', fromJson)).toThrow(
      new InvalidInputError('changes', 'the field name __proto__ is not allowed'),
    );
  });
});
