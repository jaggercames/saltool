// The definition ("blueprint") of a process. It never changes while instances run:
// a change creates a new version instead.

export type StepType = 'task' | 'end';

export interface Step {
  readonly id: string;
  readonly name: string;
  readonly type: StepType;
  /** Permission groups whose members may act on this step. */
  readonly allowedGroupIds: readonly string[];
  /**
   * Service level: how many minutes a request may stay on this step, counted on
   * the wall clock (nights and weekends included). A positive whole number.
   * Absent: the step has no deadline.
   */
  readonly slaMinutes?: number;
}

/** Actions that move an instance along a transition. Only 'approve' for now. */
export type TransitionAction = 'approve';

export interface Transition {
  /** Id of the step the transition leaves from. */
  readonly from: string;
  /** Id of the step the transition arrives at. */
  readonly to: string;
  readonly action: TransitionAction;
}

export interface WorkflowDefinition {
  readonly id: string;
  /** Version of the whole definition (steps + transitions together). */
  readonly version: number;
  readonly name: string;
  readonly initialStepId: string;
  readonly steps: readonly Step[];
  readonly transitions: readonly Transition[];
}
