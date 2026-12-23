# ADR 0004: A user must claim an instance before acting on it

- Status: accepted
- Date: 2026-12-22

## Context

Several people may belong to the groups of a step. If all of them could act at
any time, two people could work on the same request at once, and each would
believe their decision counted.

## Decision

- An instance enters every step **unclaimed** (`assigneeId: null`): it waits in
  the queue of the step's groups.
- **`claim`**: a member of the current step's groups takes the instance and
  becomes its assignee. Claiming an instance that already has an assignee throws
  `AlreadyClaimedError`.
- **Only the assignee may act**: `approve`, `reject`, `forward`, `return` and
  `release`. Anyone else gets `NotAssigneeError`, including when nobody has
  claimed the instance yet.
- **`claim` takes no comment**: the person just takes the instance.
- **`release`**: the assignee gives the instance back to the queue.
- **`forward`** hands the instance from the assignee to another user.
- `claim`, `release` and `forward` each create a history entry, like every action.
- Free notes (stage 6.5) do **not** require a claim: writing a note is not acting.
- **Order of checks** for every action except `start`: instance exists → instance
  is open → user belongs to a group of the current step (`ForbiddenActionError`)
  → user is the assignee (`NotAssigneeError`). The group check comes first because
  it gives the more useful answer: a user outside the groups could never claim.
  Both checks always run: a user may leave a group while holding an instance.
- When two people claim at the same moment, both read the same `instanceVersion`; the
  second commit fails with `VersionConflictError`, so nobody silently takes an
  instance from someone else.

## Consequences

- Work stage 3 becomes `start` + `claim` + `approve`; `release` joins `forward` in
  stage 5.
- **Known gap, to close in stage 6.6:** if the assignee leaves the step groups (or
  the company), nobody can act on, release or claim the instance: it is stuck.
  A `takeOver` action will let someone take an instance from its assignee; who
  may do it is decided in that stage. **Closed by ADR 0008.**
