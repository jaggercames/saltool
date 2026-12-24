import type { DataSource } from 'typeorm';

// A better-sqlite3 DataSource has one connection, so simultaneous transactions
// collide. There, operations run one at a time. The queue is per DataSource because
// all repositories on it share the connection.

/** The last operation queued on each DataSource. */
const queues = new WeakMap<DataSource, Promise<void>>();

function sharesOneConnection(dataSource: DataSource): boolean {
  const type = dataSource.options.type;
  return type === 'better-sqlite3';
}

/** Runs after the previous operation on SQLite; at once on pooled databases. */
export function oneAtATime<T>(dataSource: DataSource, operation: () => Promise<T>): Promise<T> {
  if (!sharesOneConnection(dataSource)) {
    return operation();
  }
  const previous = queues.get(dataSource) ?? Promise.resolve();
  const result = previous.then(operation);
  // Wait for success or failure: a failure must not block the queue.
  queues.set(
    dataSource,
    result.then(
      () => undefined,
      () => undefined,
    ),
  );
  return result;
}
