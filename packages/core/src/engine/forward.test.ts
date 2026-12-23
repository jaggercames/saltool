import { describe, expect, it } from 'vitest';
import { NotAssigneeError } from '../domain/errors.js';
import { openRequest, setupEngine, t1 } from './engine-test-setup.js';

describe('forward', () => {
  it('the assignee forwards the request to another group member, on the same step', async () => {
    const { engine, clock } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    clock.setTo(t1);

    const forwarded = await engine.forward(request.id, { userId: 'ana', toUserId: 'bruno' });

    expect(forwarded).toEqual({
      ...request,
      currentStepId: 'manager_review',
      assigneeId: 'bruno',
      instanceVersion: 3,
      updatedAt: t1,
    });
  });

  it('records a forward entry with the previous and new assignee in its metadata', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await engine.forward(request.id, { userId: 'ana', toUserId: 'bruno' });

    const history = await engine.getHistory(request.id);
    expect(history[2]).toMatchObject({
      action: 'forward',
      fromStepId: 'manager_review',
      toStepId: 'manager_review',
      userId: 'ana',
      metadata: { previousAssigneeId: 'ana', newAssigneeId: 'bruno' },
    });
  });

  it('saves the optional comment, linked to the forward entry', async () => {
    const { engine, instances } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await engine.forward(request.id, {
      userId: 'ana',
      toUserId: 'bruno',
      comment: 'You know this supplier better.',
    });

    const forwardEntry = (await engine.getHistory(request.id))[2];
    expect(await instances.getComments(request.id)).toEqual([
      expect.objectContaining({
        text: 'You know this supplier better.',
        source: 'action',
        historyEntryId: forwardEntry?.id,
      }),
    ]);
  });

  it('works without a comment', async () => {
    const { engine, instances } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await engine.forward(request.id, { userId: 'ana', toUserId: 'bruno' });

    expect(await instances.getComments(request.id)).toEqual([]);
  });

  it('the new assignee can act, the previous one cannot', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });
    await engine.forward(request.id, { userId: 'ana', toUserId: 'bruno' });

    await expect(engine.approve(request.id, { userId: 'ana' })).rejects.toThrow(NotAssigneeError);
    const approved = await engine.approve(request.id, { userId: 'bruno' });
    expect(approved.currentStepId).toBe('finance_review');
  });

  it('refuses to forward to someone outside the step groups', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    // Carlos is in finance; the request is on the managers' step.
    await expect(
      engine.forward(request.id, { userId: 'ana', toUserId: 'carlos' }),
    ).rejects.toMatchObject({
      name: 'InvalidForwardTargetError',
      toUserId: 'carlos',
      reason: 'not_in_step_groups',
    });
  });

  it('refuses to forward to an unknown user', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await expect(
      engine.forward(request.id, { userId: 'ana', toUserId: 'nobody' }),
    ).rejects.toMatchObject({ name: 'InvalidForwardTargetError', reason: 'not_in_step_groups' });
  });

  it('refuses to forward to oneself', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await expect(
      engine.forward(request.id, { userId: 'ana', toUserId: 'ana' }),
    ).rejects.toMatchObject({ name: 'InvalidForwardTargetError', reason: 'self' });
    expect(await engine.getHistory(request.id)).toHaveLength(2); // no extra entry
  });

  it('checks the actor before the target: Bruno gets NotAssigneeError even forwarding to himself', async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: 'ana' });

    await expect(
      engine.forward(request.id, { userId: 'bruno', toUserId: 'bruno' }),
    ).rejects.toThrow(NotAssigneeError);
  });
});
