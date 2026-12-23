import { describe, expect, it } from 'vitest';
import {
  CommentRequiredError,
  DetourPendingError,
  ForbiddenActionError,
  NotAssigneeError,
} from '../domain/errors.js';
import type { WorkflowEngine } from './workflow-engine.js';
import { minutesAfterT0 as at, openTimedRequest, setupEngine, timedPurchase } from './engine-test-setup.js';

const ask = 'Please attach the supplier quote.';

/** Ana holds a timed request (due at 60 minutes) and sends it back to Maria at 20 minutes. */
async function awaitingMaria(engine: WorkflowEngine, setTo: (date: Date) => void) {
  const request = await openTimedRequest(engine);
  await engine.claim(request.id, { userId: 'ana' });
  setTo(at(20));
  await engine.returnToRequester(request.id, { userId: 'ana', comment: ask });
  return request;
}

describe('returnToRequester', () => {
  it('hands the request to the requester, on the same step, with the clock stopped', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    clock.setTo(at(20));

    const returned = await engine.returnToRequester(request.id, { userId: 'ana', comment: ask });

    expect(returned).toEqual({
      ...request,
      currentStepId: 'manager_review',
      assigneeId: 'maria',
      holdReason: 'awaiting_requester',
      heldSince: at(20),
      instanceVersion: 3,
      updatedAt: at(20),
    });
  });

  it('records the previous assignee and the comment', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await awaitingMaria(engine, (date) => clock.setTo(date));

    const history = await engine.getHistory(request.id);
    expect(history[2]).toMatchObject({
      action: 'return_to_requester',
      fromStepId: 'manager_review',
      toStepId: 'manager_review',
      userId: 'ana',
      metadata: { previousAssigneeId: 'ana' },
    });
    expect(await engine.getComments(request.id)).toMatchObject([{ text: ask }]);
  });

  it('requires a comment', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await expect(
      engine.returnToRequester(request.id, { userId: 'ana', comment: '' }),
    ).rejects.toThrow(CommentRequiredError);
  });

  it('is not allowed during a detour', async () => {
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
    await engine.claim(request.id, { userId: 'ana' });

    await expect(
      engine.returnToRequester(request.id, { userId: 'ana', comment: ask }),
    ).rejects.toThrow(DetourPendingError);
  });

  it('the requester corrects the data without belonging to the step groups', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await awaitingMaria(engine, (date) => clock.setTo(date));

    const updated = await engine.updateData(request.id, {
      userId: 'maria',
      changes: { quote: 'quote-123.pdf' },
    });

    expect(updated.data).toEqual({ item: 'Notebook', quantity: 3, quote: 'quote-123.pdf' });
    expect(updated.holdReason).toBe('awaiting_requester');
  });

  it('the requester resubmits: back to the queue of the same step, deadline pushed by the wait', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await awaitingMaria(engine, (date) => clock.setTo(date));
    clock.setTo(at(200));

    const resubmitted = await engine.resubmit(request.id, { userId: 'maria', comment: 'Quote attached.' });

    expect(resubmitted.currentStepId).toBe('manager_review');
    expect(resubmitted.assigneeId).toBeNull();
    expect(resubmitted.holdReason).toBeNull();
    expect(resubmitted.heldSince).toBeNull();
    expect(resubmitted.slaDueAt).toEqual(at(60 + 180));
    const history = await engine.getHistory(request.id);
    expect(history.at(-1)).toMatchObject({
      action: 'resubmit',
      fromStepId: 'manager_review',
      toStepId: 'manager_review',
      userId: 'maria',
    });
  });

  it('the requester must explain the resubmission', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await awaitingMaria(engine, (date) => clock.setTo(date));

    await expect(engine.resubmit(request.id, { userId: 'maria', comment: '' })).rejects.toThrow(
      CommentRequiredError,
    );
  });

  it('only the requester may resubmit while it waits for them', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await awaitingMaria(engine, (date) => clock.setTo(date));

    await expect(engine.resubmit(request.id, { userId: 'ana', comment: 'Done.' })).rejects.toThrow(
      NotAssigneeError,
    );
  });

  it('the requester cannot approve', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await awaitingMaria(engine, (date) => clock.setTo(date));

    await expect(engine.approve(request.id, { userId: 'maria' })).rejects.toThrow(ForbiddenActionError);
  });
});
