import { describe, expect, it } from 'vitest';
import { SequentialIdGenerator } from './sequential-id-generator';

describe('SequentialIdGenerator', () => {
  it('creates ids in sequence', () => {
    const ids = new SequentialIdGenerator();

    expect(ids.next()).toBe('id-1');
    expect(ids.next()).toBe('id-2');
    expect(ids.next()).toBe('id-3');
  });
});
