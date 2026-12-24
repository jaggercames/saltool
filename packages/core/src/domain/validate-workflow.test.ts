import { describe, expect, it } from 'vitest';
import { purchaseRequestV1 } from '../examples/purchase-request.js';
import { validateWorkflow } from './validate-workflow.js';
import type { Step, StepType, Transition } from './workflow.js';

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

      // Only the two approve transitions of "start" are a problem.
      expect(problems.map((problem) => problem.code)).toEqual(['ambiguous_approve']);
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

      // Rule 6 accepts the loop, but finance_review has two approve transitions.
      expect(problems.map((problem) => problem.code)).toEqual(['ambiguous_approve']);
    });
  });

  describe('rule 7: the initial step is not an end step', () => {
    it('reports a workflow that would start already at its end', () => {
      // Every other rule passes, yet the request could never close.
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

  describe('rule 8: step ids are unique', () => {
    it('reports each repeated id once', () => {
      const problems = validateWorkflow({
        ...purchaseRequestV1,
        steps: [
          ...purchaseRequestV1.steps,
          { id: 'finance_review', name: 'Finance review again', type: 'task', allowedGroupIds: ['finance'] },
          { id: 'finance_review', name: 'And again', type: 'task', allowedGroupIds: ['finance'] },
        ],
      });

      expect(problems).toEqual([
        {
          code: 'duplicate_step_id',
          stepId: 'finance_review',
          message: 'Step id finance_review is used by more than one step',
        },
      ]);
    });
  });

  describe('rule 9: a step has at most one approve transition', () => {
    it('reports a step whose approval could go two ways', () => {
      const problems = validateWorkflow({
        ...purchaseRequestV1,
        steps: [...purchaseRequestV1.steps, audit],
        transitions: [
          ...purchaseRequestV1.transitions,
          { from: 'manager_review', to: 'audit', action: 'approve' },
          { from: 'audit', to: 'done', action: 'approve' },
        ],
      });

      expect(problems).toEqual([
        {
          code: 'ambiguous_approve',
          stepId: 'manager_review',
          message: 'Step manager_review has more than one approve transition',
        },
      ]);
    });
  });

  describe('rule 10: an SLA is a positive whole number of minutes', () => {
    function withManagerSla(slaMinutes: number) {
      return {
        ...purchaseRequestV1,
        steps: purchaseRequestV1.steps.map((step) =>
          step.id === 'manager_review' ? { ...step, slaMinutes } : step,
        ),
      };
    }

    it('accepts a positive whole number of minutes', () => {
      expect(validateWorkflow(withManagerSla(90))).toEqual([]);
    });

    for (const slaMinutes of [0, -5, 1.5, Number.NaN]) {
      it(`reports ${slaMinutes} minutes`, () => {
        expect(validateWorkflow(withManagerSla(slaMinutes))).toEqual([
          {
            code: 'invalid_sla',
            stepId: 'manager_review',
            message: `Step manager_review has an invalid SLA (${slaMinutes}): it must be a whole number of minutes greater than zero`,
          },
        ]);
      });
    }

    it('accepts up to 100 years of minutes', () => {
      expect(validateWorkflow(withManagerSla(52_560_000))).toEqual([]);
    });

    it('reports an SLA so long that its deadline would be an invalid date', () => {
      // A whole number, but the deadline would be an invalid Date.
      expect(validateWorkflow(withManagerSla(1e15))).toEqual([
        {
          code: 'invalid_sla',
          stepId: 'manager_review',
          message:
            'Step manager_review has an invalid SLA (1000000000000000): it must be at most 52560000 minutes (100 years)',
        },
      ]);
    });
  });

  describe('rule 11: every task step has at least one group', () => {
    it('reports a task step nobody may claim', () => {
      const problems = validateWorkflow({
        ...purchaseRequestV1,
        steps: purchaseRequestV1.steps.map((step) =>
          step.id === 'manager_review' ? { ...step, allowedGroupIds: [] } : step,
        ),
      });

      expect(problems).toEqual([
        {
          code: 'task_step_without_groups',
          stepId: 'manager_review',
          message: 'Task step manager_review has no allowed groups: nobody could claim it',
        },
      ]);
    });

    it('accepts end steps without groups', () => {
      const endSteps = purchaseRequestV1.steps.filter((step) => step.type === 'end');
      expect(endSteps.every((step) => step.allowedGroupIds.length === 0)).toBe(true);
      expect(validateWorkflow(purchaseRequestV1)).toEqual([]);
    });
  });

  describe("rule 12: a step type is 'task' or 'end'", () => {
    it('reports any other type, even one that only differs in case', () => {
      const problems = validateWorkflow({
        ...purchaseRequestV1,
        steps: purchaseRequestV1.steps.map((step) =>
          step.type === 'end' ? { ...step, type: 'End' as unknown as StepType } : step,
        ),
      });

      expect(problems).toContainEqual({
        code: 'invalid_step_type',
        stepId: 'done',
        message: "Step done has an invalid type (End): it must be 'task' or 'end'",
      });
    });
  });

  describe('rule 13: the version is a whole number greater than zero', () => {
    for (const version of [0, -1, 1.5, Number.NaN]) {
      it(`reports version ${version}`, () => {
        expect(validateWorkflow({ ...purchaseRequestV1, version })).toEqual([
          {
            code: 'invalid_version',
            stepId: '',
            message: `Workflow purchase_request has an invalid version (${version}): it must be a whole number greater than zero`,
          },
        ]);
      });
    }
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
