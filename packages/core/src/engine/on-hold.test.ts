import { describe, expect, it } from 'vitest';
import {
  ForbiddenActionError,
  InstanceOnHoldError,
  NotAssigneeError,
} from '../domain/errors.js';
import type { WorkflowEngine } from './workflow-engine.js';
import { minutesAfterT0 as at, openTimedRequest, setupEngine, timedPurchase } from './engine-test-setup.js';

/** Ana claimed a timed request (due at 60) and paused it at 30 minutes. */
async function pausedByAna(engine: WorkflowEngine, setTo: (date: Date) => void) {
  const request = await openTimedRequest(engine);
  await engine.claim(request.id, { userId: 'ana' });
  setTo(at(30));
  await engine.pause(request.id, { userId: 'ana', comment: 'Waiting for the quote.' });
  return request;
}

/** Every action the assignee could try on a paused request. */
const blockedActions: [string, (engine: WorkflowEngine, id: string) => Promise<unknown>][] = [
  ['approve', (engine, id) => engine.approve(id, { userId: 'ana' })],
  ['reject', (engine, id) => engine.reject(id, { userId: 'ana', comment: 'No.' })],
  ['release', (engine, id) => engine.release(id, { userId: 'ana', comment: 'Vacation.' })],
  ['forward', (engine, id) => engine.forward(id, { userId: 'ana', toUserId: 'bruno' })],
  ['pause', (engine, id) => engine.pause(id, { userId: 'ana', comment: 'Again.' })],
  [
    'returnToRequester',
    (engine, id) => engine.returnToRequester(id, { userId: 'ana', comment: 'Fix it.' }),
  ],
  ['updateData', (engine, id) => engine.updateData(id, { userId: 'ana', changes: { quantity: 5 } })],
];

describe('a request on hold', () => {
  for (const [name, act] of blockedActions) {
    it(`refuses ${name} with InstanceOnHoldError`, async () => {
      const { engine, clock } = setupEngine([timedPurchase]);
      const request = await pausedByAna(engine, (date) => clock.setTo(date));

      await expect(act(engine, request.id)).rejects.toThrow(InstanceOnHoldError);
    });
  }

  it('refuses returnTo with InstanceOnHoldError', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    await engine.approve(request.id, { userId: 'ana' });
    await engine.claim(request.id, { userId: 'carlos' });
    clock.setTo(at(30));
    await engine.pause(request.id, { userId: 'carlos', comment: 'Waiting for the quote.' });

    await expect(
      engine.returnTo(request.id, {
        userId: 'carlos',
        toStepId: 'manager_review',
        mode: 'follow_flow',
        comment: 'Which supplier?',
      }),
    ).rejects.toThrow(InstanceOnHoldError);
  });

  it('refuses resubmitting a detour with InstanceOnHoldError', async () => {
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
    await engine.pause(request.id, { userId: 'ana', comment: 'Asking the supplier.' });

    await expect(engine.resubmit(request.id, { userId: 'ana', comment: 'Done.' })).rejects.toThrow(
      InstanceOnHoldError,
    );
  });

  it('checks the group and the assignee before the hold', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await pausedByAna(engine, (date) => clock.setTo(date));

    await expect(engine.approve(request.id, { userId: 'carlos' })).rejects.toThrow(ForbiddenActionError);
    await expect(engine.approve(request.id, { userId: 'bruno' })).rejects.toThrow(NotAssigneeError);
  });

  it('still accepts notes', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await pausedByAna(engine, (date) => clock.setTo(date));

    const note = await engine.addComment(request.id, { userId: 'maria', text: 'Any news?' });

    expect(note.source).toBe('note');
  });

  it('a take over ends a pause and restarts the clock', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await pausedByAna(engine, (date) => clock.setTo(date));
    clock.setTo(at(100));

    const taken = await engine.takeOver(request.id, {
      userId: 'paula',
      toUserId: 'bruno',
      comment: 'Ana left the company.',
    });

    expect(taken.assigneeId).toBe('bruno');
    expect(taken.holdReason).toBeNull();
    expect(taken.heldSince).toBeNull();
    expect(taken.slaDueAt).toEqual(at(60 + 70));
  });

  it('a take over ends the wait for the requester', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    clock.setTo(at(10));
    await engine.returnToRequester(request.id, { userId: 'ana', comment: 'Attach the quote.' });
    clock.setTo(at(40));

    const taken = await engine.takeOver(request.id, {
      userId: 'paula',
      toUserId: null,
      comment: 'Maria is on leave.',
    });

    expect(taken.assigneeId).toBeNull();
    expect(taken.holdReason).toBeNull();
    expect(taken.slaDueAt).toEqual(at(60 + 30));
  });
});
