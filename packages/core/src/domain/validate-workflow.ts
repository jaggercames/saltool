import type { WorkflowDefinition } from './workflow.js';

export type WorkflowProblemCode =
  | 'missing_initial_step'
  | 'unknown_transition_step'
  | 'end_step_has_transitions'
  | 'task_step_without_approve'
  | 'unreachable_step'
  | 'cannot_reach_end'
  | 'initial_step_is_end'
  | 'duplicate_step_id'
  | 'ambiguous_approve'
  | 'invalid_sla'
  | 'task_step_without_groups'
  | 'invalid_step_type'
  | 'invalid_version';

export interface WorkflowProblem {
  readonly code: WorkflowProblemCode;
  /** The step the problem is about. Empty for problems with the whole definition. */
  readonly stepId: string;
  /** For people. Code should use `code`. */
  readonly message: string;
}

/** 100 years. Larger values can make the deadline an invalid Date. */
const MAX_SLA_MINUTES = 100 * 365 * 24 * 60;

/** Returns every problem found. An empty list means the definition is valid. */
export function validateWorkflow(definition: WorkflowDefinition): WorkflowProblem[] {
  const problems: WorkflowProblem[] = [];
  const stepIds = definition.steps.map((step) => step.id);

  // Rule 1: the initial step exists.
  if (!stepIds.includes(definition.initialStepId)) {
    problems.push({
      code: 'missing_initial_step',
      stepId: definition.initialStepId,
      message: `Initial step ${definition.initialStepId} does not exist`,
    });
  }

  // Rule 7: the initial step is not an end step, or the request would never close.
  const initialStep = definition.steps.find((step) => step.id === definition.initialStepId);
  if (initialStep !== undefined && initialStep.type === 'end') {
    problems.push({
      code: 'initial_step_is_end',
      stepId: initialStep.id,
      message: `Initial step ${initialStep.id} is an end step: a workflow cannot start at its end`,
    });
  }

  // Rule 2: every transition starts and ends on an existing step.
  for (const transition of definition.transitions) {
    for (const stepId of [transition.from, transition.to]) {
      if (!stepIds.includes(stepId)) {
        problems.push({
          code: 'unknown_transition_step',
          stepId,
          message: `Transition ${transition.from} -> ${transition.to} uses unknown step ${stepId}`,
        });
      }
    }
  }

  for (const step of definition.steps) {
    const outgoing = definition.transitions.filter((transition) => transition.from === step.id);

    // Rule 3: nothing leaves an end step.
    if (step.type === 'end' && outgoing.length > 0) {
      problems.push({
        code: 'end_step_has_transitions',
        stepId: step.id,
        message: `End step ${step.id} has outgoing transitions`,
      });
    }

    // Rule 4: every task step has an approve transition.
    if (step.type === 'task' && !outgoing.some((transition) => transition.action === 'approve')) {
      problems.push({
        code: 'task_step_without_approve',
        stepId: step.id,
        message: `Task step ${step.id} has no approve transition`,
      });
    }
  }

  // Rule 5: every step is reachable from the initial step. Skipped without one.
  if (stepIds.includes(definition.initialStepId)) {
    const reachable = explore([definition.initialStepId], (stepId) =>
      definition.transitions.filter((t) => t.from === stepId).map((t) => t.to),
    );
    for (const step of definition.steps) {
      if (!reachable.has(step.id)) {
        problems.push({
          code: 'unreachable_step',
          stepId: step.id,
          message: `Step ${step.id} cannot be reached from the initial step`,
        });
      }
    }
  }

  // Rule 6: every task step can reach an end step (searched backward from the ends).
  const endStepIds = definition.steps.filter((step) => step.type === 'end').map((step) => step.id);
  const canFinish = explore(endStepIds, (stepId) =>
    definition.transitions.filter((t) => t.to === stepId).map((t) => t.from),
  );
  for (const step of definition.steps) {
    if (step.type === 'task' && !canFinish.has(step.id)) {
      problems.push({
        code: 'cannot_reach_end',
        stepId: step.id,
        message: `Step ${step.id} cannot reach any end step`,
      });
    }
  }

  // Rule 8: step ids are unique.
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const stepId of stepIds) {
    if (seen.has(stepId)) {
      repeated.add(stepId);
    }
    seen.add(stepId);
  }
  for (const stepId of repeated) {
    problems.push({
      code: 'duplicate_step_id',
      stepId,
      message: `Step id ${stepId} is used by more than one step`,
    });
  }

  for (const stepId of seen) {
    // Rule 9: at most one approve transition per step.
    const approvals = definition.transitions.filter(
      (t) => t.from === stepId && t.action === 'approve',
    );
    if (approvals.length > 1) {
      problems.push({
        code: 'ambiguous_approve',
        stepId,
        message: `Step ${stepId} has more than one approve transition`,
      });
    }
  }

  // Rule 10: an SLA is a whole number of minutes, from 1 to MAX_SLA_MINUTES.
  for (const step of definition.steps) {
    const minutes = step.slaMinutes;
    if (minutes === undefined) {
      continue;
    }
    if (!(Number.isInteger(minutes) && minutes > 0)) {
      problems.push({
        code: 'invalid_sla',
        stepId: step.id,
        message: `Step ${step.id} has an invalid SLA (${minutes}): it must be a whole number of minutes greater than zero`,
      });
    } else if (minutes > MAX_SLA_MINUTES) {
      problems.push({
        code: 'invalid_sla',
        stepId: step.id,
        message: `Step ${step.id} has an invalid SLA (${minutes}): it must be at most ${MAX_SLA_MINUTES} minutes (100 years)`,
      });
    }
  }

  // Rule 11: every task step has at least one group.
  for (const step of definition.steps) {
    if (step.type === 'task' && step.allowedGroupIds.length === 0) {
      problems.push({
        code: 'task_step_without_groups',
        stepId: step.id,
        message: `Task step ${step.id} has no allowed groups: nobody could claim it`,
      });
    }
  }

  // Rule 12: the type is 'task' or 'end'.
  for (const step of definition.steps) {
    if (step.type !== 'task' && step.type !== 'end') {
      problems.push({
        code: 'invalid_step_type',
        stepId: step.id,
        message: `Step ${step.id} has an invalid type (${step.type}): it must be 'task' or 'end'`,
      });
    }
  }

  // Rule 13: the version is a whole number greater than zero.
  if (!(Number.isInteger(definition.version) && definition.version > 0)) {
    problems.push({
      code: 'invalid_version',
      stepId: '',
      message: `Workflow ${definition.id} has an invalid version (${definition.version}): it must be a whole number greater than zero`,
    });
  }

  return problems;
}

/** Breadth-first search: every step reachable from `startIds`, including them. */
function explore(
  startIds: readonly string[],
  nextStepIds: (stepId: string) => string[],
): Set<string> {
  // Each step is explored once, so loops and merges are safe.
  const discovered = new Set<string>(startIds);
  // Found but not explored yet (a queue).
  const pendingExploration = [...startIds];

  let current = pendingExploration.shift();
  while (current !== undefined) {
    for (const next of nextStepIds(current)) {
      if (!discovered.has(next)) {
        discovered.add(next);
        pendingExploration.push(next);
      }
    }
    current = pendingExploration.shift();
  }
  return discovered;
}
