import { describe, expect, it } from 'vitest';
import {
  AlreadyClaimedError,
  ForbiddenActionError,
  InstanceNotFoundError,
  VersionConflictError,
} from '../domain/errors.js';
import { openRequest, setupEngine, t1 } from './engine-test-setup.js';

describe('claim', () => {
  it('a group member claims the request and becomes its assignee', async () => {
    const { engine, clock } = setupEngine();
    const request = await openRequest(engine);
    clock.setTo(t1);

    const claimed = await engine.claim(request.id, { userId: 'ana' });

    expect(claimed).toEqual({
      ...request,
      assigneeId: 'ana',
      instanceVersion: 2,
      updatedAt: t1,
    });
  });

  it('records a claim entry on the same step, without a comment', async () => {
    const { engine, clock, instances } = setupEngine();
    const request = await openRequest(engine);
    clock.setTo(t1);

    await engine.claim(request.id, { userId: 'ana' });

    const history = await engine.getHistory(request.id);
    expect(history.map((e) => e.action)).toEqual(['start', 'claim']);
    expect(history[1]).toMatchObject({
      action: 'claim',
      fromStepId: 'manager_review',
      toStepId: 'manager_review',
      userId: 'ana',
      occurredAt: t1,
    });
    expect(await instances.getComments(request.id)).toEqual([]);
  });

  it('throws InstanceNotFoundError for an unknown request', async () => {
    const { engine } = setupEngine();

    await expect(engine.claim('nope', { userId: 'ana' })).rejects.toThrow(InstanceNotFoundError);
  });

  it('throws ForbiddenActionError for a user outside the step groups', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);

    // Maria opened the request, but she is not a manager.
    await expect(engine.claim(request.id, { userId: 'maria' })).rejects.toThrow(
      ForbiddenActionError,
    );
  });

  it('throws AlreadyClaimedError when someone else holds the request', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await expect(engine.claim(request.id, { userId: 'bruno' })).rejects.toMatchObject({
      name: 'AlreadyClaimedError',
      assigneeId: 'ana',
    });
  });

  it('throws AlreadyClaimedError when the assignee claims again', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await expect(engine.claim(request.id, { userId: 'ana' })).rejects.toThrow(AlreadyClaimedError);
    expect(await engine.getHistory(request.id)).toHaveLength(2); // no extra entry
  });

  it('two managers claiming at the same moment: one wins, the other gets VersionConflictError', async () => {
    const { engine, instances } = setupEngine();
    const request = await openRequest(engine);

    // Both calls start before either finishes, so both read the unclaimed request.
    const [ana, bruno] = await Promise.allSettled([
      engine.claim(request.id, { userId: 'ana' }),
      engine.claim(request.id, { userId: 'bruno' }),
    ]);

    expect(ana.status).toBe('fulfilled');
    expect(bruno.status).toBe('rejected');
    if (bruno.status === 'rejected') {
      expect(bruno.reason).toBeInstanceOf(VersionConflictError);
    }
    expect((await instances.get(request.id))?.assigneeId).toBe('ana');
  });
});
