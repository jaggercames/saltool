// Shared setup for the engine tests. Not part of the public API.
import type { WorkflowDefinition } from '../domain/workflow.js';
import { purchaseRequestV1 } from '../examples/purchase-request.js';
import { FixedClock } from '../in-memory/fixed-clock.js';
import { InMemoryInstanceRepository } from '../in-memory/in-memory-instance-repository.js';
import { InMemoryMembershipProvider } from '../in-memory/in-memory-membership-provider.js';
import { InMemoryWorkflowRepository } from '../in-memory/in-memory-workflow-repository.js';
import { SequentialIdGenerator } from '../in-memory/sequential-id-generator.js';
import { WorkflowEngine } from './workflow-engine.js';

export const t0 = new Date('2026-01-10T09:00:00Z');
export const t1 = new Date('2026-01-10T10:00:00Z');
export const t2 = new Date('2026-01-10T11:00:00Z');

/**
 * The cast:
 * - maria: opens requests, belongs to no group
 * - ana, bruno: managers
 * - carlos: finance
 * - diana: directors
 * - paula: admins (may take over any request)
 */
export function setupEngine(
  definitions: readonly WorkflowDefinition[] = [purchaseRequestV1],
  // Null means "no admin group". Not undefined: passing undefined would pick the default.
  adminGroupId: string | null = 'admins',
) {
  const clock = new FixedClock(t0);
  const workflows = new InMemoryWorkflowRepository(definitions);
  const instances = new InMemoryInstanceRepository();
  const membership = new InMemoryMembershipProvider(
    new Map([
      ['maria', []],
      ['ana', ['managers']],
      ['bruno', ['managers']],
      ['carlos', ['finance']],
      ['diana', ['directors']],
      ['paula', ['admins']],
    ]),
  );
  const engine = new WorkflowEngine({
    workflows,
    instances,
    membership,
    clock,
    ids: new SequentialIdGenerator(),
    adminGroupId: adminGroupId ?? undefined,
  });
  return { engine, clock, instances, workflows };
}

/** Maria opens a purchase request for notebooks. */
export function openRequest(engine: WorkflowEngine) {
  return engine.start({
    workflowId: 'purchase_request',
    userId: 'maria',
    data: { item: 'Notebook', quantity: 3 },
  });
}

/** The purchase request with deadlines: 60 minutes for managers, 120 for finance. */
export const timedPurchase: WorkflowDefinition = {
  id: 'timed_purchase',
  version: 1,
  name: 'Timed purchase request',
  initialStepId: 'manager_review',
  steps: [
    { id: 'manager_review', name: 'Manager review', type: 'task', allowedGroupIds: ['managers'], slaMinutes: 60 },
    { id: 'finance_review', name: 'Finance review', type: 'task', allowedGroupIds: ['finance'], slaMinutes: 120 },
    { id: 'done', name: 'Done', type: 'end', allowedGroupIds: [] },
  ],
  transitions: [
    { from: 'manager_review', to: 'finance_review', action: 'approve' },
    { from: 'finance_review', to: 'done', action: 'approve' },
  ],
};

/** `minutes` after t0 (09:00). */
export function minutesAfterT0(minutes: number): Date {
  return new Date(t0.getTime() + minutes * 60_000);
}

/** Maria opens a timed purchase request at t0. */
export function openTimedRequest(engine: WorkflowEngine) {
  return engine.start({
    workflowId: 'timed_purchase',
    userId: 'maria',
    data: { item: 'Notebook', quantity: 3 },
  });
}
