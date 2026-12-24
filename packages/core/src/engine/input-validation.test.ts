import { describe, expect, it } from 'vitest';
import {
  CommentRequiredError,
  ForbiddenActionError,
  InstanceNotFoundError,
  InvalidInputError,
  NotAssigneeError,
} from '../domain/errors.js';
import { openRequest, setupEngine } from './engine-test-setup.js';
import type { WorkflowEngine } from './workflow-engine.js';

// Bad values forced through the types, as a JSON body could send them.
type Loose = any;

async function claimedByAna(engine: WorkflowEngine) {
  const request = await openRequest(engine);
  return engine.claim(request.id, { userId: 'ana' });
}

/** On finance_review, claimed by carlos. */
async function onFinanceWithCarlos(engine: WorkflowEngine) {
  const request = await claimedByAna(engine);
  await engine.approve(request.id, { userId: 'ana' });
  return engine.claim(request.id, { userId: 'carlos' });
}

/** Every action, called by `userId` on a request that does not exist. */
const actions: [string, (engine: WorkflowEngine, userId: Loose) => Promise<unknown>][] = [
  ['claim', (e, userId) => e.claim('ghost', { userId })],
  ['approve', (e, userId) => e.approve('ghost', { userId })],
  ['reject', (e, userId) => e.reject('ghost', { userId, comment: 'No' })],
  ['release', (e, userId) => e.release('ghost', { userId, comment: 'Busy' })],
  ['forward', (e, userId) => e.forward('ghost', { userId, toUserId: 'bruno' })],
  ['returnTo', (e, userId) => e.returnTo('ghost', { userId, toStepId: 'manager_review', mode: 'follow_flow', comment: 'Fix' })],
  ['resubmit', (e, userId) => e.resubmit('ghost', { userId, comment: 'Done' })],
  ['takeOver', (e, userId) => e.takeOver('ghost', { userId, toUserId: null, comment: 'Left' })],
  ['pause', (e, userId) => e.pause('ghost', { userId, comment: 'Waiting' })],
  ['resume', (e, userId) => e.resume('ghost', { userId })],
  ['returnToRequester', (e, userId) => e.returnToRequester('ghost', { userId, comment: 'Fix it' })],
  ['updateData', (e, userId) => e.updateData('ghost', { userId, changes: { quantity: 5 } })],
  ['cancel', (e, userId) => e.cancel('ghost', { userId, comment: 'Not needed' })],
  ['addComment', (e, userId) => e.addComment('ghost', { userId, text: 'Hello' })],
];

describe('userId', () => {
  for (const [name, call] of actions) {
    it.each([undefined, null, '', 7])(`is checked by ${name} (%j) before the request is read`, async (userId) => {
      const { engine } = setupEngine();

      // Refused before the (missing) request is read.
      await expect(call(engine, userId)).rejects.toThrow('Invalid userId: it must be a non-empty string');
    });
  }

  it('is checked by start', async () => {
    const { engine } = setupEngine();

    await expect(
      engine.start({ workflowId: 'purchase_request', userId: undefined as Loose, data: {} }),
    ).rejects.toThrow('Invalid userId: it must be a non-empty string');
  });

  it('is checked after the instance id', async () => {
    const { engine } = setupEngine();

    await expect(engine.claim(undefined as Loose, { userId: undefined as Loose })).rejects.toMatchObject({
      field: 'instanceId',
    });
  });

  it('a valid user on a missing request still gets InstanceNotFoundError', async () => {
    const { engine } = setupEngine();

    await expect(engine.claim('ghost', { userId: 'ana' })).rejects.toThrow(InstanceNotFoundError);
  });
});

describe('comments', () => {
  it('a null optional comment counts as no comment', async () => {
    const { engine } = setupEngine();
    const request = await claimedByAna(engine);

    const approved = await engine.approve(request.id, { userId: 'ana', comment: null as Loose });

    expect(approved.currentStepId).toBe('finance_review');
    expect(await engine.getComments(request.id)).toEqual([]);
  });

  it('a null required comment counts as missing', async () => {
    const { engine } = setupEngine();
    const request = await claimedByAna(engine);

    await expect(engine.reject(request.id, { userId: 'ana', comment: null as Loose })).rejects.toThrow(
      CommentRequiredError,
    );
  });

  it.each([{}, 42, ['text'], true])('a comment that is not text (%j) is refused, and nothing changes', async (comment) => {
    const { engine, instances } = setupEngine();
    const request = await claimedByAna(engine);

    await expect(engine.approve(request.id, { userId: 'ana', comment: comment as Loose })).rejects.toThrow(
      'Invalid comment: it must be text',
    );
    await expect(engine.reject(request.id, { userId: 'ana', comment: comment as Loose })).rejects.toThrow(
      InvalidInputError,
    );
    expect(await instances.get(request.id)).toEqual(request);
  });

  it('permissions are checked before the comment (ADR 0006)', async () => {
    const { engine } = setupEngine();
    const request = await claimedByAna(engine);

    await expect(engine.approve(request.id, { userId: 'diana', comment: {} as Loose })).rejects.toThrow(
      ForbiddenActionError,
    );
  });

  it('a null note text counts as missing; a note that is not text is refused', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);

    await expect(engine.addComment(request.id, { userId: 'maria', text: null as Loose })).rejects.toThrow(
      CommentRequiredError,
    );
    await expect(engine.addComment(request.id, { userId: 'maria', text: { a: 1 } as Loose })).rejects.toThrow(
      'Invalid text: it must be text',
    );
  });
});

describe('returnTo', () => {
  it('refuses an unknown mode and records nothing', async () => {
    const { engine, instances } = setupEngine();
    const request = await onFinanceWithCarlos(engine);

    await expect(
      engine.returnTo(request.id, {
        userId: 'carlos',
        toStepId: 'manager_review',
        mode: 'sideways' as Loose,
        comment: 'Fix the quote',
      }),
    ).rejects.toThrow("Invalid mode: it must be 'follow_flow' or 'back_to_sender'");
    expect(await instances.get(request.id)).toEqual(request);
    expect(await engine.getHistory(request.id)).toHaveLength(4);
  });

  it('checks the assignee before the mode', async () => {
    const { engine } = setupEngine();
    const request = await onFinanceWithCarlos(engine);

    await expect(
      engine.returnTo(request.id, { userId: 'ana', toStepId: 'manager_review', mode: 'sideways' as Loose, comment: 'x' }),
    ).rejects.toThrow(ForbiddenActionError);
    await expect(
      engine.returnTo(request.id, { userId: 'carlos', toStepId: undefined as Loose, mode: 'follow_flow', comment: 'x' }),
    ).rejects.toThrow('Invalid toStepId: it must be a non-empty string');
  });
});

describe('target users', () => {
  it('forward refuses a missing toUserId', async () => {
    const { engine } = setupEngine();
    const request = await claimedByAna(engine);

    await expect(engine.forward(request.id, { userId: 'ana', toUserId: undefined as Loose })).rejects.toThrow(
      'Invalid toUserId: it must be a non-empty string',
    );
  });

  it('takeOver accepts null (the group queue) but refuses undefined', async () => {
    const { engine } = setupEngine();
    const request = await claimedByAna(engine);

    await expect(
      engine.takeOver(request.id, { userId: 'paula', toUserId: undefined as Loose, comment: 'Left' }),
    ).rejects.toThrow('Invalid toUserId: it must be a non-empty string');
    const taken = await engine.takeOver(request.id, { userId: 'paula', toUserId: null, comment: 'Left' });
    expect(taken.assigneeId).toBeNull();
  });
});

describe('updateData', () => {
  it.each(['abc', ['a', 'b'], null, undefined, 42])('refuses changes that are not a plain object (%j)', async (changes) => {
    const { engine, instances } = setupEngine();
    const request = await claimedByAna(engine);

    await expect(engine.updateData(request.id, { userId: 'ana', changes: changes as Loose })).rejects.toThrow(
      'Invalid changes: it must be a plain object',
    );
    expect(await instances.get(request.id)).toEqual(request);
  });

  it('refuses an own __proto__ key, as a JSON body may carry', async () => {
    const { engine, instances } = setupEngine();
    const request = await claimedByAna(engine);
    const changes = JSON.parse('{"__proto__": {"isAdmin": true}}');

    await expect(engine.updateData(request.id, { userId: 'ana', changes })).rejects.toThrow(
      'Invalid changes: the field name __proto__ is not allowed',
    );
    expect(await instances.get(request.id)).toEqual(request);
  });

  it('reads only the own fields of the data: an inherited one counts as new', async () => {
    const { engine } = setupEngine();
    const request = await claimedByAna(engine);

    const updated = await engine.updateData(request.id, { userId: 'ana', changes: { constructor: 'ACME' } });

    expect(updated.data).toEqual({ item: 'Notebook', quantity: 3, constructor: 'ACME' });
    const history = await engine.getHistory(request.id);
    expect(history.at(-1)?.metadata).toEqual({ changes: { constructor: { from: null, to: 'ACME' } } });
  });

  it('refuses a field set to undefined: null clears a field', async () => {
    const { engine, instances } = setupEngine();
    const request = await claimedByAna(engine);

    await expect(
      engine.updateData(request.id, { userId: 'ana', changes: { quantity: undefined } }),
    ).rejects.toThrow('Invalid changes: field quantity is undefined; use null to clear it');
    expect(await instances.get(request.id)).toEqual(request);

    const cleared = await engine.updateData(request.id, { userId: 'ana', changes: { quantity: null } });
    expect(cleared.data).toEqual({ item: 'Notebook', quantity: null });
  });

  it('checks permissions before the changes', async () => {
    const { engine } = setupEngine();
    const request = await claimedByAna(engine);

    await expect(engine.updateData(request.id, { userId: 'bruno', changes: 'abc' as Loose })).rejects.toThrow(
      NotAssigneeError,
    );
  });
});

describe('start data', () => {
  it.each(['abc', ['a'], null, undefined])('must be a plain object (%j)', async (data) => {
    const { engine } = setupEngine();

    await expect(
      engine.start({ workflowId: 'purchase_request', userId: 'maria', data: data as Loose }),
    ).rejects.toThrow('Invalid data: it must be a plain object');
  });

  it('refuses an own __proto__ key', async () => {
    const { engine } = setupEngine();
    const data = JSON.parse('{"__proto__": {"isAdmin": true}, "item": "Notebook"}');

    await expect(engine.start({ workflowId: 'purchase_request', userId: 'maria', data })).rejects.toThrow(
      'Invalid data: the field name __proto__ is not allowed',
    );
  });
});
