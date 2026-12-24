/** The groups a user belongs to. Users and groups live in the host application. */
export interface MembershipProvider {
  /** Returns an empty list for an unknown user. */
  getGroupIds(userId: string): Promise<readonly string[]>;
}
