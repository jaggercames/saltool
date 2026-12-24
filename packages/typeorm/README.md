# @saltool/typeorm

[TypeORM](https://typeorm.io) persistence for the [Saltool](../../README.md)
workflow engine. It implements the engine's `InstanceRepository` and
`WorkflowRepository` ports.

| Database | Status |
| --- | --- |
| PostgreSQL | Supported, tested in CI (PostgreSQL 16). |
| SQLite (`better-sqlite3`) | Supported, tested (in memory and on disk). Operations run one at a time: see [SQLite](#sqlite). |
| SQL Server (`mssql`) | **Experimental: written but not yet tested against a real server.** |

> **Status:** 0.1.1, pre-release.

## Installation

```bash
npm install @saltool/typeorm @saltool/core typeorm
npm install pg               # or better-sqlite3, or mssql
```

`@saltool/core` and `typeorm` (`^0.3.31 || ^1.0.0`) are peer dependencies: your
application chooses their versions. Requires Node.js 22.12 or newer.

TypeORM versions before 0.3.31 are not supported: they have known security issues
([GHSA-q2pj-6v73-8rgj](https://github.com/advisories/GHSA-q2pj-6v73-8rgj), SQL
injection in `save`/`update`, fixed in 0.3.26;
[GHSA-2rp8-mm9q-fp49](https://github.com/advisories/GHSA-2rp8-mm9q-fp49), code
injection in `migration:generate`, fixed in 0.3.31).

## Usage

```ts
import { DataSource } from 'typeorm';
import { WorkflowEngine } from '@saltool/core';
import {
  saltoolEntities,
  TypeOrmInstanceRepository,
  TypeOrmWorkflowRepository,
} from '@saltool/typeorm';

const dataSource = new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [...saltoolEntities('postgres'), ...yourOwnEntities],
  migrations: ['dist/migrations/*.js'],
});
await dataSource.initialize();

const workflows = new TypeOrmWorkflowRepository(dataSource);
const engine = new WorkflowEngine({
  workflows,
  instances: new TypeOrmInstanceRepository(dataSource),
  membership: yourMembershipProvider,
  clock: { now: () => new Date() },
  ids: { next: () => crypto.randomUUID() },
});
```

`saltoolEntities(database)` takes `'postgres'`, `'better-sqlite3'` or `'mssql'`, and
must match the DataSource `type`: the column types depend on it.

This package ships **no `MembershipProvider`**. Users and groups belong to your
application: implement `getGroupIds(userId)` on top of your own tables or identity
provider.

### Publishing workflows

```ts
await workflows.publish(definition);
```

`publish` runs `validateWorkflow` first and throws `InvalidWorkflowError` (with the
full list in `error.problems`) when anything is wrong. It only ever **inserts**: a
published `(id, version)` never changes, and publishing it again fails. To change a
workflow, publish a new version; requests in progress stay on theirs.

## Tables

| Table | Contents | Indexes |
| --- | --- | --- |
| `saltool_instance` | One row per request: state, data, deadline and hold. | `(status, slaDueAt)`, `assigneeId` |
| `saltool_history` | Append-only history entries. | `instanceId` |
| `saltool_comment` | Action comments and notes. | `instanceId` |
| `saltool_workflow` | Published definitions, keyed by `(id, version)`. | primary key |

- **Dates** keep their instant: `timestamptz` (PostgreSQL), `datetimeoffset`
  (SQL Server), `datetime` stored as UTC text (SQLite).
- **JSON** (request data, history metadata, definitions) uses TypeORM's
  `simple-json`.
- **Comment text** is `text`, or `nvarchar(max)` on SQL Server.
- History and comments have an auto-increment `seq` column that keeps them in
  insertion order. It is internal and never returned.

### Creating the tables

Generate a migration with the TypeORM CLI once the entities are in your
DataSource:

```bash
npx typeorm migration:generate src/migrations/AddSaltool -d src/data-source.ts
```

`synchronize: true` also works for prototypes and tests, but is not recommended in
production.

## Concurrency and transactions

- `create` and `commit` run in a transaction: the instance, its history entry and
  its comment are saved together or not at all.
- `commit` checks the version **inside the UPDATE**
  (`... WHERE id = ? AND instanceVersion = ?`). If no row is updated, it throws
  `InstanceNotFoundError` or `VersionConflictError`. Because the database decides
  row by row, two simultaneous actions on the same request can never both win.
- `findOverdue(now)` returns in-progress requests, not on hold, whose `slaDueAt`
  is before `now`, the oldest deadline first.
- Every id (and version) is checked **before** it reaches a query, and a missing
  or malformed one throws `InvalidInputError`. TypeORM 0.3.x, and 1.x configured
  with `invalidWhereValuesBehavior: 'ignore'`, drop a where property whose value
  is `undefined` or `null`: without the check, `getHistory(undefined)` would
  return the history of every request.

### SQLite

With `better-sqlite3`, a DataSource has **a single connection**. Two transactions
started at the same time would share it: the second fails, or a rollback undoes
work that was already reported as saved. So on SQLite the repositories run their
operations **one at a time**, in arrival order, through a queue that belongs to
the DataSource (every repository built on it shares the queue). A failed operation
never blocks the next ones. PostgreSQL and SQL Server do not use the queue: their
pool gives each transaction its own connection.

**The queue only covers Saltool's own operations.** A transaction your application
opens on the same DataSource (`dataSource.transaction(...)`, a query runner) runs
outside it and can still collide with Saltool's. If your application writes to
that database too, give Saltool its own DataSource, or prefer PostgreSQL. SQLite
suits development, tests and single-process applications; PostgreSQL is
recommended in production.

## Running the tests

From the repository root:

```bash
pnpm test                                             # SQLite only
SALTOOL_TEST_POSTGRES_URL=postgres://... pnpm test    # also PostgreSQL
SALTOOL_TEST_MSSQL_URL=mssql://... pnpm test          # also SQL Server
```

**Use a throwaway database:** the suite drops and recreates the `saltool_*`
tables.

## License

[MIT](LICENSE)
