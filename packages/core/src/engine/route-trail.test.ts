import { describe, expect, it } from 'vitest';
import type { ActionType, HistoryEntry } from '../domain/history.js';
import { routeTrail } from './route-trail.js';

let counter = 0;

/** A history entry with only what the trail cares about: the action and where it ended. */
function entry(
  action: ActionType,
  toStepId: string,
  metadata: Record<string, unknown> = {},
): HistoryEntry {
  counter += 1;
  return {
    id: `h-${counter}`,
    instanceId: 'req-1',
    action,
    fromStepId: null, // not used by the trail
    toStepId,
    userId: 'someone',
    metadata,
    occurredAt: new Date('2026-01-10T09:00:00Z'),
  };
}

describe('routeTrail', () => {
  it('starts on the initial step', () => {
    expect(routeTrail([entry('start', 'manager')])).toEqual(['manager']);
  });

  it('adds the destination of each approval', () => {
    const history = [entry('start', 'manager'), entry('approve', 'finance'), entry('approve', 'director')];

    expect(routeTrail(history)).toEqual(['manager', 'finance', 'director']);
  });

  it('ignores actions that do not move the request', () => {
    const history = [
      entry('start', 'manager'),
      entry('claim', 'manager'),
      entry('forward', 'manager'),
      entry('release', 'manager'),
    ];

    expect(routeTrail(history)).toEqual(['manager']);
  });

  it('cuts the trail back to the step the request was returned to', () => {
    const history = [
      entry('start', 'manager'),
      entry('approve', 'finance'),
      entry('approve', 'director'),
      entry('return', 'finance'),
    ];

    expect(routeTrail(history)).toEqual(['manager', 'finance']);
  });

  it('keeps one copy of a step even after passing through it twice', () => {
    const history = [
      entry('start', 'manager'),
      entry('approve', 'finance'),
      entry('return', 'manager'), // trail: [manager]
      entry('approve', 'finance'), // trail: [manager, finance]
    ];

    expect(routeTrail(history)).toEqual(['manager', 'finance']);
  });

  it('does not cut the trail on a back_to_sender return: it is a detour', () => {
    const history = [
      entry('start', 'manager'),
      entry('approve', 'finance'),
      entry('approve', 'director'),
      entry('return', 'manager', { mode: 'back_to_sender' }),
    ];

    expect(routeTrail(history)).toEqual(['manager', 'finance', 'director']);
  });

  it('keeps the whole trail after a full detour and its resubmit', () => {
    const history = [
      entry('start', 'manager'),
      entry('approve', 'finance'),
      entry('approve', 'director'),
      entry('return', 'manager', { mode: 'back_to_sender' }),
      entry('resubmit', 'director'), // back to the last step: nothing to add
    ];

    expect(routeTrail(history)).toEqual(['manager', 'finance', 'director']);
  });

  it('still cuts the trail on a follow_flow return', () => {
    const history = [
      entry('start', 'manager'),
      entry('approve', 'finance'),
      entry('return', 'manager', { mode: 'follow_flow' }),
    ];

    expect(routeTrail(history)).toEqual(['manager']);
  });
});
