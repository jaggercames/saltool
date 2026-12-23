# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-23

First versioned release: deadlines, corrections, cancellation and a database
adapter.

### Added

- **SLA.** `Step.slaMinutes` (wall-clock minutes) and `slaDueAt`, `holdReason`,
  `heldSince` on instances. The clock starts when a request enters a step and is
  pushed forward by the time on hold. `slaStatus(instance, now)` and
  `engine.findOverdue()`; `InstanceRepository.findOverdue(now)`.
- **Actions** `pause`, `resume`, `returnToRequester`, `updateData` (with
  `{ from, to }` change records) and `cancel` (new final status `cancelled`).
- `instance.requesterId`.
- Errors `InstanceOnHoldError`, `NotPausedError` and `NoDataChangesError`.
- Validation rules `duplicate_step_id`, `ambiguous_approve` and `invalid_sla`.
- **`@saltool/typeorm` 0.1.0**: `saltoolEntities`, `TypeOrmInstanceRepository`
  and `TypeOrmWorkflowRepository` for PostgreSQL and SQLite, with SQL Server as
  experimental. `InvalidWorkflowError`.
- Compiled ESM output with type declarations for both packages.
- ADRs 0010 to 0013.

### Changed

- Actions that move a request are refused while it is on hold; `takeOver` ends
  any hold.
- Notes check involvement with `requesterId` instead of reading the history.
- A fork or a loop with two `approve` transitions on one step is now reported as
  `ambiguous_approve`.
- Node.js 22.12 or newer is required.

## 0.0.0 - 2026-12-23

Initial phase, never published.

### Added

- `@saltool/core` workflow engine with the actions `start`, `claim`, `release`,
  `forward`, `approve`, `reject`, `returnTo` (modes `follow_flow` and
  `back_to_sender`), `resubmit` and `takeOver`.
- Free notes with `addComment`, and `getHistory` / `getComments` queries.
- Versioned workflow definitions: each instance stays on the version it started with.
- Optimistic concurrency through `instanceVersion` and `VersionConflictError`.
- Atomic commits of instance state, history entry and comment.
- `validateWorkflow` with seven structural rules.
- Ports (`WorkflowRepository`, `InstanceRepository`, `MembershipProvider`,
  `Clock`, `IdGenerator`) with in-memory adapters.
- Typed domain errors extending `SaltoolError`.
- Architecture Decision Records 0001 to 0009.

[Unreleased]: https://github.com/jaggercames/saltool/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/jaggercames/saltool/releases/tag/v0.1.0
