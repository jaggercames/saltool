/**
 * - 'action': written with an action (approve, reject...).
 * - 'note': a free note.
 */
export type CommentSource = 'action' | 'note';

export interface Comment {
  readonly id: string;
  readonly instanceId: string;
  /** The step the instance was on. */
  readonly stepId: string;
  readonly userId: string;
  readonly text: string;
  readonly source: CommentSource;
  /** Links an 'action' comment to its history entry. Null for notes. */
  readonly historyEntryId: string | null;
  readonly createdAt: Date;
}
