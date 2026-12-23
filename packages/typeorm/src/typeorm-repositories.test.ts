import 'reflect-metadata';
import {
  type Comment,
  type HistoryEntry,
  type InstanceChange,
  type InstanceRepository,
  type ProcessInstance,
  type WorkflowDefinition,
  FixedClock,
  InMemoryMembershipProvider,
  InstanceNotFoundError,
  SequentialIdGenerator,
  VersionConflictError,
  WorkflowEngine,
} from '@saltool/core';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type SaltoolDatabase, saltoolEntities } from './entities.js';
import { InvalidWorkflowError } from './errors.js';
import { TypeOrmInstanceRepository } from './typeorm-instance-repository.js';
import { TypeOrmWorkflowRepository } from './typeorm-workflow-repository.js';

interface Target {
  readonly name: string;
  readonly database: SaltoolDatabase;
  readonly options: DataSourceOptions;
  /** Whether the database runs transactions in parallel (SQLite in memory does not). */
  readonly concurrent: boolean;
}

const postgresUrl = process.env['SALTOOL_TEST_POSTGRES_URL'];
const mssqlUrl = process.env['SALTOOL_TEST_MSSQL_URL'];

// SQLite always runs. PostgreSQL and SQL Server run when their URL is set.
// WARNING: the suite drops and recreates the saltool_* tables of those databases.
const targets: Target[] = [
  {
    name: 'SQLite',
    database: 'better-sqlite3',
    options: { type: 'better-sqlite3', database: ':memory:' },
    concurrent: false,
  },
];
if (postgresUrl !== undefined) {
  targets.push({
    name: 'PostgreSQL',
    database: 'postgres',
    options: { type: 'postgres', url: postgresUrl, extra: { max: 20 } },
    concurrent: true,
  });
}
if (mssqlUrl !== undefined) {
  targets.push({
    name: 'SQL Server',
    database: 'mssql',
    options: { type: 'mssql', url: mssqlUrl, options: { trustServerCertificate: true } },
    concurrent: true,
  });
}

const TABLES = ['saltool_comment', 'saltool_history', 'saltool_instance', 'saltool_workflow'];

const at = (time: string) => new Date(`2026-01-10T${time}Z`);

/** The purchase request with deadlines. */
const timedPurchase: WorkflowDefinition = {
  id: 'timed_purchase',
  version: 1,
  name: 'Timed purchase request',
  initialStepId: 'manager_review',
  steps: [
    { id: 'manager_review', name: 'Manager review', type: 'task', allowedGroupIds: ['managers'], slaMinutes: 60 },
    { id: 'finance_review', name: 'Finance review', type: 'task', allowedGroupIds: ['finance'], slaMinutes: 120 },
    { id: 'done', name: 'Done', type: 'end', allowedGroupIds: [] },
  ],
  transitions: [
    { from: 'manager_review', to: 'finance_review', action: 'approve' },
    { from: 'finance_review', to: 'done', action: 'approve' },
  ],
};

function anInstance(fields: Partial<ProcessInstance> = {}): ProcessInstance {
  return {
    id: 'req-1',
    workflowId: 'timed_purchase',
    workflowVersion: 1,
    requesterId: 'maria',
    currentStepId: 'manager_review',
    status: 'in_progress',
    assigneeId: null,
    data: { item: 'Notebook', quantity: 3 },
    instanceVersion: 1,
    createdAt: at('09:00:00.000'),
    updatedAt: at('09:00:00.000'),
    closedAt: null,
    comeBackToStepId: null,
    slaDueAt: null,
    holdReason: null,
    heldSince: null,
    ...fields,
  };
}

function aStartEntry(instanceId: string, entryId: string): HistoryEntry {
  return {
    id: entryId,
    instanceId,
    action: 'start',
    fromStepId: null,
    toStepId: 'manager_review',
    userId: 'maria',
    metadata: {},
    occurredAt: at('09:00:00.000'),
  };
}

/**
 * Holds every get() until `parties` calls have read: all claims then hold the same
 * instanceVersion before any of them writes. Without it the claims could run one
 * after the other, and the test would pass even with the version check removed.
 */
class ReadBarrier implements InstanceRepository {
  private readonly inner: InstanceRepository;
  private readonly parties: number;
  private readCount = 0;
  private releaseAll: () => void = () => {};
  private readonly allRead = new Promise<void>((resolve) => {
    this.releaseAll = resolve;
  });

  constructor(inner: InstanceRepository, parties: number) {
    this.inner = inner;
    this.parties = parties;
  }

  async get(id: string) {
    const instance = await this.inner.get(id);
    this.readCount += 1;
    if (this.readCount === this.parties) {
      this.releaseAll();
    }
    await this.allRead;
    return instance;
  }
  getHistory(instanceId: string) {
    return this.inner.getHistory(instanceId);
  }
  getComments(instanceId: string) {
    return this.inner.getComments(instanceId);
  }
  create(instance: ProcessInstance, entry: HistoryEntry) {
    return this.inner.create(instance, entry);
  }
  commit(change: InstanceChange) {
    return this.inner.commit(change);
  }
  addNote(comment: Comment) {
    return this.inner.addNote(comment);
  }
  findOverdue(now: Date) {
    return this.inner.findOverdue(now);
  }
}

describe.each(targets)('TypeORM repositories on $name', (target) => {
  let dataSource: DataSource;
  let instances: TypeOrmInstanceRepository;
  let workflows: TypeOrmWorkflowRepository;

  beforeAll(async () => {
    dataSource = new DataSource({ ...target.options, entities: saltoolEntities(target.database) });
    await dataSource.initialize();
    // Drop only Saltool's own tables, never anything else in the database.
    const runner = dataSource.createQueryRunner();
    for (const table of TABLES) {
      await runner.dropTable(table, true);
    }
    await runner.release();
    await dataSource.synchronize();
  });

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    for (const table of TABLES) {
      await dataSource.createQueryBuilder().delete().from(table).execute();
    }
    instances = new TypeOrmInstanceRepository(dataSource);
    workflows = new TypeOrmWorkflowRepository(dataSource);
  });

  function engineWith(repository: InstanceRepository, groups: [string, string[]][]) {
    return new WorkflowEngine({
      workflows,
      instances: repository,
      membership: new InMemoryMembershipProvider(new Map(groups)),
      clock: new FixedClock(at('09:00:00.000')),
      ids: new SequentialIdGenerator(),
    });
  }

  it('reads back exactly what was saved', async () => {
    const instance = anInstance({
      assigneeId: 'ana',
      data: { item: 'Notebook', quantity: 3, delivery: { city: 'Recife', floors: [1, 2] }, urgent: false },
      slaDueAt: at('10:00:00.123'),
      holdReason: 'paused',
      heldSince: at('09:30:45.678'),
      comeBackToStepId: 'finance_review',
    });
    const entry: HistoryEntry = {
      ...aStartEntry(instance.id, 'h-1'),
      metadata: { changes: { supplier: { from: null, to: 'ACME' } } },
    };
    const note: Comment = {
      id: 'c-1',
      instanceId: instance.id,
      stepId: 'manager_review',
      userId: 'maria',
      text: 'Ação urgente: "aprovem" até sexta 🚀',
      source: 'note',
      historyEntryId: null,
      createdAt: at('09:05:00.001'),
    };

    await instances.create(instance, entry);
    await instances.addNote(note);

    expect(await instances.get(instance.id)).toEqual(instance);
    expect(await instances.getHistory(instance.id)).toEqual([entry]);
    expect(await instances.getComments(instance.id)).toEqual([note]);
    expect(await instances.get('missing')).toBeNull();
  });

  it('runs a request through the whole flow, keeping history and comments in order', async () => {
    await workflows.publish(timedPurchase);
    const engine = engineWith(instances, [
      ['maria', []],
      ['ana', ['managers']],
      ['carlos', ['finance']],
    ]);

    const request = await engine.start({ workflowId: 'timed_purchase', userId: 'maria', data: { item: 'Notebook' } });
    await engine.addComment(request.id, { userId: 'maria', text: 'It is urgent.' });
    await engine.claim(request.id, { userId: 'ana' });
    await engine.approve(request.id, { userId: 'ana', comment: 'Within budget.' });
    await engine.claim(request.id, { userId: 'carlos' });
    const finished = await engine.approve(request.id, { userId: 'carlos', comment: 'Paid.' });

    expect(finished.status).toBe('approved');
    expect(await instances.get(request.id)).toEqual(finished);
    const history = await engine.getHistory(request.id);
    expect(history.map((entry) => entry.action)).toEqual(['start', 'claim', 'approve', 'claim', 'approve']);
    const comments = await engine.getComments(request.id);
    expect(comments.map((comment) => comment.text)).toEqual(['It is urgent.', 'Within budget.', 'Paid.']);
  });

  it('refuses a stale commit with VersionConflictError, and an unknown instance with InstanceNotFoundError', async () => {
    const instance = anInstance();
    await instances.create(instance, aStartEntry(instance.id, 'h-1'));
    const claimed = { ...instance, assigneeId: 'ana', instanceVersion: 2 };
    const claim = (entryId: string): HistoryEntry => ({
      ...aStartEntry(instance.id, entryId),
      action: 'claim',
      fromStepId: 'manager_review',
      userId: 'ana',
    });
    await instances.commit({ instance: claimed, expectedInstanceVersion: 1, entry: claim('h-2'), comment: null });

    const stale = instances.commit({
      instance: { ...claimed, assigneeId: 'bruno' },
      expectedInstanceVersion: 1,
      entry: claim('h-3'),
      comment: null,
    });

    await expect(stale).rejects.toThrow(VersionConflictError);
    await expect(stale).rejects.toMatchObject({ expectedVersion: 1, actualVersion: 2 });
    await expect(
      instances.commit({
        instance: anInstance({ id: 'missing' }),
        expectedInstanceVersion: 1,
        entry: claim('h-4'),
        comment: null,
      }),
    ).rejects.toThrow(InstanceNotFoundError);
    expect(await instances.getHistory(instance.id)).toHaveLength(2);
  });

  it('rolls everything back when part of a commit fails', async () => {
    const instance = anInstance();
    await instances.create(instance, aStartEntry(instance.id, 'h-1'));
    const note: Comment = {
      id: 'c-1',
      instanceId: instance.id,
      stepId: 'manager_review',
      userId: 'maria',
      text: 'Any news?',
      source: 'note',
      historyEntryId: null,
      createdAt: at('09:01:00.000'),
    };
    await instances.addNote(note);

    // The comment reuses an existing id: its insert fails after the update and the entry.
    const failing = instances.commit({
      instance: { ...instance, assigneeId: 'ana', instanceVersion: 2 },
      expectedInstanceVersion: 1,
      entry: { ...aStartEntry(instance.id, 'h-2'), action: 'approve', userId: 'ana' },
      comment: { ...note, source: 'action', historyEntryId: 'h-2' },
    });

    await expect(failing).rejects.toThrow();
    expect(await instances.get(instance.id)).toEqual(instance);
    expect(await instances.getHistory(instance.id)).toHaveLength(1);
    expect(await instances.getComments(instance.id)).toEqual([note]);
  });

  it('finds the overdue requests, the oldest deadline first', async () => {
    const now = at('12:00:00.000');
    const save = (instance: ProcessInstance) =>
      instances.create(instance, aStartEntry(instance.id, `h-${instance.id}`));
    await save(anInstance({ id: 'late', slaDueAt: at('11:00:00.000') }));
    await save(anInstance({ id: 'later', slaDueAt: at('11:30:00.000') }));
    await save(anInstance({ id: 'latest', slaDueAt: at('10:00:00.000') }));
    await save(anInstance({ id: 'exactly-due', slaDueAt: now }));
    await save(anInstance({ id: 'not-due', slaDueAt: at('13:00:00.000') }));
    await save(anInstance({ id: 'no-sla', slaDueAt: null }));
    await save(anInstance({ id: 'on-hold', slaDueAt: at('10:00:00.000'), holdReason: 'paused', heldSince: at('09:30:00.000') }));
    await save(anInstance({ id: 'closed', slaDueAt: at('10:00:00.000'), status: 'cancelled' }));

    const overdue = await instances.findOverdue(now);

    expect(overdue.map((instance) => instance.id)).toEqual(['latest', 'late', 'later']);
  });

  it('publishes workflow versions and reads them back', async () => {
    const v2: WorkflowDefinition = { ...timedPurchase, version: 2, name: 'Timed purchase request v2' };

    await workflows.publish(timedPurchase);
    await workflows.publish(v2);

    expect(await workflows.getLatest('timed_purchase')).toEqual(v2);
    expect(await workflows.get('timed_purchase', 1)).toEqual(timedPurchase);
    expect(await workflows.get('timed_purchase', 3)).toBeNull();
    expect(await workflows.getLatest('missing')).toBeNull();
  });

  it('refuses an invalid definition and never changes a published version', async () => {
    const invalid: WorkflowDefinition = { ...timedPurchase, initialStepId: 'ghost' };

    await expect(workflows.publish(invalid)).rejects.toThrow(InvalidWorkflowError);
    await expect(workflows.publish(invalid)).rejects.toMatchObject({
      problems: [expect.objectContaining({ code: 'missing_initial_step' })],
    });

    await workflows.publish(timedPurchase);
    await expect(workflows.publish({ ...timedPurchase, name: 'Changed' })).rejects.toThrow();
    expect(await workflows.get('timed_purchase', 1)).toEqual(timedPurchase);
  });

  it.skipIf(!target.concurrent)('lets only one of ten simultaneous claims win', async () => {
    await workflows.publish(timedPurchase);
    const managers = Array.from({ length: 10 }, (_, index) => `manager-${index}`);
    const setup = engineWith(instances, [['maria', []]]);
    const request = await setup.start({ workflowId: 'timed_purchase', userId: 'maria', data: {} });
    const engine = engineWith(
      new ReadBarrier(instances, managers.length),
      managers.map((userId): [string, string[]] => [userId, ['managers']]),
    );

    const results = await Promise.allSettled(
      managers.map((userId) => engine.claim(request.id, { userId })),
    );

    const winners = results.filter((result) => result.status === 'fulfilled');
    const losers = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(9);
    for (const reason of losers) {
      expect(reason).toBeInstanceOf(VersionConflictError);
    }
    expect((await instances.get(request.id))?.instanceVersion).toBe(2);
    expect(await instances.getHistory(request.id)).toHaveLength(2);
  });
});
