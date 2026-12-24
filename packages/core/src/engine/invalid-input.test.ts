import { describe, expect, it } from 'vitest';
import { InvalidInputError } from '../domain/errors.js';
import { openRequest, setupEngine } from './engine-test-setup.js';
import type { WorkflowEngine } from './workflow-engine.js';

// Bad values forced through the types, as a JSON body could send them.
type Loose = any;

const missingIds: unknown[] = [undefined, null, '', '   ', 123, {}];

/** Every public method that takes an instance id. */
const callsWithInstanceId: [string, (engine: WorkflowEngine, id: Loose) => Promise<unknown>][] = [
  ['claim', (e, id) => e.claim(id, { userId: 'ana' })],
  ['approve', (e, id) => e.approve(id, { userId: 'ana' })],
  ['reject', (e, id) => e.reject(id, { userId: 'ana', comment: 'No budget' })],
  ['release', (e, id) => e.release(id, { userId: 'ana', comment: 'On vacation' })],
  ['forward', (e, id) => e.forward(id, { userId: 'ana', toUserId: 'bruno' })],
  ['returnTo', (e, id) => e.returnTo(id, { userId: 'ana', toStepId: 'manager_review', mode: 'follow_flow', comment: 'Fix' })],
  ['resubmit', (e, id) => e.resubmit(id, { userId: 'ana', comment: 'Done' })],
  ['takeOver', (e, id) => e.takeOver(id, { userId: 'paula', toUserId: null, comment: 'Left' })],
  ['pause', (e, id) => e.pause(id, { userId: 'ana', comment: 'Waiting' })],
  ['resume', (e, id) => e.resume(id, { userId: 'ana' })],
  ['returnToRequester', (e, id) => e.returnToRequester(id, { userId: 'ana', comment: 'Fix it' })],
  ['updateData', (e, id) => e.updateData(id, { userId: 'ana', changes: { quantity: 5 } })],
  ['cancel', (e, id) => e.cancel(id, { userId: 'maria', comment: 'Not needed' })],
  ['addComment', (e, id) => e.addComment(id, { userId: 'maria', text: 'Hello' })],
  ['getHistory', (e, id) => e.getHistory(id)],
  ['getComments', (e, id) => e.getComments(id)],
];

describe('a missing or malformed instance id', () => {
  for (const [name, call] of callsWithInstanceId) {
    it.each(missingIds)(`is refused by ${name} (%j) before anything is read`, async (id) => {
      const { engine } = setupEngine();
      await openRequest(engine); // a request exists: a dropped filter would find it

      await expect(call(engine, id)).rejects.toThrow(InvalidInputError);
      await expect(call(engine, id)).rejects.toThrow('Invalid instanceId: it must be a non-empty string');
    });
  }

  it('leaves the existing request untouched', async () => {
    const { engine, instances } = setupEngine();
    const request = await openRequest(engine);

    await expect(engine.claim(undefined as Loose, { userId: 'ana' })).rejects.toThrow(InvalidInputError);

    expect(await instances.get(request.id)).toEqual(request);
  });
});

describe('a missing or malformed workflow id', () => {
  it.each(missingIds)('is refused by start (%j)', async (workflowId) => {
    const { engine } = setupEngine();

    await expect(
      engine.start({ workflowId: workflowId as Loose, userId: 'maria', data: {} }),
    ).rejects.toThrow('Invalid workflowId: it must be a non-empty string');
  });
});
