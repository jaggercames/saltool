# ADR 0012: Cancelling a request

- Status: accepted
- Date: 2026-12-23

## Context

A requester may no longer need what they asked for, and duplicates happen.
`reject` is a reviewer's decision about the request's merit, so it should not be
used for withdrawals.

## Decision

- New final status `'cancelled'`, reached through
  `cancel(id, { userId, comment })`.
- Allowed to the **requester** and to members of the **admin group**; nobody else,
  not even the assignee (`ForbiddenActionError`). Comment required.
- It works while the request is on hold or on a detour, and clears the assignee,
  the detour, the deadline and the hold.
- A cancelled request accepts no further actions (`InstanceClosedError`); notes
  are still allowed, as on any closed request.

## Consequences

- Reports can tell "rejected by a reviewer" from "withdrawn by the requester".
