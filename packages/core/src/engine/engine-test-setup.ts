// Shared setup for the engine tests. Not part of the public API.
import type { WorkflowDefinition } from '../domain/workflow';
import { purchaseRequestV1 } from '../examples/purchase-request';
import { FixedClock } from '../in-memory/fixed-clock';
import { InMemoryInstanceRepository } from '../in-memory/in-memory-instance-repository';
import { InMemoryMembershipProvider } from '../in-memory/in-memory-membership-provider';
import { InMemoryWorkflowRepository } from '../in-memory/in-memory-workflow-repository';
import { SequentialIdGenerator } from '../in-memory/sequential-id-generator';
import { WorkflowEngine } from './workflow-engine';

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
