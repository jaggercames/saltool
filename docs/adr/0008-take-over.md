# ADR 0008: Admins take over stuck requests

- Status: accepted
- Date: 2026-12-23

## Context

Only the assignee may act on a claimed request (ADR 0004). If the assignee leaves
the step groups or the company, nobody can act on, release or claim the request:
it is stuck.

## Options considered

Who is an admin:
1. **One admin group given to the engine (`adminGroupId`).** Chosen: simple, and it
   reuses the `MembershipProvider` that already answers group questions.
2. Admin groups per workflow definition. More flexible, one more field to validate.
3. An `isAdmin(userId)` method on `MembershipProvider`. One more method for every
   implementation.

What the admin does:
1. **Hands the request to another member of the step groups, or to the group
   queue.** Chosen.
2. Takes it for themselves. Rejected: an admin outside the step groups could not
   approve or reject without an exception to the group rule.
3. Only sends it to the queue. Rejected: the admin could not hand it over directly.

## Decision

- `engine.takeOver(instanceId, { userId, toUserId, comment })`, where `toUserId` is
  a member of the current step groups or `null` for the group queue.
- `adminGroupId` is optional in the engine dependencies; without it nobody may take
  over. The admin does not need to belong to the step groups.
- Order of checks: instance exists → is open → user is an admin
  (`ForbiddenActionError`, action `'take_over'`) → comment not blank
  (`CommentRequiredError`) → target (`InvalidForwardTargetError`: `'self'` when the
  target already holds the request, `'not_in_step_groups'` otherwise).
- It creates a `take_over` history entry with `previousAssigneeId` and
  `newAssigneeId` in the metadata, and the comment is saved with it.
- It is allowed during a detour and keeps it pending: the new assignee may resubmit.
- It also works on an unclaimed request (an admin may assign it directly).
  Sending an unclaimed request to the queue is allowed and simply recorded.

## Consequences

- Closes the known gap of ADR 0004.
- `InvalidForwardTargetError` is shared by `forward` and `takeOver`; its message
  says "forward", which is close enough for now.
