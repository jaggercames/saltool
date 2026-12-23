# ADR 0005: Ports and optimistic concurrency

- Status: accepted
- Date: 2026-12-22

## Context

The engine must work with any database and any user directory, and two people
acting on the same instance at once must never overwrite each other silently.

## Decision

- The engine talks only to **ports** (interfaces): `WorkflowRepository`,
  `InstanceRepository`, `MembershipProvider`, `Clock`, `IdGenerator`.
  In-memory implementations live in the core, for tests and examples only.
- Repositories return `null` (or an empty list) when nothing is found. Turning
  that into a domain error is the engine's job, so business rules stay in one place.
- **`InstanceRepository` owns everything that belongs to an instance**: state,
  history and comments (the instance is the aggregate root). A database
  implementation may still keep them in separate tables.
- `commit` receives one named object, `InstanceChange`: the new instance, the
  `expectedInstanceVersion`, the history entry and the action comment (or null).
  It saves all of them or none.
- The instance's concurrency counter is called **`instanceVersion`** so it is never
  confused with `workflowVersion`. It starts at 1.
- **The engine increments `instanceVersion`**; the repository only checks that the
  stored value equals `expectedInstanceVersion`, otherwise it throws
  `VersionConflictError`.
- Free notes (`addNote`) skip the version check and do not change the instance.

## Consequences

- A database implementation must run the check and the writes in one transaction,
  e.g. `UPDATE ... WHERE id = ? AND instance_version = ?` and fail when no row
  was updated.
