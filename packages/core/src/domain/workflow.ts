// A process definition. Published versions never change: edits create a new version.

export type StepType = 'task' | 'end';

export interface Step {
  readonly id: string;
  readonly name: string;
  readonly type: StepType;
  /** Permission groups whose members may act on this step. */
  readonly allowedGroupIds: readonly string[];
  /** Deadline in wall-clock minutes (nights and weekends count). Absent: none. */
  readonly slaMinutes?: number;
}

/** Only 'approve' for now. */
export type TransitionAction = 'approve';

export interface Transition {
  readonly from: string;
  readonly to: string;
  readonly action: TransitionAction;
}

export interface WorkflowDefinition {
  readonly id: string;
  /** Version of the whole definition. */
  readonly version: number;
  readonly name: string;
  readonly initialStepId: string;
  readonly steps: readonly Step[];
  readonly transitions: readonly Transition[];
}
