# ADR 0007: Returning an instance to a previous step

- Status: accepted
- Date: 2026-12-22

## Context

A reviewer often needs to send a request back, e.g. finance asks the manager for
a missing quote. "Back" must mean back along the route the request really took,
never a jump forward that skips an approval (and, later, a routing condition).
Sometimes the reviewer wants the request to come straight back to them afterwards,
without going through the steps in between again.

## Decision

- **The route trail.** `routeTrail(history)` replays the history like a browser's
  "back" list: `start` begins it, `approve` adds the step it arrived at, a
  `follow_flow` return cuts it back to the step returned to.
- **Valid targets** are the steps on the trail *before* the current one.
  - The current step → `InvalidReturnTargetError`, reason `'current_step'`.
  - Anything else (never visited, or left behind by an earlier return)
    → reason `'not_on_trail'`.
  Being in the history is not enough: after `manager → finance → return to manager`,
  the trail is `[manager]`, so "returning" to finance is refused.
- `returnTo` requires a comment and clears the assignee: the request waits in the
  queue of the target step's groups.
- Check order: actor (exists → open → group → assignee) → no pending detour →
  comment → target.
- **Two modes**, chosen explicitly by whoever returns (`mode` is required) and
  stored in the history entry's `metadata.mode`:
  - `follow_flow`: after the target step approves, the request follows the normal
    transitions again.
  - `back_to_sender`: a **detour**. The instance remembers the step that returned
    it in `comeBackToStepId`, and the trail is not cut.
- **During a detour** only `claim` (someone must hold it to act), `resubmit` and
  `reject` are allowed. `approve`, `returnTo`, `forward` and `release` throw
  `DetourPendingError`. No detour on top of a detour.
- **`resubmit`** ends a detour: the request goes straight back to
  `comeBackToStepId`, into that step's group queue, and `comeBackToStepId` is
  cleared. Its comment is required. Without a pending detour it throws
  `NoDetourPendingError`. It adds nothing to the trail (it comes back to the
  trail's last step).
- `reject` during a detour closes the instance and clears `comeBackToStepId`.

## Consequences

- While a detour is pending, a holder who disappears cannot release or forward the
  instance; `takeOver` (stage 6.6) is the way out.
- Known gap: `mode` is not checked at runtime. A plain JavaScript caller sending an
  unknown mode gets `follow_flow` behaviour instead of an error.

## Addendum (0.1.1): the mode is checked

The known gap above is closed. `returnTo` refuses any `mode` other than
`follow_flow` and `back_to_sender` with `InvalidInputError` (`field: 'mode'`),
after the permission and comment checks, and nothing is recorded. See ADR 0014.
