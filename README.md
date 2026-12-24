<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/saltool-logo-dark.png">
    <img src="docs/assets/saltool-logo-light.png" alt="Saltool" width="420">
  </picture>
</p>

<p align="center">
  <strong>An embeddable workflow engine for approval processes, written in TypeScript.</strong>
</p>

<p align="center">
  <a href="https://github.com/jaggercames/saltool/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/jaggercames/saltool/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-3178c6.svg">
  <img alt="Node.js 22.12+" src="https://img.shields.io/badge/node-%3E%3D22.12-339933.svg">
  <img alt="Runtime dependencies: 0" src="https://img.shields.io/badge/runtime%20dependencies-0-brightgreen.svg">
  <img alt="Status: pre-release" src="https://img.shields.io/badge/status-pre--release-orange.svg">
</p>

---

Saltool is an open-source **BPMS** (Business Process Management System). Its heart
is **`@saltool/core`**, a workflow engine that moves requests through multi-step
approval processes, such as purchase requests, vacation requests or document
reviews, tracks their deadlines, and keeps a complete audit trail of every decision.

The core has **no database, no HTTP layer and no UI**. It talks to the outside world
only through small interfaces (ports), so you can plug it into any stack: an Express
API with PostgreSQL, a serverless function, a CLI, or a test suite.

| Package | What it is |
| --- | --- |
| [`@saltool/core`](packages/core) | The workflow engine. Zero runtime dependencies. |
| [`@saltool/typeorm`](packages/typeorm) | Persistence with TypeORM: PostgreSQL, SQLite, and SQL Server (experimental). |

## Table of contents

- [Features](#features)
- [Project status](#project-status)
- [Getting started](#getting-started)
- [Quick start](#quick-start)
- [Core concepts](#core-concepts)
- [Actions](#actions)
- [Deadlines (SLA)](#deadlines-sla)
- [Validating a workflow](#validating-a-workflow)
- [Plugging in your infrastructure](#plugging-in-your-infrastructure)
- [Persistence with TypeORM](#persistence-with-typeorm)
- [Errors](#errors)
- [Architecture and design decisions](#architecture-and-design-decisions)
- [Project structure](#project-structure)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)

## Features

- **Versioned workflow definitions.** Each request is pinned to the version it
  started with, so publishing a new version never breaks requests in progress.
- **Claim before acting.** A request is worked on by one person at a time; group
  members claim it from a shared queue, and can release or forward it.
- **Returns and detours.** Send a request back to any step it already passed,
  either to follow the flow again or to come straight back after a fix.
- **Deadlines (SLA).** Give each step a deadline, pause the clock while waiting on
  something outside the process, and list the overdue requests.
- **Corrections by the requester.** Hand a request back to whoever opened it to
  fix its data, without leaving the step.
- **Admin take over and cancellation.** Unblock requests held by someone who left
  the team; let requesters withdraw what they no longer need.
- **Comments and notes.** Comments attached to decisions, plus free notes from
  anyone involved, even after the request is closed.
- **Append-only audit trail.** Every action is recorded with who, when, from where
  and to where.
- **Optimistic concurrency.** Two people acting on the same request at the same
  moment cannot overwrite each other: the second one gets a `VersionConflictError`.
- **Atomic changes.** A state change, its history entry and its comment are saved
  together in a single repository call.
- **Definition validation.** Catch broken workflows (unknown steps, dead ends,
  loops with no way out) before they reach production.
- **Deterministic by design.** Clock and ID generator are injected, so every
  behavior is testable to the millisecond.
- **Typed domain errors.** Every failure is a specific error class carrying the
  data that explains it.

## Project status

Saltool is at version **0.1.1**, in active early development. The engine and the
TypeORM adapter are covered by an extensive test suite, but the public API may
still change before 1.0. See the [roadmap](#roadmap) and the
[changelog](CHANGELOG.md).

## Getting started

**Requirements:** Node.js 22.12 or newer, and [pnpm](https://pnpm.io) (the exact
version is pinned in `package.json` and can be activated with Corepack).

```bash
git clone https://github.com/jaggercames/saltool.git
cd saltool
corepack enable
pnpm install

pnpm test        # build the core, then run every package's tests
pnpm typecheck   # strict TypeScript check
pnpm build       # compile every package to dist/
```

The TypeORM tests always run on SQLite. To also run them on PostgreSQL or SQL
Server, set `SALTOOL_TEST_POSTGRES_URL` or `SALTOOL_TEST_MSSQL_URL`. **Use a
throwaway database:** the suite drops and recreates the `saltool_*` tables.

```bash
docker run --rm -d --name saltool-pg -e POSTGRES_PASSWORD=postgres -p 55432:5432 postgres:16
SALTOOL_TEST_POSTGRES_URL=postgres://postgres:postgres@localhost:55432/postgres pnpm test
docker stop saltool-pg
```

## Quick start

The example below runs a purchase request through two approval steps, using the
in-memory adapters that ship with the core.

```ts
import {
  InMemoryInstanceRepository,
  InMemoryMembershipProvider,
  InMemoryWorkflowRepository,
  SequentialIdGenerator,
  WorkflowEngine,
  purchaseRequestV1,
  validateWorkflow,
} from '@saltool/core';

// 1. Make sure the definition is sound before using it.
validateWorkflow(purchaseRequestV1); // => [] (no problems)

// 2. Wire the engine. Swap the in-memory adapters for your own in production.
const engine = new WorkflowEngine({
  workflows: new InMemoryWorkflowRepository([purchaseRequestV1]),
  instances: new InMemoryInstanceRepository(),
  membership: new InMemoryMembershipProvider(
    new Map([
      ['maria', []],
      ['ana', ['managers']],
      ['carlos', ['finance']],
    ]),
  ),
  clock: { now: () => new Date() },
  ids: new SequentialIdGenerator(),
});

// 3. Run a request through the process.
const request = await engine.start({
  workflowId: 'purchase_request',
  userId: 'maria',
  data: { item: 'Notebook', quantity: 3 },
});

await engine.claim(request.id, { userId: 'ana' });
await engine.approve(request.id, { userId: 'ana', comment: 'Within budget.' });

await engine.claim(request.id, { userId: 'carlos' });
const finished = await engine.approve(request.id, { userId: 'carlos' });

finished.status; // => 'approved'
await engine.getHistory(request.id); // => start, claim, approve, claim, approve
```

## Core concepts

| Concept | What it is |
| --- | --- |
| **Workflow definition** | The blueprint of a process: its steps, its transitions and which step comes first. Identified by `id` + `version`. |
| **Step** | One stage of the process. A `task` step is worked on by members of its `allowedGroupIds`; an `end` step closes the request. |
| **Transition** | A directed link between two steps, triggered by an action (currently `approve`). |
| **Process instance** | One real request running through a definition: its current step, status, assignee, data and `instanceVersion`. |
| **History entry** | An immutable record of one action: who did it, when, and from which step to which step. |
| **Comment** | Text attached to an instance: either the comment of an action, or a free note. |

The example workflow shipped with the core:

```mermaid
flowchart LR
  manager_review["Manager review<br/>(managers)"] -- approve --> finance_review["Finance review<br/>(finance)"]
  finance_review -- approve --> done(["Done"])
```

A request moves through these states:

```mermaid
stateDiagram-v2
  [*] --> in_progress: start
  in_progress --> in_progress: claim / release / forward / return / resubmit / take over / pause / resume / update data
  in_progress --> approved: approve on the last step
  in_progress --> rejected: reject
  in_progress --> cancelled: cancel
  approved --> [*]
  rejected --> [*]
  cancelled --> [*]
```

## Actions

All actions are methods of `WorkflowEngine`. Each one validates permissions, saves
the change atomically and returns the updated instance.

| Method | Who may call it | What it does |
| --- | --- | --- |
| `start(input)` | Anyone | Opens a request on the latest version of a workflow. |
| `claim(id, input)` | A member of the current step's groups | Takes the request from the group queue. |
| `release(id, input)` | The assignee | Puts the request back in the queue. Comment required. |
| `forward(id, input)` | The assignee | Hands the request to another member of the step's groups. |
| `approve(id, input)` | The assignee | Moves to the next step, or closes the request as `approved`. |
| `reject(id, input)` | The assignee | Closes the request as `rejected`. Comment required. |
| `returnTo(id, input)` | The assignee | Sends the request back to a step already passed. Mode `follow_flow` follows the transitions again; mode `back_to_sender` comes straight back on resubmit. Comment required. |
| `resubmit(id, input)` | The assignee, during a detour | Sends the request back to the step that returned it. Comment required. |
| `takeOver(id, input)` | A member of the admin group | Hands a request to another member of the step's groups, or back to the queue. Ends any hold. Comment required. |
| `pause(id, input)` | The assignee | Stops the SLA clock while waiting on something outside the process. Comment required. |
| `resume(id, input)` | The assignee | Restarts the clock; the deadline moves by the time paused. |
| `returnToRequester(id, input)` | The assignee | Hands the request to its requester for a correction, on the same step, with the clock stopped. Comment required. |
| `updateData(id, input)` | The assignee, or the requester while it awaits them | Changes top-level fields of the request data; each change is recorded as `{ from, to }`. |
| `cancel(id, input)` | The requester or an admin | Closes the request as `cancelled`. Works on hold. Comment required. |
| `addComment(id, input)` | Anyone involved | Adds a free note. Does not change the instance or its history. |
| `getHistory(id)` | — | Lists the history entries, oldest first. |
| `getComments(id)` | — | Lists action comments and notes, in the order they were written. |
| `findOverdue()` | — | Lists open requests past their deadline, the oldest deadline first. |

While a request awaits its requester, the requester may `updateData` and
`resubmit` it, without belonging to the step's groups; the `resubmit` puts it back
in the queue of the same step.

> The engine answers "may this user do this action on this step?" using groups from
> your `MembershipProvider`. Authentication and broader authorization stay in your
> application.

### Security notes for applications

- **`userId` must come from the authenticated session**, never from the request
  body or the query string. The engine trusts the `userId` it receives: it is the
  identity every permission check is made for.
- **`getHistory`, `getComments` and `findOverdue` do not check permissions.** They
  return whatever is stored. Decide in your application who may see a request (for
  example, its requester and the members of its steps' groups) before exposing
  them.
- **Inputs are checked at runtime.** TypeScript types vanish at runtime, so the
  engine checks what a plain JavaScript caller or a JSON body could get wrong: ids
  and `userId` must be non-empty strings (checked before anything is read),
  comments must be text (`null` counts as no comment), `mode` must be a known
  mode, and request `data` and `changes` must be plain objects without a
  `__proto__` field. A bad value throws `InvalidInputError`, which names the
  `field`. Permission checks still come before checks of the content (comment,
  mode, changes).

## Deadlines (SLA)

Give a step a deadline with `slaMinutes`. The clock starts when a request
**enters** the step (not when someone claims it), and a new stay on a step starts
a new deadline.

```ts
{ id: 'finance_review', name: 'Finance review', type: 'task', allowedGroupIds: ['finance'], slaMinutes: 480 }
```

- **Wall-clock minutes.** The SLA counts every minute, nights and weekends
  included. Business hours and holiday calendars are not supported yet.
- **No timers.** The engine stores the deadline (`slaDueAt`) and compares it with
  the injected clock, so nothing is lost when the server restarts.
- **Holds stop the clock.** `pause` and `returnToRequester` stop it; `resume`, the
  requester's `resubmit` and `takeOver` restart it, pushing the deadline forward by
  the time held. Pausing never erases lateness: a request paused 10 minutes late
  comes back 10 minutes late.

```ts
import { slaStatus } from '@saltool/core';

slaStatus(instance, new Date());
// => { dueAt, remainingMs, overdue, onHold } or null when there is no deadline

await engine.findOverdue(); // open requests past their deadline, oldest first
```

Notifications and escalation are up to your application: for example, call
`findOverdue()` from a scheduled job.

## Validating a workflow

`validateWorkflow(definition)` is a pure function that returns **every** problem
found. An empty list means the definition is valid. Each problem carries a stable
`code`, the `stepId` it concerns (so an editor can highlight it) and a readable
`message`.

| Code | Rule |
| --- | --- |
| `missing_initial_step` | The initial step exists. |
| `initial_step_is_end` | The initial step is not an end step. |
| `unknown_transition_step` | Every transition starts and ends on an existing step. |
| `end_step_has_transitions` | No transition leaves an end step. |
| `task_step_without_approve` | Every task step has an `approve` transition. |
| `unreachable_step` | Every step can be reached from the initial step. |
| `cannot_reach_end` | Every task step can reach an end step (no loops without a way out). |
| `duplicate_step_id` | Step ids are unique. |
| `ambiguous_approve` | A step has at most one `approve` transition. |
| `invalid_sla` | `slaMinutes`, when present, is a whole number greater than zero and at most 100 years (52,560,000 minutes). |
| `task_step_without_groups` | Every task step has at least one allowed group, so somebody can claim it. |
| `invalid_step_type` | A step type is `task` or `end` (case-sensitive). |
| `invalid_version` | The version is a whole number greater than zero. Reported with `stepId: ''`, as it concerns the whole definition. |

```ts
const problems = validateWorkflow(definition);
if (problems.length > 0) {
  // e.g. { code: 'unreachable_step', stepId: 'audit', message: 'Step audit cannot be reached from the initial step' }
}
```

## Plugging in your infrastructure

The engine depends only on these interfaces. In-memory implementations are
included for tests and examples.

| Port | Responsibility | In-memory adapter |
| --- | --- | --- |
| `WorkflowRepository` | Reads workflow definitions by id and version. | `InMemoryWorkflowRepository` |
| `InstanceRepository` | Stores instances, history and comments; finds overdue requests. | `InMemoryInstanceRepository` |
| `MembershipProvider` | Tells which groups a user belongs to. | `InMemoryMembershipProvider` |
| `Clock` | Tells the current time. | `FixedClock` |
| `IdGenerator` | Creates unique ids. | `SequentialIdGenerator` |

When implementing `InstanceRepository` on a real database, two guarantees matter:

1. **Atomicity.** `commit(change)` saves the new instance state, its history entry
   and its optional comment in a single transaction: all or nothing.
2. **Optimistic concurrency.** `commit` must reject the change with a
   `VersionConflictError` when the stored `instanceVersion` differs from
   `change.expectedInstanceVersion`. With SQL this is typically an
   `UPDATE ... WHERE id = ? AND instance_version = ?` that must affect exactly one row.

To give someone the right to take over and cancel requests, pass `adminGroupId`
to the engine. Without it, nobody may take over, and only requesters may cancel.

## Persistence with TypeORM

[`@saltool/typeorm`](packages/typeorm) implements both repositories with
[TypeORM](https://typeorm.io) (`^0.3.31 || ^1.0.0`), for **PostgreSQL** and
**SQLite**. **SQL Server support is experimental: it is written but not yet tested
against a real server.** On SQLite the repositories run their operations one at a
time, because a SQLite DataSource has a single connection; PostgreSQL is
recommended in production (see the [package README](packages/typeorm/README.md#sqlite)).

```ts
import { DataSource } from 'typeorm';
import { WorkflowEngine, purchaseRequestV1 } from '@saltool/core';
import { saltoolEntities, TypeOrmInstanceRepository, TypeOrmWorkflowRepository } from '@saltool/typeorm';

const dataSource = new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [...saltoolEntities('postgres'), ...yourOwnEntities],
});
await dataSource.initialize();

const workflows = new TypeOrmWorkflowRepository(dataSource);
await workflows.publish(purchaseRequestV1); // validates first; a published version never changes

const engine = new WorkflowEngine({
  workflows,
  instances: new TypeOrmInstanceRepository(dataSource),
  membership: yourMembershipProvider, // users and groups stay in your application
  clock: { now: () => new Date() },
  ids: { next: () => crypto.randomUUID() },
});
```

Each `commit` runs in a transaction and checks `instanceVersion` inside the UPDATE
itself, so two simultaneous actions can never both win. See the
[package README](packages/typeorm/README.md) for tables, column types and
migrations.

## Errors

Every error thrown on purpose extends `SaltoolError`, and exposes the data that
explains it (for example, `VersionConflictError` has `expectedVersion` and
`actualVersion`).

| Error | Thrown when |
| --- | --- |
| `WorkflowNotFoundError` | The workflow (or the requested version) does not exist. |
| `InstanceNotFoundError` | The instance does not exist. |
| `InstanceClosedError` | An action targets an approved, rejected or cancelled instance. |
| `ForbiddenActionError` | The user is not allowed to perform the action on this step. |
| `NotAssigneeError` | The user has not claimed the instance, or someone else holds it. |
| `AlreadyClaimedError` | The instance is already claimed. |
| `VersionConflictError` | Someone else changed the instance in the meantime. |
| `InvalidTransitionError` | The current step has no transition for the action. |
| `CommentRequiredError` | A mandatory comment is missing or blank. |
| `InvalidReturnTargetError` | The return target is the current step or was never visited. |
| `InvalidForwardTargetError` | The target user is the current holder or is outside the step's groups. |
| `DetourPendingError` | The action is not allowed while a detour is pending. |
| `NoDetourPendingError` | `resubmit` was called with no pending detour. |
| `StepNotFoundError` | A definition references a step that does not exist. |
| `NotInvolvedError` | Someone outside the process tried to add a note. |
| `InstanceOnHoldError` | The action needs the clock running, but the request is on hold. |
| `NotPausedError` | `resume` was called on a request that is not paused. |
| `NoDataChangesError` | `updateData` was called without any field. |
| `InvalidInputError` | A value received at runtime has the wrong shape: a missing id or `userId`, a comment that is not text, an unknown `mode`, `data` or `changes` that are not plain objects. `error.field` names it. |
| `InvalidWorkflowError` | `@saltool/typeorm`: publishing a definition that `validateWorkflow` rejects. |

## Architecture and design decisions

- **Ports and adapters.** `packages/core` imports no database, ORM, web framework
  or I/O library. Everything external comes in through an interface.
- **Aggregate.** An instance, its history and its comments are stored and changed
  together through `InstanceRepository`.
- **Test-first.** Every behavior was specified as a test before being implemented;
  test names read as sentences describing that behavior.

Every significant decision is recorded as an
[Architecture Decision Record](docs/adr/README.md), including the options that
were considered and rejected.

## Project structure

```text
.
├── docs/
│   ├── adr/                 # Architecture Decision Records
│   └── assets/              # Logo and icon
└── packages/
    ├── core/                # @saltool/core
    │   └── src/
    │       ├── domain/      # Types, errors, SLA helpers and workflow validation
    │       ├── engine/      # WorkflowEngine and its tests
    │       ├── ports/       # Interfaces the engine depends on
    │       ├── in-memory/   # Reference adapters for tests and examples
    │       └── examples/    # Example workflow definitions
    └── typeorm/             # @saltool/typeorm: entities and repositories
```

## Roadmap

- [x] **Phase 1: core engine.** Actions, claims, returns and detours, take over,
      comments, optimistic concurrency, definition validation.
- [x] **0.1.0: deadlines and persistence.** SLA with pause, corrections by the
      requester, cancellation, compiled ESM packages, TypeORM adapter.
- [x] Publish `@saltool/core` and `@saltool/typeorm` to npm.
- [x] **0.1.1: security fixes.** Runtime input validation, SQLite operations one
      at a time, TypeORM 0.3.31 or newer, three more validation rules.
- [ ] Test the SQL Server adapter against a real server.
- [ ] Business-hours calendars for SLAs.
- [ ] HTTP API.
- [ ] Web interface and a visual workflow editor.
- [ ] Routing conditions, SLAs, dynamic forms and integrations.

## Contributing

Contributions are welcome. Please read the [contributing guide](CONTRIBUTING.md)
and the [code of conduct](CODE_OF_CONDUCT.md) before opening an issue or a pull
request. To report a vulnerability, see the [security policy](SECURITY.md).

## License

Saltool is released under the [MIT License](LICENSE).

---

<p align="center">
  <img src="docs/assets/saltool-icon-round.png" alt="Saltool mascot" width="140">
</p>

<p align="center">
  <strong>Saltool</strong><br>
  <em>Every request on track. Every decision on record.</em>
</p>
