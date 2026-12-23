# ADR 0010: SLA deadlines and pausing the clock

- Status: accepted
- Date: 2026-12-23

## Context

Each step may have a service level: how long a request may stay there. Teams need
to see which requests are late, and to stop the clock while a request waits on
something outside the process (a supplier quote, a correction by the requester).

## Options considered

How to know when a step is due:
1. Compute it from `updatedAt`. Rejected: `updatedAt` changes on every action, so
   a claim or a forward would restart the deadline.
2. A timer inside the engine. Rejected: timers are lost whenever the server
   restarts, and the core has no I/O.
3. **Store the deadline (`slaDueAt`) and compare it with the injected clock.**
   Chosen: it survives restarts, is queryable with an index, and stays pure.

## Decision

- `Step.slaMinutes` (optional, a whole number greater than zero) counts
  **wall-clock minutes**: nights and weekends included. Business calendars are
  out of scope for now.
- `slaDueAt` is set when a request **enters** a step: `start`, `approve`,
  `returnTo` and the `resubmit` that ends a detour. Not on `claim`. Returning to
  a step starts a fresh deadline there.
- The final `approve`, `reject` and `cancel` clear `slaDueAt`.
- An instance is **on hold** when `holdReason` is set (`'paused'` or
  `'awaiting_requester'`), with `heldSince` telling since when.
- Ending a hold (`resume`, the requester's `resubmit`, `takeOver`) pushes
  `slaDueAt` forward by the time held. Pausing never erases lateness: a request
  paused 10 minutes late comes back 10 minutes late.
- `pause` (comment required) and `resume` (comment optional) belong to the assignee.
- While on hold, actions that move the request (`approve`, `reject`, `release`,
  `forward`, `returnTo`, `pause`, `returnToRequester`, a detour `resubmit`,
  `updateData`) throw `InstanceOnHoldError`. The check runs after the group and
  assignee checks. `takeOver` ends any hold.
- Pure helpers live in `domain/sla.ts`: `slaDueAt`, `extendDueAt` and
  `slaStatus(instance, now)`, which reports `remainingMs` (frozen on hold) and
  `overdue` (`remainingMs < 0`: at the exact deadline it is not late yet).
- `engine.findOverdue()` asks the repository for in-progress requests, not on
  hold, with `slaDueAt < now`, the oldest deadline first.

## Consequences

- `InstanceRepository` gains `findOverdue(now)`. Notifications and escalation are
  left to the application, which can poll `findOverdue` on a schedule.
