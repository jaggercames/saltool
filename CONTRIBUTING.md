# Contributing to Saltool

Thank you for considering a contribution. This guide explains how to set up the
project and what a good contribution looks like.

## Ways to contribute

- **Report a bug** or **suggest a feature** by opening an issue with the matching
  template.
- **Improve the documentation**: typos, unclear explanations, missing examples.
- **Submit code**: please open an issue first for anything beyond a small fix, so
  the design can be discussed before you invest time in it.

## Development setup

Requirements: Node.js 22.12 or newer and pnpm (activate the pinned version with
`corepack enable`).

```bash
pnpm install
pnpm test        # all tests
pnpm typecheck   # strict TypeScript
```

Inside `packages/core`, `pnpm test:watch` reruns the tests on every change.

## Guidelines

### Architecture

- `packages/core` must not import any database, ORM, web framework or I/O
  library. External concerns enter through the interfaces in `src/ports`.
- Time and ids come from the injected `Clock` and `IdGenerator`, never from
  `new Date()` or random values inside the engine.
- A change of instance state and its history entry are saved together, in a
  single repository call.
- Failures are domain error classes extending `SaltoolError`, never a generic
  `Error`.

### Tests

- Write the test first, watch it fail, then make it pass.
- Name each test as a sentence that describes the behavior, for example
  `'approves and moves to the next step'`.
- Every behavior change comes with tests. Pull requests that lower coverage of the
  engine's rules will be asked for more tests.

### Code style

- TypeScript in `strict` mode. Prefer simple, explicit types over advanced type
  machinery.
- Code, comments, tests and documentation are written in English.
- Keep functions small and names descriptive.

### Design decisions

Significant decisions (a new rule, a new port, a change to the domain model) are
recorded as an Architecture Decision Record in [`docs/adr`](docs/adr/README.md).
Copy the structure of an existing record: context, options considered, decision,
consequences.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/) for messages,
  for example `feat(core): add takeOver action` or `fix(core): reject blank notes`.
- Keep each pull request focused on one change.
- Make sure `pnpm test` and `pnpm typecheck` pass locally; CI runs both.
- Fill in the pull request template, linking the related issue.

## License

By contributing, you agree that your contributions will be licensed under the
[MIT License](LICENSE).
