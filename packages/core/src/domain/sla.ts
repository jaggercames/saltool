// SLA math. The deadline is stored and compared with the clock: no timers, so
// nothing is lost on restart.

import type { ProcessInstance } from './instance.js';

const MINUTE_MS = 60_000;

/** Counted from entering the step, not from updatedAt, which every action changes. */
export function slaDueAt(slaMinutes: number | undefined, enteredAt: Date): Date | null {
  if (slaMinutes === undefined) {
    return null;
  }
  return new Date(enteredAt.getTime() + slaMinutes * MINUTE_MS);
}

/** Pushes the deadline forward by the time on hold. */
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
  /** True only after the deadline, not at it. */
  readonly overdue: boolean;
  readonly onHold: boolean;
}

/** Where the instance stands against its deadline. Null when it has none. */
export function slaStatus(instance: ProcessInstance, now: Date): SlaStatus | null {
  if (instance.slaDueAt === null) {
    return null;
  }
  // On hold, time is frozen at heldSince.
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
