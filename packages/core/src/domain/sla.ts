// Service level (SLA) arithmetic. Pure functions only: the engine stores a deadline
// (slaDueAt) and compares it with the injected clock. There is no timer, because a
// timer would be lost whenever the server restarts.

import type { ProcessInstance } from './instance.js';

const MINUTE_MS = 60_000;

/**
 * The deadline of a step: the moment the request entered it plus the step minutes.
 * Counted from entering the step, not from updatedAt: updatedAt changes on every
 * action, so a claim or a forward would restart the deadline.
 */
export function slaDueAt(slaMinutes: number | undefined, enteredAt: Date): Date | null {
  if (slaMinutes === undefined) {
    return null;
  }
  return new Date(enteredAt.getTime() + slaMinutes * MINUTE_MS);
}

/** Pushes a deadline forward by the time the clock was stopped (heldSince → now). */
export function extendDueAt(dueAt: Date | null, heldSince: Date, now: Date): Date | null {
  if (dueAt === null) {
    return null;
  }
  return new Date(dueAt.getTime() + (now.getTime() - heldSince.getTime()));
}

export interface SlaStatus {
  readonly dueAt: Date;
  /** Negative when late. Frozen while the instance is on hold. */
  readonly remainingMs: number;
  /** True only after the deadline: at the exact deadline it is not late yet. */
  readonly overdue: boolean;
  readonly onHold: boolean;
}

/** Where the instance stands against its deadline. Null when it has none. */
export function slaStatus(instance: ProcessInstance, now: Date): SlaStatus | null {
  if (instance.slaDueAt === null) {
    return null;
  }
  // On hold the clock stopped at heldSince: time left (or late) stays what it was then.
  const heldSince = instance.holdReason !== null ? instance.heldSince : null;
  const stoppedAt = heldSince ?? now;
  const remainingMs = instance.slaDueAt.getTime() - stoppedAt.getTime();
  return {
    dueAt: instance.slaDueAt,
    remainingMs,
    overdue: remainingMs < 0,
    onHold: heldSince !== null,
  };
}
