import { describe, expect, it } from 'vitest';
import type { ProcessInstance } from './instance.js';
import { extendDueAt, slaDueAt, slaStatus } from './sla.js';

const at = (time: string) => new Date(`2026-01-10T${time}:00Z`);
const MINUTE = 60_000;

/** Only the fields slaStatus reads matter; the rest is filler. */
function instance(fields: Partial<ProcessInstance>): ProcessInstance {
  return {
    id: 'req-1',
    workflowId: 'purchase_request',
    workflowVersion: 1,
    requesterId: 'maria',
    currentStepId: 'manager_review',
    status: 'in_progress',
    assigneeId: null,
    data: {},
    instanceVersion: 1,
    createdAt: at('09:00'),
    updatedAt: at('09:00'),
    closedAt: null,
    comeBackToStepId: null,
    slaDueAt: null,
    holdReason: null,
    heldSince: null,
    ...fields,
  };
}

describe('slaDueAt', () => {
  it('adds the step minutes to the moment the request entered the step', () => {
    expect(slaDueAt(90, at('09:00'))).toEqual(at('10:30'));
  });

  it('is null when the step has no SLA', () => {
    expect(slaDueAt(undefined, at('09:00'))).toBeNull();
  });
});

describe('extendDueAt', () => {
  it('pushes the deadline forward by the time spent on hold', () => {
    expect(extendDueAt(at('10:00'), at('09:15'), at('09:45'))).toEqual(at('10:30'));
  });

  it('keeps no deadline as no deadline', () => {
    expect(extendDueAt(null, at('09:15'), at('09:45'))).toBeNull();
  });
});

describe('slaStatus', () => {
  it('is null when the instance has no deadline', () => {
    expect(slaStatus(instance({ slaDueAt: null }), at('09:30'))).toBeNull();
  });

  it('counts the time left while the clock runs', () => {
    expect(slaStatus(instance({ slaDueAt: at('10:00') }), at('09:30'))).toEqual({
      dueAt: at('10:00'),
      remainingMs: 30 * MINUTE,
      overdue: false,
      onHold: false,
    });
  });

  it('is not overdue at the exact moment of the deadline', () => {
    const status = slaStatus(instance({ slaDueAt: at('10:00') }), at('10:00'));

    expect(status?.remainingMs).toBe(0);
    expect(status?.overdue).toBe(false);
  });

  it('is overdue one moment after the deadline', () => {
    const status = slaStatus(instance({ slaDueAt: at('10:00') }), new Date(at('10:00').getTime() + 1));

    expect(status?.overdue).toBe(true);
  });

  it('freezes the time left while on hold', () => {
    const paused = instance({ slaDueAt: at('10:00'), holdReason: 'paused', heldSince: at('09:20') });

    expect(slaStatus(paused, at('11:00'))).toEqual({
      dueAt: at('10:00'),
      remainingMs: 40 * MINUTE,
      overdue: false,
      onHold: true,
    });
  });

  it('a request paused while late stays exactly as late', () => {
    const paused = instance({ slaDueAt: at('10:00'), holdReason: 'paused', heldSince: at('10:10') });

    const status = slaStatus(paused, at('12:00'));

    expect(status?.remainingMs).toBe(-10 * MINUTE);
    expect(status?.overdue).toBe(true);
  });

  it('a request resumed after a pause is as late as when it was paused', () => {
    // Paused 10 minutes late, resumed 50 minutes later: the deadline moves 50 minutes.
    const resumedDueAt = extendDueAt(at('10:00'), at('10:10'), at('11:00'));

    const status = slaStatus(instance({ slaDueAt: resumedDueAt }), at('11:00'));

    expect(status?.remainingMs).toBe(-10 * MINUTE);
  });
});
