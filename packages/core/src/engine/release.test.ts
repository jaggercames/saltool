import { describe, expect, it } from 'vitest';
import { CommentRequiredError, NotAssigneeError } from '../domain/errors.js';
import { openRequest, setupEngine, t1 } from './engine-test-setup.js';

describe('release', () => {
  it('the assignee releases the request back to the queue, on the same step', async () => {
    const { engine, clock } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    clock.setTo(t1);

    const released = await engine.release(request.id, {
      userId: 'ana',
      comment: 'Going on vacation.',
    });

    expect(released).toEqual({
      ...request,
      currentStepId: 'manager_review',
      status: 'in_progress',
      assigneeId: null,
      instanceVersion: 3,
      updatedAt: t1,
    });
  });

  it('records a release entry with the previous assignee in its metadata', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await engine.release(request.id, { userId: 'ana', comment: 'Going on vacation.' });

    const history = await engine.getHistory(request.id);
    expect(history[2]).toMatchObject({
      action: 'release',
      fromStepId: 'manager_review',
      toStepId: 'manager_review',
      userId: 'ana',
      metadata: { previousAssigneeId: 'ana' },
    });
  });

  it('saves the required comment, linked to the release entry', async () => {
    const { engine, instances } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await engine.release(request.id, { userId: 'ana', comment: 'Going on vacation.' });

    const releaseEntry = (await engine.getHistory(request.id))[2];
    expect(await instances.getComments(request.id)).toEqual([
      expect.objectContaining({
        text: 'Going on vacation.',
        source: 'action',
        historyEntryId: releaseEntry?.id,
      }),
    ]);
  });

  it('throws CommentRequiredError without a comment and keeps the request with its assignee', async () => {
    const { engine, instances } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await expect(engine.release(request.id, { userId: 'ana', comment: '  ' })).rejects.toThrow(
      CommentRequiredError,
    );
    expect((await instances.get(request.id))?.assigneeId).toBe('ana');
  });

  it('after a release, another group member can claim the request', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    await engine.release(request.id, { userId: 'ana', comment: 'Going on vacation.' });

    const claimed = await engine.claim(request.id, { userId: 'bruno' });

    expect(claimed.assigneeId).toBe('bruno');
  });

  it('throws NotAssigneeError when someone else tries to release it', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await expect(
      engine.release(request.id, { userId: 'bruno', comment: 'Let me take it.' }),
    ).rejects.toThrow(NotAssigneeError);
  });

  it('throws NotAssigneeError when nobody holds the request', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);

    await expect(
      engine.release(request.id, { userId: 'ana', comment: 'Nothing to release.' }),
    ).rejects.toThrow(NotAssigneeError);
  });

  it('checks permissions before the comment: Bruno gets NotAssigneeError even without a comment', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await expect(engine.release(request.id, { userId: 'bruno', comment: '' })).rejects.toThrow(
      NotAssigneeError,
    );
  });
});
