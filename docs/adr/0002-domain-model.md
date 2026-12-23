# ADR 0002: Domain model of the engine

- Status: accepted
- Date: 2026-12-22

## Context

The engine needs a small, stable vocabulary: how a process is described, how a
running request looks, and how we remember what happened.

## Decision

- **Definition vs. execution.** `WorkflowDefinition`, `Step` and `Transition`
  describe a process and never change while it runs. `ProcessInstance` and
  `HistoryEntry` describe what actually happens.
- **Version belongs to the whole definition**, not to each step. An instance keeps
  the `workflowVersion` it started with, because a change to one step often changes
  where *other* steps lead.
- **Transitions are a separate list** on the definition (`from`, `to`, `action`),
  not nested inside each step. This mirrors process diagrams, where arrows are
  objects of their own, and leaves room for future conditions and gateways.
  The order of the list has no meaning: the engine searches it.
- **The assignee is `null` whenever an instance enters a step** (on start, approve
  and return): the instance waits in the queue of the step's groups.
- **Anyone may start an instance** in this phase. Permission checks apply to every
  other action.
- **All engine errors extend `SaltoolError`** and carry the data that explains them
  (ids, versions, status), not only a message. `WorkflowNotFoundError` was added for
  `start` with an unknown workflow.
- **Everything is `readonly`.** The engine builds new objects instead of mutating.
- **`HistoryEntry.fromStepId` is `null` only for `start`.**

## Consequences

- Validating a definition must check that every `from` and `to` points to a real step.
- Comments are not part of the history entry; see ADR 0003.
