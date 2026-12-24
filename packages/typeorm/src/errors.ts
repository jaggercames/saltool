import { SaltoolError, type WorkflowProblem } from '@saltool/core';

/** publish was called with a definition that validateWorkflow rejects. */
export class InvalidWorkflowError extends SaltoolError {
  readonly workflowId: string;
  readonly version: number;
  readonly problems: readonly WorkflowProblem[];

  constructor(workflowId: string, version: number, problems: readonly WorkflowProblem[]) {
    const list = problems.map((problem) => problem.message).join('; ');
    super(`Workflow ${workflowId} version ${version} is invalid: ${list}`);
    this.workflowId = workflowId;
    this.version = version;
    this.problems = problems;
  }
}
