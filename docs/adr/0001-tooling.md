# ADR 0001: Tooling for the monorepo

- Status: accepted
- Date: 2026-12-22

## Context

Saltool starts with a single package, `@saltool/core`, but will grow into several
packages (API, UI, adapters). The core must stay free of I/O and frameworks.

## Decision

- **pnpm workspaces** for the monorepo. Packages live in `packages/*`.
- **TypeScript in `strict` mode**, plus `noUncheckedIndexedAccess`
  (reading `array[i]` or `record[key]` returns `T | undefined`).
- **Vitest** for tests. Test files sit next to the code: `foo.ts` + `foo.test.ts`.
- **`moduleResolution: "Bundler"`** and `noEmit`. Imports need no `.js` extension.
  There is no build step yet; we only typecheck and test.
- **No `@types/node` in `packages/core`** (`"types": []`). Importing `node:fs`,
  `node:http` and similar fails the typecheck, which enforces "no I/O in the core".

## Consequences

- Before publishing to npm we will need a build step (for example `tsup`) that
  emits JavaScript and `.d.ts` files. That will be a new ADR.
- If the core ever needs a Node-only API, it must come in through a port instead.

## Addendum (stage 8): repository and release tooling

- **Node.js 22.12 or newer**: Vitest 5 requires it, so `engines` says `>=22.12`
  (it said `>=20` before, which did not actually work). `.nvmrc` pins 22.
- **GitHub Actions CI** runs `pnpm typecheck` and `pnpm test` on Node 22 and 24
  for every push to `main` and every pull request.
- **MIT License**: permissive and the most common choice for libraries, so the
  engine can be used in any project, open-source or commercial.
- `.editorconfig` and `.gitattributes` keep files UTF-8 with LF line endings on
  every operating system.
