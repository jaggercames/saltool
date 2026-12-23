import { describe, expect, it } from 'vitest';
import { ForbiddenActionError, NoDataChangesError, NotAssigneeError } from '../domain/errors.js';
import { openRequest, setupEngine, t1 } from './engine-test-setup.js';
import type { WorkflowEngine } from './workflow-engine.js';

async function claimedByAna(engine: WorkflowEngine) {
  const request = await openRequest(engine);
  await engine.claim(request.id, { userId: 'ana' });
  return request;
}

describe('updateData', () => {
  it('the assignee changes some fields; the others stay as they were', async () => {
    const { engine, clock } = setupEngine();
    const request = await claimedByAna(engine);
    clock.setTo(t1);

    const updated = await engine.updateData(request.id, { userId: 'ana', changes: { quantity: 5 } });

    expect(updated).toEqual({
      ...request,
      assigneeId: 'ana',
      data: { item: 'Notebook', quantity: 5 },
      instanceVersion: 3,
      updatedAt: t1,
    });
  });

  it('records each change with its old and its new value', async () => {
    const { engine } = setupEngine();
    const request = await claimedByAna(engine);

    await engine.updateData(request.id, { userId: 'ana', changes: { quantity: 5 } });

    const history = await engine.getHistory(request.id);
    expect(history[2]).toMatchObject({
      action: 'update_data',
      fromStepId: 'manager_review',
      toStepId: 'manager_review',
      userId: 'ana',
      metadata: { changes: { quantity: { from: 3, to: 5 } } },
    });
  });

  it('uses null as the old value of a field that did not exist', async () => {
    const { engine } = setupEngine();
    const request = await claimedByAna(engine);

    await engine.updateData(request.id, { userId: 'ana', changes: { supplier: 'ACME' } });

    const history = await engine.getHistory(request.id);
    expect(history[2]?.metadata).toEqual({ changes: { supplier: { from: null, to: 'ACME' } } });
  });

  it('merges only top-level fields: a nested object is replaced as a whole', async () => {
    const { engine } = setupEngine();
    const request = await engine.start({
      workflowId: 'purchase_request',
      userId: 'maria',
      data: { delivery: { city: 'Recife', floor: 3 } },
    });
    await engine.claim(request.id, { userId: 'ana' });

    const updated = await engine.updateData(request.id, {
      userId: 'ana',
      changes: { delivery: { city: 'Natal' } },
    });

    expect(updated.data).toEqual({ delivery: { city: 'Natal' } });
  });

  it('saves the comment when there is one', async () => {
    const { engine } = setupEngine();
    const request = await claimedByAna(engine);

    await engine.updateData(request.id, {
      userId: 'ana',
      changes: { quantity: 5 },
      comment: 'Two more for the new hires.',
    });

    expect(await engine.getComments(request.id)).toMatchObject([
      { text: 'Two more for the new hires.', source: 'action' },
    ]);
  });

  it('throws NoDataChangesError when no field is given', async () => {
    const { engine } = setupEngine();
    const request = await claimedByAna(engine);

    await expect(engine.updateData(request.id, { userId: 'ana', changes: {} })).rejects.toThrow(
      NoDataChangesError,
    );
  });

  it('only the assignee may change the data', async () => {
    const { engine } = setupEngine();
    const request = await claimedByAna(engine);

    await expect(
      engine.updateData(request.id, { userId: 'bruno', changes: { quantity: 5 } }),
    ).rejects.toThrow(NotAssigneeError);
  });

  it('the requester may not change the data while the request is not with them', async () => {
    const { engine } = setupEngine();
    const request = await claimedByAna(engine);

    await expect(
      engine.updateData(request.id, { userId: 'maria', changes: { quantity: 5 } }),
    ).rejects.toThrow(ForbiddenActionError);
  });
});
