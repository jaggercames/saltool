import { describe, expect, it } from 'vitest';
import { purchaseRequestV1 } from '../examples/purchase-request';
import { validateWorkflow } from './validate-workflow';
import type { Step, Transition } from './workflow';

const audit: Step = { id: 'audit', name: 'Audit', type: 'task', allowedGroupIds: ['auditors'] };

/** The purchase request example with extra transitions. */
function withTransitions(...extra: Transition[]) {
  return { ...purchaseRequestV1, transitions: [...purchaseRequestV1.transitions, ...extra] };
}

describe('validateWorkflow', () => {
  it('finds no problems in the purchase request example', () => {
    expect(validateWorkflow(purchaseRequestV1)).toEqual([]);
  });

  describe('rule 1: the initial step exists', () => {
    it('reports an initial step that does not exist', () => {
      const problems = validateWorkflow({ ...purchaseRequestV1, initialStepId: 'ghost' });

      expect(problems).toContainEqual({
        code: 'missing_initial_step',
        stepId: 'ghost',
        message: 'Initial step ghost does not exist',
      });
    });
  });

  describe('rule 2: transitions point to existing steps', () => {
    it('reports a transition that points to an unknown step', () => {
      const problems = validateWorkflow(
        withTransitions({ from: 'finance_review', to: 'ghost', action: 'approve' }),
      );

      expect(problems).toContainEqual({
        code: 'unknown_transition_step',
        stepId: 'ghost',
        message: 'Transition finance_review -> ghost uses unknown step ghost',
      });
    });

    it('reports a transition that leaves from an unknown step', () => {
      const problems = validateWorkflow(
        withTransitions({ from: 'ghost', to: 'done', action: 'approve' }),
      );

      expect(problems).toContainEqual(
        expect.objectContaining({ code: 'unknown_transition_step', stepId: 'ghost' }),
      );
    });
  });

  describe('rule 3: end steps have no outgoing transitions', () => {
    it('reports an end step with an outgoing transition', () => {
      const problems = validateWorkflow(
        withTransitions({ from: 'done', to: 'manager_review', action: 'approve' }),
      );

      expect(problems).toContainEqual({
        code: 'end_step_has_transitions',
        stepId: 'done',
        message: 'End step done has outgoing transitions',
      });
    });
  });

  describe('rule 4: every task step has an approve transition', () => {
    it('reports a task step without an approve transition', () => {
      const problems = validateWorkflow({
        ...purchaseRequestV1,
        steps: [...purchaseRequestV1.steps, audit],
        transitions: [...purchaseRequestV1.transitions, { from: 'finance_review', to: 'audit', action: 'approve' }],
      });

      expect(problems).toContainEqual({
        code: 'task_step_without_approve',
        stepId: 'audit',
        message: 'Task step audit has no approve transition',
      });
    });
  });

  describe('rule 5: every step can be reached from the initial step', () => {
    it('reports a step no transition leads to', () => {
      const problems = validateWorkflow({
        ...purchaseRequestV1,
        steps: [...purchaseRequestV1.steps, audit],
        transitions: [...purchaseRequestV1.transitions, { from: 'audit', to: 'done', action: 'approve' }],
      });

      expect(problems).toEqual([
        {
          code: 'unreachable_step',
          stepId: 'audit',
          message: 'Step audit cannot be reached from the initial step',
        },
      ]);
    });

    it('does not report a step twice when two paths lead to it', () => {
      // start -> a -> end and start -> b -> end: "end" is discovered twice.
      const problems = validateWorkflow({
        id: 'fork',
        version: 1,
        name: 'Fork',
        initialStepId: 'start',
        steps: [
          { id: 'start', name: 'Start', type: 'task', allowedGroupIds: ['managers'] },
          { id: 'a', name: 'A', type: 'task', allowedGroupIds: ['managers'] },
          { id: 'b', name: 'B', type: 'task', allowedGroupIds: ['managers'] },
          { id: 'end', name: 'End', type: 'end', allowedGroupIds: [] },
        ],
        transitions: [
          { from: 'start', to: 'a', action: 'approve' },
          { from: 'start', to: 'b', action: 'approve' },
          { from: 'a', to: 'end', action: 'approve' },
          { from: 'b', to: 'end', action: 'approve' },
        ],
      });

      expect(problems).toEqual([]);
    });

    it('skips this rule when the initial step does not exist', () => {
      const problems = validateWorkflow({ ...purchaseRequestV1, initialStepId: 'ghost' });

      expect(problems.map((problem) => problem.code)).toEqual(['missing_initial_step']);
    });
  });

  describe('rule 6: every task step can reach an end step', () => {
    it('reports task steps caught in a loop with no way out', () => {
      // manager_review <-> finance_review, and nothing leads to done.
      const problems = validateWorkflow({
        ...purchaseRequestV1,
        transitions: [
          { from: 'manager_review', to: 'finance_review', action: 'approve' },
          { from: 'finance_review', to: 'manager_review', action: 'approve' },
        ],
      });

      expect(problems).toEqual([
        {
          code: 'unreachable_step',
          stepId: 'done',
          message: 'Step done cannot be reached from the initial step',
        },
        {
          code: 'cannot_reach_end',
          stepId: 'manager_review',
          message: 'Step manager_review cannot reach any end step',
        },
        {
          code: 'cannot_reach_end',
          stepId: 'finance_review',
          message: 'Step finance_review cannot reach any end step',
        },
      ]);
    });

    it('accepts a loop that has a way out', () => {
      const problems = validateWorkflow(
        withTransitions({ from: 'finance_review', to: 'manager_review', action: 'approve' }),
      );

      expect(problems).toEqual([]);
    });
  });

  describe('rule 7: the initial step is not an end step', () => {
    it('reports a workflow that would start already at its end', () => {
      // Every other rule passes, yet a request started here could never move or close.
      const problems = validateWorkflow({
        id: 'only_end',
        version: 1,
        name: 'Only end',
        initialStepId: 'done',
        steps: [{ id: 'done', name: 'Done', type: 'end', allowedGroupIds: [] }],
        transitions: [],
      });

      expect(problems).toEqual([
        {
          code: 'initial_step_is_end',
          stepId: 'done',
          message: 'Initial step done is an end step: a workflow cannot start at its end',
        },
      ]);
    });
  });

  it('reports every problem at once, not only the first one', () => {
    const problems = validateWorkflow({
      ...withTransitions({ from: 'done', to: 'ghost', action: 'approve' }),
      initialStepId: 'nowhere',
    });

    const codes = problems.map((problem) => problem.code);
    expect(codes).toContain('missing_initial_step');
    expect(codes).toContain('unknown_transition_step');
    expect(codes).toContain('end_step_has_transitions');
  });
});
