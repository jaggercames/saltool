# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
