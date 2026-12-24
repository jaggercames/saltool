# ADR 0009: Validating a workflow definition

- Status: accepted
- Date: 2026-12-23

## Context

A broken definition (a typo in a step id, a task with nowhere to go) only shows up
when a request gets stuck on it. It should be caught before publishing.

## Decision

- `validateWorkflow(definition)` is a pure function that returns **every** problem
  found, not only the first one. An empty list means the definition is valid.
- Each problem is `{ code, stepId, message }`. `code` is for programs (an editor can
  highlight `stepId` and translate the message); `message` is English, for people.
- Rules:
  1. `missing_initial_step`: the initial step exists.
  2. `unknown_transition_step`: both ends of every transition are existing steps.
  3. `end_step_has_transitions`: nothing leaves an end step.
  4. `task_step_without_approve`: every task step has an approve transition.
  5. `unreachable_step`: every step can be reached from the initial step
     (skipped when the initial step does not exist, to avoid noise).
  6. `cannot_reach_end`: every task step can reach an end step. Not in the
     original spec; added to catch loops with no way out (A -> B -> A).
  7. `initial_step_is_end`: the initial step is not an end step. Not in the
     original spec; found while testing: a definition whose only step is an end
     step passed rules 1 to 6, yet `start` created a request that was in progress
     forever (nobody may claim it, no transition leaves it).
- Rules 5 and 6 share one breadth-first search (`explore`). Rule 5 walks the
  transitions forward from the initial step; rule 6 walks them backward from the
  end steps. A `discovered` set guarantees each step is explored once, which is
  what makes loops and merges safe.

## Consequences

- The engine does not call `validateWorkflow` by itself: the host application
  decides when to validate (for example, before `publish`).
- Duplicate step ids are not checked yet.

## Addendum (0.1.0): three more rules

  8. `duplicate_step_id`: step ids are unique. Each repeated id is reported once.
  9. `ambiguous_approve`: a step has at most one `approve` transition, so
     approving always leads to exactly one place. A fork or a loop with a way
     out is still accepted by rules 5 and 6, but its extra approve transition is
     now reported here.
  10. `invalid_sla`: `slaMinutes`, when present, is a whole number greater than
      zero.

## Addendum (0.1.1): definitions that passed but could not work

A pentest found definitions that passed every rule. Three new codes, and a wider
`invalid_sla`:

  11. `task_step_without_groups`: a task step has at least one allowed group.
      With none, nobody could ever claim it.
  12. `invalid_step_type`: a step type is `task` or `end`. `"End"` was neither,
      so no rule looked at it.
  13. `invalid_version`: the version is a whole number greater than zero, the same
      rule as `checkVersion` (ADR 0014). `NaN` would never match a lookup. The
      problem concerns the whole definition, so its `stepId` is `''`: making the
      field `string | null` would break code written for 0.1.0.
  10. `invalid_sla` (extended): at most 100 years (52,560,000 minutes). A whole
      number such as `1e15` passed, yet its deadline is an invalid `Date`.
