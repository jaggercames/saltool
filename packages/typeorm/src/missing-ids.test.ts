import 'reflect-metadata';
import {
  type HistoryEntry,
  type ProcessInstance,
  type WorkflowDefinition,
  FixedClock,
  InMemoryMembershipProvider,
  InvalidInputError,
  SequentialIdGenerator,
  WorkflowEngine,
} from '@saltool/core';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ENTITY, saltoolEntities } from './entities.js';
import { TypeOrmInstanceRepository } from './typeorm-instance-repository.js';
import { TypeOrmWorkflowRepository } from './typeorm-workflow-repository.js';

// Vulnerable on purpose: with 'ignore', TypeORM drops a where property that is
// undefined or null, like 0.3.x does by default. `{ id: undefined }` finds every row.

// Bad values forced through the types, as a JSON body could send them.
type Loose = any;

const missingIds: unknown[] = [undefined, null, '', 42];

const at = (time: string) => new Date(`2026-01-10T${time}Z`);

const purchase: WorkflowDefinition = {
  id: 'purchase',
  version: 1,
  name: 'Purchase',
  initialStepId: 'review',
  steps: [
    { id: 'review', name: 'Review', type: 'task', allowedGroupIds: ['managers'] },
    { id: 'done', name: 'Done', type: 'end', allowedGroupIds: [] },
  ],
  transitions: [{ from: 'review', to: 'done', action: 'approve' }],
};

describe('repositories on a DataSource that drops filters with missing values', () => {
  let dataSource: DataSource;
  let instances: TypeOrmInstanceRepository;
  let workflows: TypeOrmWorkflowRepository;
  let engine: WorkflowEngine;
  let requests: ProcessInstance[];

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: saltoolEntities('better-sqlite3'),
      synchronize: true,
      invalidWhereValuesBehavior: { null: 'ignore', undefined: 'ignore' },
    });
    await dataSource.initialize();
  });

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    await dataSource.synchronize(true); // every test starts empty
    instances = new TypeOrmInstanceRepository(dataSource);
    workflows = new TypeOrmWorkflowRepository(dataSource);
    engine = new WorkflowEngine({
      workflows,
      instances,
      membership: new InMemoryMembershipProvider(new Map([['ana', ['managers']]])),
      clock: new FixedClock(at('09:00:00.000')),
      ids: new SequentialIdGenerator(),
    });
    await workflows.publish(purchase);
    // A dropped filter would return both.
    requests = [
      await engine.start({ workflowId: 'purchase', userId: 'maria', data: { item: 'Notebook' } }),
      await engine.start({ workflowId: 'purchase', userId: 'joao', data: { item: 'Desk' } }),
    ];
    await engine.addComment(requests[0]!.id, { userId: 'maria', text: 'Private note' });
  });

  it('really drops the filter: a raw query with id undefined finds every request', async () => {
    // Proves the setup is vulnerable.
    const rows = await dataSource.getRepository(ENTITY.instance).find({ where: { id: undefined } });
    expect(rows).toHaveLength(2);
  });

  it.each(missingIds)('get(%j) is refused instead of returning a request', async (id) => {
    await expect(instances.get(id as Loose)).rejects.toThrow(InvalidInputError);
  });

  it.each(missingIds)('getHistory(%j) does not leak the history of every request', async (id) => {
    await expect(instances.getHistory(id as Loose)).rejects.toThrow(InvalidInputError);
  });

  it.each(missingIds)('getComments(%j) does not leak the comments of every request', async (id) => {
    await expect(instances.getComments(id as Loose)).rejects.toThrow(InvalidInputError);
  });

  it('commit refuses an instance without id, and changes no request', async () => {
    const before = await Promise.all(requests.map((request) => instances.get(request.id)));
    const entry: HistoryEntry = {
      id: 'h-x',
      instanceId: 'x',
      action: 'claim',
      fromStepId: 'review',
      toStepId: 'review',
      userId: 'ana',
      metadata: {},
      occurredAt: at('09:10:00.000'),
    };

    const change = {
      instance: { ...requests[0]!, id: undefined as Loose, assigneeId: 'ana', instanceVersion: 2 },
      expectedInstanceVersion: 1,
      entry,
      comment: null,
    };

    await expect(instances.commit(change)).rejects.toThrow(InvalidInputError);
    await expect(
      instances.commit({ ...change, instance: { ...change.instance, id: requests[0]!.id }, expectedInstanceVersion: undefined as Loose }),
    ).rejects.toThrow(InvalidInputError);
    expect(await Promise.all(requests.map((request) => instances.get(request.id)))).toEqual(before);
  });

  it.each(missingIds)('getLatest(%j) is refused instead of returning any workflow', async (id) => {
    await expect(workflows.getLatest(id as Loose)).rejects.toThrow(InvalidInputError);
  });

  it.each([
    [undefined, 1],
    [null, 1],
    ['purchase', undefined],
    ['purchase', null],
    ['purchase', Number.NaN],
    ['purchase', 0],
  ])('get(%j, %j) is refused', async (id, version) => {
    await expect(workflows.get(id as Loose, version as Loose)).rejects.toThrow(InvalidInputError);
  });

  it('an engine on this DataSource refuses claim(undefined) and nobody gets a request', async () => {
    await expect(engine.claim(undefined as Loose, { userId: 'ana' })).rejects.toThrow(InvalidInputError);
    await expect(engine.getHistory(null as Loose)).rejects.toThrow(InvalidInputError);
    await expect(
      engine.start({ workflowId: undefined as Loose, userId: 'maria', data: {} }),
    ).rejects.toThrow(InvalidInputError);

    for (const request of requests) {
      expect((await instances.get(request.id))?.assigneeId).toBeNull();
    }
  });
});
