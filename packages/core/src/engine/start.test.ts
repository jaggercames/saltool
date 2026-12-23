import { describe, expect, it } from 'vitest';
import { WorkflowNotFoundError } from '../domain/errors.js';
import { purchaseRequestV1 } from '../examples/purchase-request.js';
import { setupEngine, t0 } from './engine-test-setup.js';

describe('start', () => {
  it('opens a request on the initial step, unclaimed, at instance version 1', async () => {
    const { engine } = setupEngine();

    const request = await engine.start({
      workflowId: 'purchase_request',
      userId: 'maria',
      data: { item: 'Notebook', quantity: 3 },
    });

    expect(request).toEqual({
      id: 'id-1',
      workflowId: 'purchase_request',
      workflowVersion: 1,
      requesterId: 'maria',
      currentStepId: 'manager_review',
      status: 'in_progress',
      assigneeId: null,
      data: { item: 'Notebook', quantity: 3 },
      instanceVersion: 1,
      createdAt: t0,
      updatedAt: t0,
      closedAt: null,
      comeBackToStepId: null,
      slaDueAt: null,
      holdReason: null,
      heldSince: null,
    });
  });

  it('records a start entry, coming from no step', async () => {
    const { engine } = setupEngine();

    const request = await engine.start({ workflowId: 'purchase_request', userId: 'maria', data: {} });

    expect(await engine.getHistory(request.id)).toEqual([
      {
        id: 'id-2',
        instanceId: request.id,
        action: 'start',
        fromStepId: null,
        toStepId: 'manager_review',
        userId: 'maria',
        metadata: {},
        occurredAt: t0,
      },
    ]);
  });

  it('uses the latest version of the workflow', async () => {
    const v2 = { ...purchaseRequestV1, version: 2 };
    const { engine } = setupEngine([purchaseRequestV1, v2]);

    const request = await engine.start({ workflowId: 'purchase_request', userId: 'maria', data: {} });

    expect(request.workflowVersion).toBe(2);
  });

  it('throws WorkflowNotFoundError for an unknown workflow', async () => {
    const { engine } = setupEngine();

    await expect(
      engine.start({ workflowId: 'vacation_request', userId: 'maria', data: {} }),
    ).rejects.toThrow(WorkflowNotFoundError);
  });

  it('throws InstanceNotFoundError when reading the history of an unknown request', async () => {
    const { engine } = setupEngine();

    await expect(engine.getHistory('nope')).rejects.toMatchObject({
      name: 'InstanceNotFoundError',
    });
  });
});
