import type { MembershipProvider } from '../ports/membership-provider.js';

/** Groups per user, kept in a Map. For tests and examples. */
export class InMemoryMembershipProvider implements MembershipProvider {
  private readonly groupsByUser: ReadonlyMap<string, readonly string[]>;

  constructor(groupsByUser: ReadonlyMap<string, readonly string[]>) {
    this.groupsByUser = groupsByUser;
  }

  async getGroupIds(userId: string): Promise<readonly string[]> {
    return this.groupsByUser.get(userId) ?? [];
  }
}
