// One entry per action. Never edited or deleted.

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
  /** Null only for 'start'. */
  readonly fromStepId: string | null;
  readonly toStepId: string;
  readonly userId: string;
  /** Extra facts, e.g. the previous and new assignee on 'forward'. */
  readonly metadata: Record<string, unknown>;
  readonly occurredAt: Date;
}
