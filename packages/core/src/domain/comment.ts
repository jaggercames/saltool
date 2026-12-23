// Comments live in their own collection: a step may receive many of them.

/**
 * Where a comment came from:
 * - 'action': the comment written when concluding an action (approve, reject...)
 * - 'note': a free note written while the instance sits on a step
 */
export type CommentSource = 'action' | 'note';

export interface Comment {
  readonly id: string;
  readonly instanceId: string;
  /** The step the instance was on when the comment was written. */
  readonly stepId: string;
  readonly userId: string;
  readonly text: string;
  readonly source: CommentSource;
  /** Links an 'action' comment to its history entry. Null for notes. */
  readonly historyEntryId: string | null;
  readonly createdAt: Date;
}
