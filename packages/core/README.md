# @saltool/core

The workflow engine of [Saltool](../../README.md): it moves requests through
multi-step approval processes, tracks their deadlines, and keeps a complete audit
trail of every decision.

- No database, no HTTP layer, no UI, and no runtime dependencies.
- Persistence, users and time come in through small interfaces (ports).
- Optimistic concurrency and atomic changes built in.
- Deadlines per step (wall-clock minutes), with pause and resume.

> **Status:** 0.1.0, pre-release. ESM only; CommonJS projects can `require()` it on
> Node.js 22.12+.

```bash
npm install @saltool/core
```

For a database adapter, see [`@saltool/typeorm`](../typeorm). See the
[main README](../../README.md) for the quick start, concepts, the full list of
actions and errors, and how to plug in your own infrastructure.

## Scripts

```bash
pnpm build        # compile to dist/
pnpm test         # run the tests once
pnpm test:watch   # rerun the tests on every change
pnpm typecheck    # strict TypeScript check
```

## License

[MIT](LICENSE)
