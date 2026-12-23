import { describe, expect, it } from 'vitest';
import { InMemoryMembershipProvider } from './in-memory-membership-provider.js';

describe('InMemoryMembershipProvider', () => {
  const membership = new InMemoryMembershipProvider(
    new Map([
      ['ana', ['managers']],
      ['carlos', ['finance', 'managers']],
    ]),
  );

  it('returns the groups of a known user', async () => {
    expect(await membership.getGroupIds('carlos')).toEqual(['finance', 'managers']);
  });

  it('returns no groups for an unknown user', async () => {
    expect(await membership.getGroupIds('nobody')).toEqual([]);
  });
});
