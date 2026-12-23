import { describe, expect, it } from 'vitest';
import {
  CommentRequiredError,
  ForbiddenActionError,
  InstanceClosedError,
  InvalidForwardTargetError,
} from '../domain/errors.js';
import { openRequest, setupEngine, t1 } from './engine-test-setup.js';
import type { WorkflowEngine } from './workflow-engine.js';

const why = 'Ana left the company.';

/** Ana claimed the request and then left: it is stuck with her. */
async function onStuckWithAna(engine: WorkflowEngine) {
  const request = await openRequest(engine);
  await engine.claim(request.id, { userId: 'ana' });
  return request;
}

describe('takeOver', () => {
  it('an admin hands a stuck request to another member of the step groups', async () => {
    const { engine, clock } = setupEngine();
    const request = await onStuckWithAna(engine);
    clock.setTo(t1);

    const taken = await engine.takeOver(request.id, { userId: 'paula', toUserId: 'bruno', comment: why });

    expect(taken).toEqual({
      ...request,
      assigneeId: 'bruno',
      instanceVersion: 3,
      updatedAt: t1,
    });
  });

  it('records a take_over entry with the previous and the new assignee', async () => {
    const { engine } = setupEngine();
    const request = await onStuckWithAna(engine);

    await engine.takeOver(request.id, { userId: 'paula', toUserId: 'bruno', comment: why });

    const history = await engine.getHistory(request.id);
    expect(history[2]).toMatchObject({
      action: 'take_over',
      fromStepId: 'manager_review',
      toStepId: 'manager_review',
      userId: 'paula',
      metadata: { previousAssigneeId: 'ana', newAssigneeId: 'bruno' },
    });
  });

  it('saves the comment explaining why', async () => {
    const { engine } = setupEngine();
    const request = await onStuckWithAna(engine);

    await engine.takeOver(request.id, { userId: 'paula', toUserId: 'bruno', comment: why });

    const comments = await engine.getComments(request.id);
    expect(comments).toMatchObject([{ userId: 'paula', text: why, source: 'action' }]);
  });

  it('an admin sends a stuck request back to the group queue', async () => {
    const { engine } = setupEngine();
    const request = await onStuckWithAna(engine);

    const taken = await engine.takeOver(request.id, { userId: 'paula', toUserId: null, comment: why });

    expect(taken.assigneeId).toBeNull();
    await engine.claim(request.id, { userId: 'bruno' });
  });

  it('throws ForbiddenActionError for anyone who is not an admin, even the assignee', async () => {
    const { engine } = setupEngine();
    const request = await onStuckWithAna(engine);

    for (const userId of ['ana', 'bruno', 'maria']) {
      await expect(
        engine.takeOver(request.id, { userId, toUserId: 'bruno', comment: why }),
      ).rejects.toThrow(ForbiddenActionError);
    }
  });

  it('nobody can take over when the engine has no admin group', async () => {
    const { engine } = setupEngine(undefined, null);
    const request = await onStuckWithAna(engine);

    await expect(
      engine.takeOver(request.id, { userId: 'paula', toUserId: 'bruno', comment: why }),
    ).rejects.toThrow(ForbiddenActionError);
  });

  it('throws CommentRequiredError when the comment is blank', async () => {
    const { engine } = setupEngine();
    const request = await onStuckWithAna(engine);

    await expect(
      engine.takeOver(request.id, { userId: 'paula', toUserId: 'bruno', comment: '  ' }),
    ).rejects.toThrow(CommentRequiredError);
  });

  it('refuses a target outside the step groups', async () => {
    const { engine } = setupEngine();
    const request = await onStuckWithAna(engine);

    await expect(
      engine.takeOver(request.id, { userId: 'paula', toUserId: 'carlos', comment: why }),
    ).rejects.toThrow(InvalidForwardTargetError);
  });

  it('refuses handing the request to the person who already holds it', async () => {
    const { engine } = setupEngine();
    const request = await onStuckWithAna(engine);

    await expect(
      engine.takeOver(request.id, { userId: 'paula', toUserId: 'ana', comment: why }),
    ).rejects.toThrow(InvalidForwardTargetError);
  });

  it('keeps a pending detour: the new assignee can still resubmit', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    await engine.approve(request.id, { userId: 'ana' });
    await engine.claim(request.id, { userId: 'carlos' });
    await engine.returnTo(request.id, {
      userId: 'carlos',
      toStepId: 'manager_review',
      mode: 'back_to_sender',
      comment: 'Which supplier?',
    });
    await engine.claim(request.id, { userId: 'ana' });

    const taken = await engine.takeOver(request.id, { userId: 'paula', toUserId: 'bruno', comment: why });
    const resubmitted = await engine.resubmit(request.id, { userId: 'bruno', comment: 'Supplier X.' });

    expect(taken.comeBackToStepId).toBe('finance_review');
    expect(resubmitted.currentStepId).toBe('finance_review');
  });

  it('throws InstanceClosedError on a closed request', async () => {
    const { engine } = setupEngine();
    const request = await onStuckWithAna(engine);
    await engine.reject(request.id, { userId: 'ana', comment: 'No budget.' });

    await expect(
      engine.takeOver(request.id, { userId: 'paula', toUserId: 'bruno', comment: why }),
    ).rejects.toThrow(InstanceClosedError);
  });
});
