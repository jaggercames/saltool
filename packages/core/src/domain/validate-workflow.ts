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
  | 'invalid_sla';

export interface WorkflowProblem {
  readonly code: WorkflowProblemCode;
  /** The step the problem is about. Lets an editor highlight it. */
  readonly stepId: string;
  /** In English, for people. Code should rely on `code`. */
  readonly message: string;
}

/**
 * Checks a workflow definition before it is published.
 * Returns every problem found; an empty list means the definition is valid.
 * Pure function: it reads only its argument.
 */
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

  // Rule 7: a request must start somewhere it can be worked on. Started on an end
  // step, it would be in progress forever: nobody may claim it, nothing leads out.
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

    // Rule 3: an end step is the end: nothing leaves it.
    if (step.type === 'end' && outgoing.length > 0) {
      problems.push({
        code: 'end_step_has_transitions',
        stepId: step.id,
        message: `End step ${step.id} has outgoing transitions`,
      });
    }

    // Rule 4: a task step must have somewhere to go when approved.
    if (step.type === 'task' && !outgoing.some((transition) => transition.action === 'approve')) {
      problems.push({
        code: 'task_step_without_approve',
        stepId: step.id,
        message: `Task step ${step.id} has no approve transition`,
      });
    }
  }

  // Rule 5: walking forward from the initial step, every step is found.
  // Skipped without an initial step: every step would be reported, which only adds noise.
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

  // Rule 6: walking BACKWARD from the end steps (following transitions from `to` to
  // `from`), every task step is found. A task step that is not found can never finish.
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

  // Rule 8: step ids are unique. Each repeated id is reported once.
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
    // Rule 9: approving must lead to exactly one place.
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

  // Rule 10: an SLA, when present, is a whole number of minutes greater than zero.
  for (const step of definition.steps) {
    const minutes = step.slaMinutes;
    if (minutes !== undefined && !(Number.isInteger(minutes) && minutes > 0)) {
      problems.push({
        code: 'invalid_sla',
        stepId: step.id,
        message: `Step ${step.id} has an invalid SLA (${minutes}): it must be a whole number of minutes greater than zero`,
      });
    }
  }

  return problems;
}

/**
 * Breadth-first search (BFS): every step that can be found from `startIds`
 * by repeatedly following `nextStepIds`. The start steps are included.
 */
function explore(
  startIds: readonly string[],
  nextStepIds: (stepId: string) => string[],
): Set<string> {
  // Every step found so far. Checked before adding, so no step is explored twice:
  // this is what stops loops (A -> B -> A) and merges (A -> C, B -> C).
  const discovered = new Set<string>(startIds);
  // Steps found whose own transitions we have not followed yet. First in, first out.
  const pendingExploration = [...startIds];

  let current = pendingExploration.shift();
  while (current !== undefined) {
    for (const next of nextStepIds(current)) {
      if (!discovered.has(next)) {
        discovered.add(next);
        pendingExploration.push(next);
      }
    }
    current = pendingExploration.shift(); // undefined when nothing is left: the search ends
  }
  return discovered;
}
