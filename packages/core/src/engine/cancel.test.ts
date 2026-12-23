import { describe, expect, it } from 'vitest';
import {
  CommentRequiredError,
  ForbiddenActionError,
  InstanceClosedError,
} from '../domain/errors.js';
import { minutesAfterT0 as at, openTimedRequest, setupEngine, timedPurchase } from './engine-test-setup.js';

const why = 'Bought it with my own budget.';

describe('cancel', () => {
  it('the requester cancels: the request closes as cancelled', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    clock.setTo(at(15));

    const cancelled = await engine.cancel(request.id, { userId: 'maria', comment: why });

    expect(cancelled).toEqual({
      ...request,
      status: 'cancelled',
      assigneeId: null,
      closedAt: at(15),
      slaDueAt: null,
      instanceVersion: 3,
      updatedAt: at(15),
    });
  });

  it('records a cancel entry and its comment', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);

    await engine.cancel(request.id, { userId: 'maria', comment: why });

    const history = await engine.getHistory(request.id);
    expect(history[1]).toMatchObject({
      action: 'cancel',
      fromStepId: 'manager_review',
      toStepId: 'manager_review',
      userId: 'maria',
    });
    expect(await engine.getComments(request.id)).toMatchObject([{ text: why, source: 'action' }]);
  });

  it('an admin may cancel', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);

    const cancelled = await engine.cancel(request.id, { userId: 'paula', comment: 'Duplicate.' });

    expect(cancelled.status).toBe('cancelled');
  });

  it('nobody else may cancel, not even the assignee', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await expect(engine.cancel(request.id, { userId: 'ana', comment: why })).rejects.toThrow(
      ForbiddenActionError,
    );
  });

  it('requires a comment', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);

    await expect(engine.cancel(request.id, { userId: 'maria', comment: '  ' })).rejects.toThrow(
      CommentRequiredError,
    );
  });

  it('works while the request is on hold, and clears the hold', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    await engine.pause(request.id, { userId: 'ana', comment: 'Waiting for the quote.' });

    const cancelled = await engine.cancel(request.id, { userId: 'maria', comment: why });

    expect(cancelled.holdReason).toBeNull();
    expect(cancelled.heldSince).toBeNull();
  });

  it('clears a pending detour', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    await engine.approve(request.id, { userId: 'ana' });
    await engine.claim(request.id, { userId: 'carlos' });
    await engine.returnTo(request.id, {
      userId: 'carlos',
      toStepId: 'manager_review',
      mode: 'back_to_sender',
      comment: 'Which supplier?',
    });

    const cancelled = await engine.cancel(request.id, { userId: 'maria', comment: why });

    expect(cancelled.comeBackToStepId).toBeNull();
  });

  it('a cancelled request accepts no more actions', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);
    await engine.cancel(request.id, { userId: 'maria', comment: why });

    await expect(engine.claim(request.id, { userId: 'ana' })).rejects.toThrow(InstanceClosedError);
    await expect(engine.cancel(request.id, { userId: 'maria', comment: why })).rejects.toThrow(
      InstanceClosedError,
    );
  });
});
