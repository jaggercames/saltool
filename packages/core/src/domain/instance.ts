// A concrete request running through a workflow definition.

export type InstanceStatus = 'in_progress' | 'approved' | 'rejected';

export interface ProcessInstance {
  readonly id: string;
  readonly workflowId: string;
  /** The definition version the instance started with. It never changes. */
  readonly workflowVersion: number;
  readonly currentStepId: string;
  readonly status: InstanceStatus;
  /**
   * The only user who may act on the current step, set by claim or forward.
   * Null while the instance waits in the queue of the step groups.
   */
  readonly assigneeId: string | null;
  readonly data: Record<string, unknown>;
  /**
   * Optimistic concurrency counter: starts at 1, +1 on every committed change.
   * Not to be confused with workflowVersion, which never changes.
   */
  readonly instanceVersion: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly closedAt: Date | null;
  /**
   * Set while a 'back_to_sender' return is pending: the step the instance goes
   * straight back to on resubmit. Null otherwise.
   */
  readonly comeBackToStepId: string | null;
}
