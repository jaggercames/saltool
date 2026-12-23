import { describe, expect, it } from 'vitest';
import { purchaseRequestV1 } from '../examples/purchase-request.js';
import {
  minutesAfterT0 as at,
  openRequest,
  openTimedRequest,
  setupEngine,
  timedPurchase,
} from './engine-test-setup.js';

describe('the SLA clock', () => {
  it('records who opened the request', async () => {
    const { engine } = setupEngine([timedPurchase]);

    const request = await openTimedRequest(engine);

    expect(request.requesterId).toBe('maria');
  });

  it('starts when the request enters the initial step', async () => {
    const { engine } = setupEngine([timedPurchase]);

    const request = await openTimedRequest(engine);

    expect(request.slaDueAt).toEqual(at(60));
    expect(request.holdReason).toBeNull();
    expect(request.heldSince).toBeNull();
  });

  it('gives no deadline to a step without SLA', async () => {
    const { engine } = setupEngine([purchaseRequestV1]);

    const request = await openRequest(engine);

    expect(request.slaDueAt).toBeNull();
  });

  it('is not restarted by claiming or forwarding', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);
    clock.setTo(at(10));
    await engine.claim(request.id, { userId: 'ana' });
    clock.setTo(at(20));

    const forwarded = await engine.forward(request.id, { userId: 'ana', toUserId: 'bruno' });

    expect(forwarded.slaDueAt).toEqual(at(60));
  });

  it('starts again with the next step deadline on approval', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    clock.setTo(at(30));

    const approved = await engine.approve(request.id, { userId: 'ana' });

    expect(approved.slaDueAt).toEqual(at(30 + 120));
  });

  it('is cleared by the final approval', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    await engine.approve(request.id, { userId: 'ana' });
    await engine.claim(request.id, { userId: 'carlos' });

    const finished = await engine.approve(request.id, { userId: 'carlos' });

    expect(finished.slaDueAt).toBeNull();
  });

  it('is cleared by a rejection', async () => {
    const { engine } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    const rejected = await engine.reject(request.id, { userId: 'ana', comment: 'No budget.' });

    expect(rejected.slaDueAt).toBeNull();
  });

  it('starts a new deadline when the request returns to a previous step', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    const request = await openTimedRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    await engine.approve(request.id, { userId: 'ana' });
    await engine.claim(request.id, { userId: 'carlos' });
    clock.setTo(at(200));

    const returned = await engine.returnTo(request.id, {
      userId: 'carlos',
      toStepId: 'manager_review',
      mode: 'follow_flow',
      comment: 'Which supplier?',
    });

    expect(returned.slaDueAt).toEqual(at(200 + 60));
  });

  it('starts a new deadline on the step a detour comes back to', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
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
    clock.setTo(at(300));

    const resubmitted = await engine.resubmit(request.id, { userId: 'ana', comment: 'Supplier X.' });

    expect(resubmitted.slaDueAt).toEqual(at(300 + 120));
  });
});
