import { SaltoolError, type WorkflowProblem } from '@saltool/core';

/** Thrown by TypeOrmWorkflowRepository.publish when validateWorkflow finds problems. */
export class InvalidWorkflowError extends SaltoolError {
  readonly workflowId: string;
  readonly version: number;
  /** Every problem found, as returned by validateWorkflow. */
  readonly problems: readonly WorkflowProblem[];

  constructor(workflowId: string, version: number, problems: readonly WorkflowProblem[]) {
    const list = problems.map((problem) => problem.message).join('; ');
    super(`Workflow ${workflowId} version ${version} is invalid: ${list}`);
    this.workflowId = workflowId;
    this.version = version;
    this.problems = problems;
  }
}
