# ADR 0006: How engine actions work

- Status: accepted
- Date: 2026-12-22

## Context

`start`, `claim` and `approve` are the first actions of `WorkflowEngine`. Later
actions (reject, forward, release, return) follow the same shape.

## Decision

- Every action follows the same script: **read → check → build the new state →
  commit**, and returns the updated instance.
- Checks run in the order of ADR 0004. They live in small shared helpers
  (`loadOpen`, `checkGroup`, `checkAssignee`) so every action checks the same way.
- The engine always loads the workflow **version the instance started with**,
  never the latest one. Only `start` uses the latest version.
- **`instanceVersion + 1` lives in one function, `nextVersion`**, used by every
  action that changes an instance.
- Claiming an instance you already hold throws `AlreadyClaimedError`, like for
  anyone else: no extra history entry, and every action keeps producing exactly one.
- A comment is trimmed; a blank comment counts as no comment.
- `approve` clears the assignee: the next step's groups must claim it again.
  Reaching an `end` step sets status `approved` and `closedAt`.
- A definition that points to a missing step throws `StepNotFoundError`.
  `validateWorkflow` (stage 7) should prevent such definitions from being used.

## Addendum: reject (stage 4)

- `reject` requires a comment; a blank one counts as missing (`CommentRequiredError`).
- It closes the instance on the step where it is: status `rejected`, `closedAt` set,
  and **assignee `null`**, like any closed instance. Who rejected is in the history.
- **Permissions are checked before the comment**: a user who may not act learns
  only that, and gets no hint about what the request was missing.
- Every action ends in one private `commitAction`, which is the only place that
  passes `expectedInstanceVersion` to the repository (as `nextVersion` is the only
  place that adds 1).
- Public inputs defend themselves at runtime: TypeScript types vanish in
  JavaScript, so `isBlank` treats `undefined` as blank. A JSON body without
  `comment` gets `CommentRequiredError`, not a `TypeError`. The type still says
  `comment: string`, so TypeScript callers are warned while writing the code.

## Addendum: forward and release (stage 5)

- `forward` keeps the step and only changes the assignee. The target must be a
  member of a group of the current step, otherwise the request would sit with
  someone who can never act on it. Forwarding to oneself is refused too.
  Both cases throw `InvalidForwardTargetError` with a `reason`
  (`'not_in_step_groups'` or `'self'`). The comment is optional.
- `release` puts the request back in the queue (assignee `null`) on the same step.
  **Its comment is required**: the next person to claim it should know why it
  came back.
- Order of checks: first the actor (exists → open → group → assignee), then what
  the request carries (forward target, required comment).
- History metadata: `forward` stores `previousAssigneeId` and `newAssigneeId`;
  `release` stores `previousAssigneeId`.
