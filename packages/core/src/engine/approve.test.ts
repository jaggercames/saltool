import { describe, expect, it } from 'vitest';
import {
  ForbiddenActionError,
  InstanceClosedError,
  InvalidTransitionError,
  NotAssigneeError,
  StepNotFoundError,
} from '../domain/errors.js';
import type { WorkflowDefinition } from '../domain/workflow.js';
import { purchaseRequestV1 } from '../examples/purchase-request.js';
import { openRequest, setupEngine, t1, t2 } from './engine-test-setup.js';

describe('approve', () => {
  it('the assignee approves and the request moves to the next step, unclaimed', async () => {
    const { engine, clock } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    clock.setTo(t1);

    const approved = await engine.approve(request.id, { userId: 'ana' });

    expect(approved).toEqual({
      ...request,
      currentStepId: 'finance_review',
      status: 'in_progress',
      assigneeId: null,
      instanceVersion: 3,
      updatedAt: t1,
    });
  });

  it('records an approve entry from the old step to the new one', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await engine.approve(request.id, { userId: 'ana' });

    const history = await engine.getHistory(request.id);
    expect(history[2]).toMatchObject({
      action: 'approve',
      fromStepId: 'manager_review',
      toStepId: 'finance_review',
      userId: 'ana',
    });
  });

  it('approving the last task closes the request as approved', async () => {
    const { engine, clock } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    await engine.approve(request.id, { userId: 'ana' });
    await engine.claim(request.id, { userId: 'carlos' });
    clock.setTo(t2);

    const closed = await engine.approve(request.id, { userId: 'carlos' });

    expect(closed).toMatchObject({
      currentStepId: 'done',
      status: 'approved',
      assigneeId: null,
      closedAt: t2,
    });
    const actions = (await engine.getHistory(request.id)).map((e) => e.action);
    expect(actions).toEqual(['start', 'claim', 'approve', 'claim', 'approve']);
  });

  it('saves the optional comment, linked to the approve entry', async () => {
    const { engine, instances } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await engine.approve(request.id, { userId: 'ana', comment: "I'm fine with that!" });

    const approveEntry = (await engine.getHistory(request.id))[2];
    expect(await instances.getComments(request.id)).toEqual([
      expect.objectContaining({
        text: "I'm fine with that!",
        source: 'action',
        stepId: 'manager_review', // where Ana wrote it
        userId: 'ana',
        historyEntryId: approveEntry?.id,
      }),
    ]);
  });

  it('treats a blank comment as no comment', async () => {
    const { engine, instances } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await engine.approve(request.id, { userId: 'ana', comment: '   ' });

    expect(await instances.getComments(request.id)).toEqual([]);
  });

  it('throws NotAssigneeError when nobody has claimed the request', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);

    await expect(engine.approve(request.id, { userId: 'ana' })).rejects.toMatchObject({
      name: 'NotAssigneeError',
      assigneeId: null,
    });
  });

  it('throws NotAssigneeError when someone else holds the request', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await expect(engine.approve(request.id, { userId: 'bruno' })).rejects.toThrow(
      NotAssigneeError,
    );
  });

  it('checks the group before the assignee: Ana gets ForbiddenActionError on the finance step', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    await engine.approve(request.id, { userId: 'ana' }); // now on finance_review, unclaimed

    await expect(engine.approve(request.id, { userId: 'ana' })).rejects.toThrow(
      ForbiddenActionError,
    );
  });

  it('throws InstanceClosedError once the request is approved', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    await engine.approve(request.id, { userId: 'ana' });
    await engine.claim(request.id, { userId: 'carlos' });
    await engine.approve(request.id, { userId: 'carlos' });

    await expect(engine.approve(request.id, { userId: 'carlos' })).rejects.toThrow(
      InstanceClosedError,
    );
  });

  it('throws InvalidTransitionError when the step has no approve transition', async () => {
    const deadEnd: WorkflowDefinition = {
      ...purchaseRequestV1,
      id: 'dead_end',
      transitions: [], // manager_review leads nowhere
    };
    const { engine } = setupEngine([deadEnd]);
    const request = await engine.start({ workflowId: 'dead_end', userId: 'maria', data: {} });
    await engine.claim(request.id, { userId: 'ana' });

    await expect(engine.approve(request.id, { userId: 'ana' })).rejects.toThrow(
      InvalidTransitionError,
    );
  });

  it('throws StepNotFoundError when a transition points to a missing step', async () => {
    const broken: WorkflowDefinition = {
      ...purchaseRequestV1,
      id: 'broken',
      transitions: [{ from: 'manager_review', to: 'board_review', action: 'approve' }],
    };
    const { engine } = setupEngine([broken]);
    const request = await engine.start({ workflowId: 'broken', userId: 'maria', data: {} });
    await engine.claim(request.id, { userId: 'ana' });

    await expect(engine.approve(request.id, { userId: 'ana' })).rejects.toThrow(StepNotFoundError);
  });

  it('follows the workflow version the request started with, even after a newer one is published', async () => {
    const { engine, workflows } = setupEngine();
    const request = await openRequest(engine); // started on v1
    // v2 skips the finance step: managers approve straight to done.
    workflows.publish({
      ...purchaseRequestV1,
      version: 2,
      transitions: [{ from: 'manager_review', to: 'done', action: 'approve' }],
    });
    await engine.claim(request.id, { userId: 'ana' });

    const approved = await engine.approve(request.id, { userId: 'ana' });

    expect(approved.currentStepId).toBe('finance_review'); // the v1 rule
  });
});
