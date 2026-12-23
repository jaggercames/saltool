# ADR 0011: Corrections by the requester

- Status: accepted
- Date: 2026-12-23

## Context

Reviewers often need the requester to fix or complete the request (attach a
quote, change a quantity) without sending it back through earlier steps.
`returnTo` moves between steps, and the requester usually belongs to none of
the step groups.

## Decision

- `instance.requesterId` records who opened the request. It never changes.
  `isInvolved` (who may add notes) now reads it instead of the history.
- `returnToRequester(id, { userId, comment })`: the assignee hands the request
  to its requester on the **same step**; `assigneeId` becomes `requesterId` and
  the clock stops with `holdReason: 'awaiting_requester'`. Comment required;
  not allowed during a detour. History metadata: `previousAssigneeId`.
- While it awaits them, the requester may call `updateData` and `resubmit`
  **without the group check**. Nobody else may resubmit it.
- The requester's `resubmit` sends the request back to the **queue** of the same
  step (`assigneeId: null`) and pushes the deadline by the time waited.
- `updateData(id, { userId, changes, comment? })` is also available to the
  assignee. It merges **top-level fields only** (a nested object replaces the old
  one as a whole). No field given: `NoDataChangesError`.
- The history entry of `updateData` keeps `metadata.changes` as
  `{ field: { from, to } }`, with `null` as the old value of a new field
  (`undefined` would vanish in JSON).

## Consequences

- Every change to the request data is auditable, field by field.
