// One entry per action. Entries are append-only: they are never edited or deleted.

export type ActionType =
  | 'start'
  | 'claim'
  | 'release'
  | 'approve'
  | 'reject'
  | 'forward'
  | 'return'
  | 'resubmit'
  | 'take_over'
  | 'update_data'
  | 'return_to_requester'
  | 'pause'
  | 'resume'
  | 'cancel';

export interface HistoryEntry {
  readonly id: string;
  readonly instanceId: string;
  readonly action: ActionType;
  /** Null only for 'start': the instance did not come from any step. */
  readonly fromStepId: string | null;
  readonly toStepId: string;
  /** Who executed the action. */
  readonly userId: string;
  /** Extra facts about the action, e.g. previous and new assignee on 'forward'. */
  readonly metadata: Record<string, unknown>;
  readonly occurredAt: Date;
}
