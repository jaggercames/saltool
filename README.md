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

Saltool is an open-source **BPMS** (Business Process Management System). This
repository starts with its heart: **`@saltool/core`**, a workflow engine that moves
requests through multi-step approval processes, such as purchase requests, vacation
requests or document reviews, and keeps a complete audit trail of every decision.

The core has **no database, no HTTP layer and no UI**. It talks to the outside world
only through small interfaces (ports), so you can plug it into any stack: an Express
API with PostgreSQL, a serverless function, a CLI, or a test suite.

## Table of contents

- [Features](#features)
- [Project status](#project-status)
- [Getting started](#getting-started)
- [Quick start](#quick-start)
- [Core concepts](#core-concepts)
- [Actions](#actions)
- [Validating a workflow](#validating-a-workflow)
- [Plugging in your infrastructure](#plugging-in-your-infrastructure)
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
- **Admin take over.** Unblock requests held by someone who left the team.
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

Saltool is in **active early development** (pre-1.0). The core engine is feature
complete for its first phase and covered by an extensive test suite, but the public
API may still change and the package is **not yet published to npm**. See the
[roadmap](#roadmap) and the [changelog](CHANGELOG.md).

## Getting started

**Requirements:** Node.js 22.12 or newer, and [pnpm](https://pnpm.io) (the exact
version is pinned in `package.json` and can be activated with Corepack).

```bash
git clone https://github.com/jaggercames/saltool.git
cd saltool
corepack enable
pnpm install

pnpm test        # run the whole test suite
pnpm typecheck   # strict TypeScript check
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
  in_progress --> in_progress: claim / release / forward / return / resubmit / take over
  in_progress --> approved: approve on the last step
  in_progress --> rejected: reject
  approved --> [*]
  rejected --> [*]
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
| `takeOver(id, input)` | A member of the admin group | Hands a request to another member of the step's groups, or back to the queue. Comment required. |
| `addComment(id, input)` | Anyone involved | Adds a free note. Does not change the instance or its history. |
| `getHistory(id)` | — | Lists the history entries, oldest first. |
| `getComments(id)` | — | Lists action comments and notes, in the order they were written. |

> The engine answers "may this user do this action on this step?" using groups from
> your `MembershipProvider`. Authentication and broader authorization stay in your
> application.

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
| `InstanceRepository` | Stores instances, history and comments. | `InMemoryInstanceRepository` |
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

To give someone the right to take over requests, pass `adminGroupId` to the engine.
Without it, nobody may take over.

## Errors

Every error thrown on purpose extends `SaltoolError`, and exposes the data that
explains it (for example, `VersionConflictError` has `expectedVersion` and
`actualVersion`).

| Error | Thrown when |
| --- | --- |
| `WorkflowNotFoundError` | The workflow (or the requested version) does not exist. |
| `InstanceNotFoundError` | The instance does not exist. |
| `InstanceClosedError` | An action targets an approved or rejected instance. |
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
    └── core/                # @saltool/core
        └── src/
            ├── domain/      # Types, errors and workflow validation
            ├── engine/      # WorkflowEngine and its tests
            ├── ports/       # Interfaces the engine depends on
            ├── in-memory/   # Reference adapters for tests and examples
            └── examples/    # Example workflow definitions
```

## Roadmap

- [x] **Phase 1: core engine.** Actions, claims, returns and detours, take over,
      comments, optimistic concurrency, definition validation.
- [ ] Publish `@saltool/core` to npm with compiled output and type declarations.
- [ ] Persistence adapters (for example, PostgreSQL).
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
