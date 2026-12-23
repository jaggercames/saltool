import { describe, expect, it } from 'vitest';
import {
  CommentRequiredError,
  InstanceOnHoldError,
  NotAssigneeError,
  NotPausedError,
} from '../domain/errors.js';
import type { WorkflowEngine } from './workflow-engine.js';
import { minutesAfterT0 as at, openTimedRequest, setupEngine, timedPurchase } from './engine-test-setup.js';

/** Ana holds a timed request due at 60 minutes. */
async function claimedByAna(engine: WorkflowEngine) {
  const request = await openTimedRequest(engine);
  await engine.claim(request.id, { userId: 'ana' });
  return request;
}

const why = 'Waiting for the supplier quote.';

describe('pause', () => {
  it('the assignee pauses the request: the clock stops', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await claimedByAna(engine);
    clock.setTo(at(30));

    const paused = await engine.pause(request.id, { userId: 'ana', comment: why });

    expect(paused).toEqual({
      ...request,
      assigneeId: 'ana',
      holdReason: 'paused',
      heldSince: at(30),
      instanceVersion: 3,
      updatedAt: at(30),
    });
  });

  it('records a pause entry and its comment', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await claimedByAna(engine);

    await engine.pause(request.id, { userId: 'ana', comment: why });

    const history = await engine.getHistory(request.id);
    expect(history[2]).toMatchObject({
      action: 'pause',
      fromStepId: 'manager_review',
      toStepId: 'manager_review',
      userId: 'ana',
    });
    expect(await engine.getComments(request.id)).toMatchObject([{ text: why, source: 'action' }]);
  });

  it('requires a comment', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await claimedByAna(engine);

    await expect(engine.pause(request.id, { userId: 'ana', comment: ' ' })).rejects.toThrow(
      CommentRequiredError,
    );
  });

  it('only the assignee may pause', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await claimedByAna(engine);

    await expect(engine.pause(request.id, { userId: 'bruno', comment: why })).rejects.toThrow(
      NotAssigneeError,
    );
  });

  it('cannot pause a request that is already on hold', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await claimedByAna(engine);
    await engine.pause(request.id, { userId: 'ana', comment: why });

    await expect(engine.pause(request.id, { userId: 'ana', comment: why })).rejects.toThrow(
      InstanceOnHoldError,
    );
  });
});

describe('resume', () => {
  it('pushes the deadline by the time paused and restarts the clock', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await claimedByAna(engine);
    clock.setTo(at(30));
    await engine.pause(request.id, { userId: 'ana', comment: why });
    clock.setTo(at(90));

    const resumed = await engine.resume(request.id, { userId: 'ana' });

    expect(resumed.slaDueAt).toEqual(at(60 + 60));
    expect(resumed.holdReason).toBeNull();
    expect(resumed.heldSince).toBeNull();
    expect(resumed.instanceVersion).toBe(4);
  });

  it('a request paused while late is exactly as late after resuming', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await claimedByAna(engine);
    clock.setTo(at(70)); // 10 minutes late
    await engine.pause(request.id, { userId: 'ana', comment: why });
    clock.setTo(at(500));

    const resumed = await engine.resume(request.id, { userId: 'ana' });

    expect(resumed.slaDueAt).toEqual(at(500 - 10));
  });

  it('records a resume entry, with an optional comment', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await claimedByAna(engine);
    await engine.pause(request.id, { userId: 'ana', comment: why });

    await engine.resume(request.id, { userId: 'ana', comment: 'Quote received.' });

    const history = await engine.getHistory(request.id);
    expect(history[3]).toMatchObject({ action: 'resume', userId: 'ana' });
    const comments = await engine.getComments(request.id);
    expect(comments.map((comment) => comment.text)).toEqual([why, 'Quote received.']);
  });

  it('throws NotPausedError when the request is not paused', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await claimedByAna(engine);

    await expect(engine.resume(request.id, { userId: 'ana' })).rejects.toThrow(NotPausedError);
  });

  it('throws NotPausedError when the request waits for the requester instead', async () => {
    // Bruno, a manager, opened it: once it is back with him he passes the group check.
    const { engine } = setupEngine([timedPurchase]);
    const request = await engine.start({ workflowId: 'timed_purchase', userId: 'bruno', data: {} });
    await engine.claim(request.id, { userId: 'ana' });
    await engine.returnToRequester(request.id, { userId: 'ana', comment: 'Add the quote.' });

    await expect(engine.resume(request.id, { userId: 'bruno' })).rejects.toThrow(NotPausedError);
  });

  it('only the assignee may resume', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await claimedByAna(engine);
    await engine.pause(request.id, { userId: 'ana', comment: why });

    await expect(engine.resume(request.id, { userId: 'bruno' })).rejects.toThrow(NotAssigneeError);
  });
});
