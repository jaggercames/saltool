# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.1] - 2026-12-23

Security fixes found by a pentest of 0.1.0. No workflow or business rule changed:
input that matches the TypeScript types behaves exactly as before.

### Security

- **High: a missing id could read or change other requests.** TypeORM 0.3.x, and
  1.x with `invalidWhereValuesBehavior: 'ignore'`, drop a where property whose
  value is `undefined` or `null`. `getHistory(undefined)` and
  `getComments(undefined)` returned the records of every request,
  `claim(undefined, ...)` claimed the first request, and
  `start({ workflowId: undefined })` opened a request on any workflow. Ids and
  versions are now checked at runtime in the engine and again in the TypeORM
  repositories (including the where clause of `commit`), before any query.
- **High (SQLite): simultaneous actions could fail or lose saved work.** A
  `better-sqlite3` DataSource has one connection, which simultaneous transactions
  shared: claims on different requests failed, and on TypeORM 0.3.20 a rollback
  undid claims that had reported success. The repositories now run their
  operations one at a time on SQLite, through a queue per DataSource.
- **Medium: TypeORM versions with known advisories were accepted.** The peer range
  is now `^0.3.31 || ^1.0.0` (GHSA-q2pj-6v73-8rgj, fixed in 0.3.26;
  GHSA-2rp8-mm9q-fp49, fixed in 0.3.31).
- **Low: malformed input was accepted or crashed.** A missing `userId` was
  accepted; `comment: null` or an object threw a `TypeError`; an unknown
  `returnTo` mode acted as `follow_flow`; `updateData` accepted a string as
  `changes`, an own `__proto__` key and `{ field: undefined }`, and read inherited
  properties such as `constructor` as old values. All are now refused with
  `InvalidInputError`, except `null` comments, which count as no comment.

### Added

- `InvalidInputError` (with `field` and `reason`), and the `checkId`,
  `checkVersion` and `checkData` helpers.
- Validation rules `task_step_without_groups`, `invalid_step_type` and
  `invalid_version`; `invalid_sla` also reports SLAs longer than 100 years.
- CI runs the adapter tests on TypeORM 0.3.31 as well as 1.x.
- README notes for applications: `userId` must come from the authenticated
  session, and `getHistory`, `getComments` and `findOverdue` do not check
  permissions.
- ADRs 0014 to 0016.

### Changed

- `start` requires `data` to be a plain object (the type already did).
- `@saltool/typeorm` requires TypeORM 0.3.31 or newer.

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

[Unreleased]: https://github.com/jaggercames/saltool/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/jaggercames/saltool/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/jaggercames/saltool/releases/tag/v0.1.0
