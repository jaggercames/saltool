# ADR 0014: Runtime input validation

- Status: accepted
- Date: 2026-12-23
- Version: 0.1.1

## Context

A pentest of 0.1.0 found that TypeScript types are not a defence. They vanish at
runtime, and a plain JavaScript caller or a JSON body can send anything:

- **Missing ids leak data (high).** TypeORM 0.3.x, and TypeORM 1.x with
  `invalidWhereValuesBehavior: 'ignore'`, drop a where property whose value is
  `undefined` or `null`. `getHistory(undefined)` returned the history of every
  request, `claim(undefined, ...)` claimed the first request in the table and
  `start({ workflowId: undefined })` opened a request on any workflow. The same
  applies to the `UPDATE` in `commit`.
- **Malformed input (low).** A missing `userId` was accepted by `start` and
  `cancel`; `comment: null` or an object crashed `isBlank` with a `TypeError`; an
  unknown `returnTo` mode acted as `follow_flow` (the known gap of ADR 0007);
  `updateData` turned a string into fields `0`, `1`, ..., accepted an own
  `__proto__` key, read inherited properties (`constructor`) as old values, and
  lost `{ field: undefined }` when the history became JSON.

## Decision

- One new error, **`InvalidInputError(field, reason)`**, extending `SaltoolError`.
  One class for every malformed input keeps the mapping simple (an API answers
  400) while `field` says what was wrong. A separate `InvalidIdError` was
  considered and rejected: versions are not ids, and the low-severity findings
  would have needed more classes.
- Three exported functions in `domain/check-input.ts`, taking `unknown`:
  - `checkId(field, value)`: a string that is not empty or only spaces;
  - `checkVersion(value, field = 'version')`: a whole number greater than zero;
  - `checkData(field, value)`: a plain object (prototype `Object.prototype` or
    `null`; not a string, array, Date or class instance) without an own
    `__proto__` key.
- **Two layers.** The engine checks in the core, which protects every adapter:
  `instanceId` and `userId` in `load` (the first step of every action and of
  `addComment`), `instanceId` in `getHistory` and `getComments`, `workflowId`,
  `userId` and `data` in `start`. The TypeORM repositories check again before each
  query, which protects code that calls them directly: `get`, `getHistory`,
  `getComments`, `commit` (`instance.id` and `expectedInstanceVersion`, both in its
  where clause), `getLatest` and `get` (with `version`).
- **Order.** Ids and `userId` come before anything is read. The other checks keep
  the order of ADRs 0004 and 0006: permissions first, then content. `toUserId`
  (`forward`, `takeOver`; `null` still means the queue), `toStepId` and `mode`
  (`returnTo`), comments and `changes` are checked after the permission checks.
- **Choices on details:**
  - `null` comments count as absent, like `undefined`; any other non-string
    throws (`field: 'comment'`, or `'text'` in `addComment`).
  - An own `__proto__` key is **refused**, not renamed or stored with
    `Object.defineProperty`: nothing legitimate needs that name, and storing it
    would leave the trap for whatever code copies the data later.
  - `{ field: undefined }` in `updateData` is **refused**, with a message saying
    that `null` clears a field. Recording `null` silently would turn "no value
    sent" into "value cleared".
  - `updateData` reads old values with `Object.hasOwn`: an inherited property
    counts as a new field (`from: null`).
  - `start` applies the same plain-object rule to `data`, so `undefined` is
    refused too: the type already required it.

## Consequences

- Inputs that used to work by accident now throw `InvalidInputError`. Every input
  that matches the TypeScript types behaves as before; no existing test changed.
- The checks run before the repository, so the engine is safe on any adapter,
  including ones written by others.
- This is input validation, not authorization: `getHistory`, `getComments` and
  `findOverdue` still return data without checking who asks (see the README).
