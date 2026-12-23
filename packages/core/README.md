# @saltool/core

The workflow engine of [Saltool](../../README.md): it moves requests through
multi-step approval processes and keeps a complete audit trail of every decision.

- No database, no HTTP layer, no UI, and no runtime dependencies.
- Persistence, users and time come in through small interfaces (ports).
- Optimistic concurrency and atomic changes built in.

> **Status:** pre-release, not yet published to npm.

See the [main README](../../README.md) for the quick start, concepts, the full
list of actions and errors, and how to plug in your own infrastructure.

## Scripts

```bash
pnpm test         # run the tests once
pnpm test:watch   # rerun the tests on every change
pnpm typecheck    # strict TypeScript check
```

## License

[MIT](../../LICENSE)
