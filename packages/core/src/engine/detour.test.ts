import { describe, expect, it } from 'vitest';
import { CommentRequiredError, NoDetourPendingError, NotAssigneeError } from '../domain/errors.js';
import type { WorkflowDefinition } from '../domain/workflow.js';
import { openRequest, setupEngine } from './engine-test-setup.js';
import type { WorkflowEngine } from './workflow-engine.js';

// Three reviews, so a detour has something to skip.
const bigPurchase: WorkflowDefinition = {
  id: 'big_purchase',
  version: 1,
  name: 'Big purchase',
  initialStepId: 'manager_review',
  steps: [
    { id: 'manager_review', name: 'Manager review', type: 'task', allowedGroupIds: ['managers'] },
    { id: 'finance_review', name: 'Finance review', type: 'task', allowedGroupIds: ['finance'] },
    { id: 'director_review', name: 'Director review', type: 'task', allowedGroupIds: ['directors'] },
    { id: 'done', name: 'Done', type: 'end', allowedGroupIds: [] },
  ],
  transitions: [
    { from: 'manager_review', to: 'finance_review', action: 'approve' },
    { from: 'finance_review', to: 'director_review', action: 'approve' },
    { from: 'director_review', to: 'done', action: 'approve' },
  ],
};

/** Manager and finance approved; Diana, a director, holds the request. */
async function onDirectorClaimedByDiana(engine: WorkflowEngine) {
  const request = await engine.start({ workflowId: 'big_purchase', userId: 'maria', data: {} });
  await engine.claim(request.id, { userId: 'ana' });
  await engine.approve(request.id, { userId: 'ana' });
  await engine.claim(request.id, { userId: 'carlos' });
  await engine.approve(request.id, { userId: 'carlos' });
  await engine.claim(request.id, { userId: 'diana' });
  return request;
}

/** Diana sends the request back to the manager, expecting it straight back. */
async function onDetourToManager(engine: WorkflowEngine) {
  const request = await onDirectorClaimedByDiana(engine);
  await engine.returnTo(request.id, {
    userId: 'diana',
    toStepId: 'manager_review',
    mode: 'back_to_sender',
    comment: 'Which cost center pays for this?',
  });
  return request;
}

const resubmitByAna = { userId: 'ana', comment: 'Cost center 42.' } as const;

describe('returnTo with back_to_sender', () => {
  it('sends the request back to the queue and remembers where to come back', async () => {
    const { engine } = setupEngine([bigPurchase]);
    const request = await onDetourToManager(engine);

    const stored = await engine.getHistory(request.id);
    const returned = stored[stored.length - 1];
    expect(returned).toMatchObject({
      action: 'return',
      fromStepId: 'director_review',
      toStepId: 'manager_review',
      metadata: { mode: 'back_to_sender' },
    });
  });

  it('leaves the request on the target step, unclaimed, with comeBackToStepId set', async () => {
    const { engine, instances } = setupEngine([bigPurchase]);
    const request = await onDetourToManager(engine);

    expect(await instances.get(request.id)).toMatchObject({
      currentStepId: 'manager_review',
      assigneeId: null,
      comeBackToStepId: 'director_review',
    });
  });
});

describe('during a detour', () => {
  it('a manager can claim the request', async () => {
    const { engine } = setupEngine([bigPurchase]);
    const request = await onDetourToManager(engine);

    const claimed = await engine.claim(request.id, { userId: 'ana' });

    expect(claimed.assigneeId).toBe('ana');
  });

  it('approve is refused with DetourPendingError', async () => {
    const { engine } = setupEngine([bigPurchase]);
    const request = await onDetourToManager(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await expect(engine.approve(request.id, { userId: 'ana' })).rejects.toMatchObject({
      name: 'DetourPendingError',
      action: 'approve',
      comeBackToStepId: 'director_review',
    });
  });

  it('returnTo, forward and release are refused with DetourPendingError', async () => {
    const { engine } = setupEngine([bigPurchase]);
    const request = await onDetourToManager(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await expect(
      engine.returnTo(request.id, {
        userId: 'ana',
        toStepId: 'manager_review',
        mode: 'follow_flow',
        comment: 'Again.',
      }),
    ).rejects.toMatchObject({ name: 'DetourPendingError', action: 'return' });
    await expect(
      engine.forward(request.id, { userId: 'ana', toUserId: 'bruno' }),
    ).rejects.toMatchObject({ name: 'DetourPendingError', action: 'forward' });
    await expect(
      engine.release(request.id, { userId: 'ana', comment: 'Not me.' }),
    ).rejects.toMatchObject({ name: 'DetourPendingError', action: 'release' });
  });

  it('reject closes the request and clears the detour', async () => {
    const { engine } = setupEngine([bigPurchase]);
    const request = await onDetourToManager(engine);
    await engine.claim(request.id, { userId: 'ana' });

    const rejected = await engine.reject(request.id, { userId: 'ana', comment: 'Cancelled.' });

    expect(rejected).toMatchObject({ status: 'rejected', comeBackToStepId: null });
  });
});

describe('resubmit', () => {
  it('sends the request straight back to the step that returned it, into its queue', async () => {
    const { engine } = setupEngine([bigPurchase]);
    const request = await onDetourToManager(engine);
    await engine.claim(request.id, { userId: 'ana' });

    const resubmitted = await engine.resubmit(request.id, resubmitByAna);

    expect(resubmitted).toMatchObject({
      currentStepId: 'director_review', // finance_review is skipped
      status: 'in_progress',
      assigneeId: null,
      comeBackToStepId: null,
    });
  });

  it('records a resubmit entry with its required comment', async () => {
    const { engine, instances } = setupEngine([bigPurchase]);
    const request = await onDetourToManager(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await engine.resubmit(request.id, resubmitByAna);

    const history = await engine.getHistory(request.id);
    const last = history[history.length - 1];
    expect(last).toMatchObject({
      action: 'resubmit',
      fromStepId: 'manager_review',
      toStepId: 'director_review',
      userId: 'ana',
    });
    const comments = await instances.getComments(request.id);
    expect(comments[comments.length - 1]).toMatchObject({
      text: 'Cost center 42.',
      historyEntryId: last?.id,
    });
  });

  it('throws CommentRequiredError without a comment', async () => {
    const { engine } = setupEngine([bigPurchase]);
    const request = await onDetourToManager(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await expect(
      engine.resubmit(request.id, { userId: 'ana', comment: '' }),
    ).rejects.toThrow(CommentRequiredError);
  });

  it('throws NoDetourPendingError when there is nothing to come back to', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await expect(engine.resubmit(request.id, resubmitByAna)).rejects.toThrow(
      NoDetourPendingError,
    );
  });

  it('throws NotAssigneeError when nobody has claimed the request', async () => {
    const { engine } = setupEngine([bigPurchase]);
    const request = await onDetourToManager(engine);

    await expect(engine.resubmit(request.id, resubmitByAna)).rejects.toThrow(NotAssigneeError);
  });

  it('after the detour the trail is intact: the director can still return to finance', async () => {
    const { engine } = setupEngine([bigPurchase]);
    const request = await onDetourToManager(engine);
    await engine.claim(request.id, { userId: 'ana' });
    await engine.resubmit(request.id, resubmitByAna);
    await engine.claim(request.id, { userId: 'diana' });

    const returned = await engine.returnTo(request.id, {
      userId: 'diana',
      toStepId: 'finance_review',
      mode: 'follow_flow',
      comment: 'Finance, please check the new cost center.',
    });

    expect(returned.currentStepId).toBe('finance_review');
  });

  it('after the detour the normal flow continues to the end', async () => {
    const { engine } = setupEngine([bigPurchase]);
    const request = await onDetourToManager(engine);
    await engine.claim(request.id, { userId: 'ana' });
    await engine.resubmit(request.id, resubmitByAna);
    await engine.claim(request.id, { userId: 'diana' });

    const closed = await engine.approve(request.id, { userId: 'diana' });

    expect(closed).toMatchObject({ currentStepId: 'done', status: 'approved' });
  });
});
