# ADR 0015: SQLite runs one operation at a time

- Status: accepted
- Date: 2026-12-23
- Version: 0.1.1

## Context

With `better-sqlite3`, a TypeORM DataSource has a single connection, and
simultaneous transactions share it. The pentest of 0.1.0 confirmed, in memory and
on disk:

- TypeORM 0.3.20: with A's claim and two claims of B in parallel, the claims that
  reported success were not saved when the third failed with
  `VersionConflictError` (its rollback undid them);
- TypeORM 0.3.31 and 1.1.4: simultaneous claims failed with "cannot start a
  transaction within a transaction" or `TransactionNotStartedError`, even on
  different requests.

The concurrency test of 0.1.0 was skipped on SQLite.

## Options

- **(a) A queue in the adapter, for SQLite only.** Operations wait their turn.
  Correct results; SQLite allows one writer at a time anyway, so little is lost.
- **(b) Document SQLite as "development only".** No code, but a silent data loss
  (a success that was never saved) would stay in a supported configuration.

## Decision

Option (a), the pentest's recommendation.

- `oneAtATime(dataSource, operation)` in `src/one-at-a-time.ts` chains each
  operation after the previous one of the same DataSource.
- The queue belongs to the **DataSource**, kept in a `WeakMap`: an instance
  repository and a workflow repository on the same DataSource share one
  connection, so they share one queue.
- It covers **every** repository operation: `create`, `commit`, `addNote`,
  `publish` and the reads too (`get`, `getHistory`, `getComments`, `findOverdue`,
  `getLatest`, `get`). A read running in the middle of another operation's
  transaction on the shared connection would see data that may still be rolled
  back.
- A failed operation rejects for its caller only; the queue moves on.
- Only `better-sqlite3` is queued. PostgreSQL and SQL Server run operations at
  once: their pool gives each transaction its own connection.
- Id checks (ADR 0014) run before an operation enters the queue.

## Consequences

- The simultaneous-claims test runs on SQLite again, in memory and on disk, with
  two new tests: claims on different requests are all saved; every claim that
  reported success is saved with its history.
- The queue does not cover transactions the application opens itself on the same
  DataSource. The package README says so and recommends a separate DataSource or
  PostgreSQL in that case.
- The queue works within one process. Several processes writing to one SQLite
  file still rely on SQLite's own locking.
