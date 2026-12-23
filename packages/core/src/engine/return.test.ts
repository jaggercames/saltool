import { describe, expect, it } from 'vitest';
import {
  CommentRequiredError,
  ForbiddenActionError,
  NotAssigneeError,
} from '../domain/errors.js';
import type { WorkflowEngine } from './workflow-engine.js';
import { openRequest, setupEngine, t1 } from './engine-test-setup.js';

/** Maria opens, Ana approves as manager, Carlos claims it on the finance step. */
async function onFinanceClaimedByCarlos(engine: WorkflowEngine) {
  const request = await openRequest(engine);
  await engine.claim(request.id, { userId: 'ana' });
  await engine.approve(request.id, { userId: 'ana' });
  await engine.claim(request.id, { userId: 'carlos' });
  return request;
}

const backToManager = {
  userId: 'carlos',
  toStepId: 'manager_review',
  mode: 'follow_flow',
  comment: 'Please attach the supplier quote.',
} as const;

describe('returnTo', () => {
  it('the assignee returns the request to a previous step, where it waits in the queue', async () => {
    const { engine, clock } = setupEngine();
    const request = await onFinanceClaimedByCarlos(engine);
    clock.setTo(t1);

    const returned = await engine.returnTo(request.id, backToManager);

    expect(returned).toEqual({
      ...request,
      currentStepId: 'manager_review',
      status: 'in_progress',
      assigneeId: null,
      instanceVersion: 5,
      updatedAt: t1,
    });
  });

  it('records a return entry from the current step to the target, with its mode', async () => {
    const { engine } = setupEngine();
    const request = await onFinanceClaimedByCarlos(engine);

    await engine.returnTo(request.id, backToManager);

    const history = await engine.getHistory(request.id);
    expect(history[4]).toMatchObject({
      action: 'return',
      fromStepId: 'finance_review',
      toStepId: 'manager_review',
      userId: 'carlos',
      metadata: { mode: 'follow_flow' },
    });
  });

  it('saves the required comment, linked to the return entry', async () => {
    const { engine, instances } = setupEngine();
    const request = await onFinanceClaimedByCarlos(engine);

    await engine.returnTo(request.id, backToManager);

    const returnEntry = (await engine.getHistory(request.id))[4];
    expect(await instances.getComments(request.id)).toEqual([
      expect.objectContaining({
        text: 'Please attach the supplier quote.',
        source: 'action',
        stepId: 'finance_review', // where Carlos wrote it
        historyEntryId: returnEntry?.id,
      }),
    ]);
  });

  it('with follow_flow, the request goes through the flow again', async () => {
    const { engine } = setupEngine();
    const request = await onFinanceClaimedByCarlos(engine);
    await engine.returnTo(request.id, backToManager);

    await engine.claim(request.id, { userId: 'ana' });
    const approvedAgain = await engine.approve(request.id, { userId: 'ana' });

    expect(approvedAgain.currentStepId).toBe('finance_review');
  });

  it('throws CommentRequiredError without a comment', async () => {
    const { engine } = setupEngine();
    const request = await onFinanceClaimedByCarlos(engine);

    await expect(
      engine.returnTo(request.id, { ...backToManager, comment: ' ' }),
    ).rejects.toThrow(CommentRequiredError);
  });

  it('refuses to return to the current step', async () => {
    const { engine } = setupEngine();
    const request = await onFinanceClaimedByCarlos(engine);

    await expect(
      engine.returnTo(request.id, { ...backToManager, toStepId: 'finance_review' }),
    ).rejects.toMatchObject({ name: 'InvalidReturnTargetError', reason: 'current_step' });
  });

  it('refuses to return to a step the request never passed through', async () => {
    const { engine } = setupEngine();
    const request = await onFinanceClaimedByCarlos(engine);

    await expect(
      engine.returnTo(request.id, { ...backToManager, toStepId: 'done' }),
    ).rejects.toMatchObject({ name: 'InvalidReturnTargetError', reason: 'not_on_trail' });
    await expect(
      engine.returnTo(request.id, { ...backToManager, toStepId: 'board_review' }),
    ).rejects.toMatchObject({ name: 'InvalidReturnTargetError', reason: 'not_on_trail' });
  });

  it('refuses to "return" forward to a step left behind by an earlier return', async () => {
    const { engine } = setupEngine();
    const request = await onFinanceClaimedByCarlos(engine);
    await engine.returnTo(request.id, backToManager); // trail is now [manager_review]
    await engine.claim(request.id, { userId: 'ana' });

    // finance_review is in the history, but it is no longer on the route.
    await expect(
      engine.returnTo(request.id, {
        userId: 'ana',
        toStepId: 'finance_review',
        mode: 'follow_flow',
        comment: 'Skipping my own approval.',
      }),
    ).rejects.toMatchObject({ name: 'InvalidReturnTargetError', reason: 'not_on_trail' });
  });

  it('checks permissions first: Ana is not in finance and gets ForbiddenActionError', async () => {
    const { engine } = setupEngine();
    const request = await onFinanceClaimedByCarlos(engine);

    await expect(
      engine.returnTo(request.id, { ...backToManager, userId: 'ana' }),
    ).rejects.toThrow(ForbiddenActionError);
  });

  it('throws NotAssigneeError when the request is not claimed by the user', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    await engine.approve(request.id, { userId: 'ana' }); // finance_review, unclaimed

    await expect(engine.returnTo(request.id, backToManager)).rejects.toThrow(NotAssigneeError);
  });

  it('checks the comment before the target', async () => {
    const { engine } = setupEngine();
    const request = await onFinanceClaimedByCarlos(engine);

    await expect(
      engine.returnTo(request.id, { ...backToManager, toStepId: 'board_review', comment: '' }),
    ).rejects.toThrow(CommentRequiredError);
  });
});
