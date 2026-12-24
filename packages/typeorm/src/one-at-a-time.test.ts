import type { DataSource } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { oneAtATime } from './one-at-a-time.js';

// Only `options.type` is read.
function fakeDataSource(type: string): DataSource {
  return { options: { type } } as unknown as DataSource;
}

/** Logs its start and end, and takes a few milliseconds. */
function step(log: string[], name: string, fails = false) {
  return async () => {
    log.push(`${name} start`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    log.push(`${name} end`);
    if (fails) {
      throw new Error(`${name} failed`);
    }
    return name;
  };
}

describe('oneAtATime', () => {
  it('on SQLite, runs operations one after the other, in the order they arrived', async () => {
    const dataSource = fakeDataSource('better-sqlite3');
    const log: string[] = [];

    const results = await Promise.all([
      oneAtATime(dataSource, step(log, 'a')),
      oneAtATime(dataSource, step(log, 'b')),
      oneAtATime(dataSource, step(log, 'c')),
    ]);

    expect(results).toEqual(['a', 'b', 'c']);
    expect(log).toEqual(['a start', 'a end', 'b start', 'b end', 'c start', 'c end']);
  });

  it('a failed operation rejects for its caller and does not block the next ones', async () => {
    const dataSource = fakeDataSource('better-sqlite3');
    const log: string[] = [];

    const failing = oneAtATime(dataSource, step(log, 'a', true));
    const next = oneAtATime(dataSource, step(log, 'b'));

    await expect(failing).rejects.toThrow('a failed');
    await expect(next).resolves.toBe('b');
  });

  it('two DataSources have two queues', async () => {
    const log: string[] = [];

    await Promise.all([
      oneAtATime(fakeDataSource('better-sqlite3'), step(log, 'a')),
      oneAtATime(fakeDataSource('better-sqlite3'), step(log, 'b')),
    ]);

    expect(log.slice(0, 2)).toEqual(['a start', 'b start']);
  });

  it.each(['postgres', 'mssql'])('on %s, runs operations at once: the pool handles them', async (type) => {
    const dataSource = fakeDataSource(type);
    const log: string[] = [];

    await Promise.all([oneAtATime(dataSource, step(log, 'a')), oneAtATime(dataSource, step(log, 'b'))]);

    expect(log.slice(0, 2)).toEqual(['a start', 'b start']);
  });
});
