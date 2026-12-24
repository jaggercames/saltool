// A concrete request running through a workflow definition.

export type InstanceStatus = 'in_progress' | 'approved' | 'rejected' | 'cancelled';

/**
 * Why the SLA clock is stopped:
 * - 'paused': the assignee paused it.
 * - 'awaiting_requester': the requester must correct the request.
 */
export type HoldReason = 'paused' | 'awaiting_requester';

export interface ProcessInstance {
  readonly id: string;
  readonly workflowId: string;
  /** The definition version it started on. Never changes. */
  readonly workflowVersion: number;
  /** Who opened the request. Never changes. */
  readonly requesterId: string;
  readonly currentStepId: string;
  readonly status: InstanceStatus;
  /** The only user who may act on the current step. Null while in the queue. */
  readonly assigneeId: string | null;
  readonly data: Record<string, unknown>;
  /** Optimistic concurrency counter: starts at 1, +1 on every change. */
  readonly instanceVersion: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly closedAt: Date | null;
  /** During a 'back_to_sender' detour, the step resubmit goes back to. */
  readonly comeBackToStepId: string | null;
  /** Deadline of the current step. Null without SLA or when closed. */
  readonly slaDueAt: Date | null;
  /** Why the SLA clock is stopped. Null while it runs. */
  readonly holdReason: HoldReason | null;
  /** Since when the SLA clock is stopped. Null while it runs. */
  readonly heldSince: Date | null;
}
