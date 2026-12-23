import { describe, expect, it } from 'vitest';
import { purchaseRequestV1 } from '../examples/purchase-request.js';
import {
  minutesAfterT0 as at,
  openRequest,
  openTimedRequest,
  setupEngine,
  timedPurchase,
} from './engine-test-setup.js';

describe('findOverdue', () => {
  it('lists the open requests past their deadline, the oldest deadline first', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    clock.setTo(at(10));
    const later = await openTimedRequest(engine); // due at 70
    clock.setTo(at(0));
    const earlier = await openTimedRequest(engine); // due at 60
    clock.setTo(at(100));

    const overdue = await engine.findOverdue();

    expect(overdue.map((request) => request.id)).toEqual([earlier.id, later.id]);
  });

  it('does not list a request at the exact moment of its deadline', async () => {
    const { engine, clock } = setupEngine([timedPurchase]);
    await openTimedRequest(engine);
    clock.setTo(at(60));

    expect(await engine.findOverdue()).toEqual([]);
  });

  it('leaves out requests on hold, closed or without a deadline', async () => {
    const { engine, clock } = setupEngine([timedPurchase, purchaseRequestV1]);
    const paused = await openTimedRequest(engine);
    await engine.claim(paused.id, { userId: 'ana' });
    await engine.pause(paused.id, { userId: 'ana', comment: 'Waiting for the quote.' });
    const cancelled = await openTimedRequest(engine);
    await engine.cancel(cancelled.id, { userId: 'maria', comment: 'Not needed anymore.' });
    await openRequest(engine); // no SLA at all
    clock.setTo(at(500));

    expect(await engine.findOverdue()).toEqual([]);
  });
});
