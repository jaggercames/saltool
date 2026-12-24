# ADR 0013: Build output and packages

- Status: accepted
- Date: 2026-12-23

## Context

Until now the packages were only typechecked and tested from source. Publishing
to npm needs compiled JavaScript and type declarations, and the first persistence
adapter needs a package of its own.

## Decision

- **ESM only, compiled with plain `tsc`** (`tsconfig.build.json`: `rootDir: src`,
  `outDir: dist`, `declaration: true`, tests excluded). No bundler. CommonJS users
  are still served: Node.js 22.12+ can `require()` an ES module.
- Every relative import ends in `.js`, as Node's ESM loader requires.
- `package.json`: `main`, `types` and `exports` point to `dist`; only `dist` and
  `LICENSE` are published; `publishConfig.access: public`; `build` cleans `dist`
  and runs on `prepack`. Each package carries its own copy of `LICENSE`.
- At the root, `test` and `typecheck` build the core first, because other
  packages import its compiled output.
- **`@saltool/typeorm`** (0.1.0) is a separate package so the core stays free of
  any database library. `@saltool/core` and `typeorm` (`^0.3.31 || ^1.0.0`) are
  peer dependencies: the application chooses their versions.
- It uses `EntitySchema` (no decorators), with tables `saltool_instance`,
  `saltool_history`, `saltool_comment` and `saltool_workflow`. History and
  comments have an auto-increment `seq` key to keep their order; it is never
  returned. Dates use `timestamptz`, `datetimeoffset` or `datetime`.
- `commit` checks the version **inside the UPDATE** (`WHERE id AND
  instanceVersion`) within a transaction; it never reads first to compare later.
- Publishing a workflow validates it (`InvalidWorkflowError`) and only inserts:
  a published version never changes.
- The package ships no `MembershipProvider`: users and groups belong to the
  application.
- `better-sqlite3` ships prebuilt binaries, so pnpm is told not to run its build
  script (`ignoredBuiltDependencies`).
- SQL Server support is **experimental**: it is written but not yet tested
  against a real server.

## Consequences

- The adapter's test suite runs on SQLite always, and on PostgreSQL and SQL Server
  when `SALTOOL_TEST_POSTGRES_URL` / `SALTOOL_TEST_MSSQL_URL` are set. CI runs it
  on PostgreSQL 16.

## Addendum (0.1.1): peer range

The TypeORM peer range above now reads `^0.3.31 || ^1.0.0`; it was
`^0.3.20 || ^1.0.0` in 0.1.0. Versions before 0.3.31 have known security
advisories. See ADR 0016.
