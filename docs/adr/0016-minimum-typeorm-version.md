# ADR 0016: Minimum TypeORM version and testing two majors

- Status: accepted
- Date: 2026-12-23
- Version: 0.1.1

## Context

The peer range of `@saltool/typeorm` 0.1.0 was `^0.3.20 || ^1.0.0`. It accepted
versions with known advisories:

- [GHSA-q2pj-6v73-8rgj](https://github.com/advisories/GHSA-q2pj-6v73-8rgj): SQL
  injection in `save`/`update`, fixed in 0.3.26;
- [GHSA-2rp8-mm9q-fp49](https://github.com/advisories/GHSA-2rp8-mm9q-fp49): code
  injection in `migration:generate`, fixed in 0.3.31. The package README
  recommends that command.

The lockfile installs TypeORM 1.x, so 0.3.x was never tested, although it is the
version where missing ids drop filters by default (ADR 0014).

## Decision

- The peer range becomes **`^0.3.31 || ^1.0.0`**, in `package.json`, the package
  README and ADR 0013.
- CI gets a second job that installs TypeORM **0.3.31** over the lockfile in its
  throwaway checkout and runs the adapter tests on SQLite and PostgreSQL 16. The
  main job keeps testing 1.x on Node 22 and 24.

## Consequences

- Applications on TypeORM 0.3.20 to 0.3.30 get a peer warning and should upgrade.
- The lockfile did not change: pnpm does not record the peer range of a workspace
  package. `pnpm install --frozen-lockfile` still passes.
- Before this change, the adapter tests were run locally on 0.3.31: all passed,
  including the check that the vulnerable default really drops filters.
