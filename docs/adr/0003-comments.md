# ADR 0003: Comments are a separate collection

- Status: accepted
- Date: 2026-12-22

## Context

A single step may receive many comments: free notes while the instance waits on
the step, plus the comment written when someone concludes it (approve, reject...).
Later, form fields may also produce comments (for example, approving one item).

## Options considered

1. A `comments` list inside `HistoryEntry`. Rejected: the history entry of a step
   is only created when the step is concluded, so notes written before have nowhere
   to go, and the history would have to be edited, breaking its append-only rule.
2. A separate `Comment` collection with a `source` field. **Chosen.**

## Decision

- `Comment` has `instanceId`, `stepId`, `userId`, `text`, `source` and `createdAt`.
- `source` is `'action'` (the comment of a concluding action) or `'note'` (a free
  note). A future `'field'` source may come with dynamic forms.
- An `'action'` comment points to its history entry through `historyEntryId`, and
  is saved in the same atomic commit as the state change.
- **Notes do not change the instance `instanceVersion`.** They do not change state, so two
  people commenting at once, or a note written during an approval, must not cause a
  `VersionConflictError`.
- Adding notes (`engine.addComment`) is a new work stage, 6.5, after `returnTo`.
  Any person involved in the instance may add a note; "involved" is defined there.

## Consequences

- `InstanceRepository.commit` must also accept the action comment, when there is one.
- Listing every comment of a step is a single query on the comment collection.

## Addendum (stage 6.5): adding notes

- `engine.addComment(instanceId, { userId, text })` returns the saved note and
  `engine.getComments(instanceId)` lists action comments and notes together, in the
  order they were written.
- **Involved** means: the user who opened the instance (the `start` history entry),
  or a member of any group of **any step** of the workflow version the instance
  follows, not only the current step. Someone in finance can comment while the
  request is still with the managers. Anyone else gets `NotInvolvedError`.
- A note is not an action: it needs no claim, it is allowed during a detour and on
  closed instances, and it creates no history entry. It is saved with
  `InstanceRepository.addNote`, which does no version check.
- The note's `stepId` is the instance's current step when the note is written.
- Checks run in this order: the instance exists → the user is involved → the text
  is not blank (`CommentRequiredError` with action `'note'`). The text is trimmed.
