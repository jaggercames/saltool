import {
  type Comment,
  type HistoryEntry,
  type InstanceChange,
  type InstanceRepository,
  type ProcessInstance,
  InstanceNotFoundError,
  VersionConflictError,
} from '@saltool/core';
import { type DataSource, type EntityManager, IsNull, LessThan } from 'typeorm';
import { type CommentRow, ENTITY, type HistoryRow } from './entities.js';

/** Stores instances, their history and their comments with TypeORM. */
export class TypeOrmInstanceRepository implements InstanceRepository {
  private readonly dataSource: DataSource;

  constructor(dataSource: DataSource) {
    this.dataSource = dataSource;
  }

  async get(id: string): Promise<ProcessInstance | null> {
    const row = await this.dataSource.getRepository<ProcessInstance>(ENTITY.instance).findOneBy({ id });
    return row === null ? null : toInstance(row);
  }

  async getHistory(instanceId: string): Promise<readonly HistoryEntry[]> {
    const rows = await this.dataSource
      .getRepository<HistoryRow>(ENTITY.history)
      .find({ where: { instanceId }, order: { seq: 'ASC' } });
    return rows.map(toEntry);
  }

  async getComments(instanceId: string): Promise<readonly Comment[]> {
    const rows = await this.dataSource
      .getRepository<CommentRow>(ENTITY.comment)
      .find({ where: { instanceId }, order: { seq: 'ASC' } });
    return rows.map(toComment);
  }

  async create(instance: ProcessInstance, entry: HistoryEntry): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.insert(ENTITY.instance, { ...instance });
      await manager.insert(ENTITY.history, { ...entry });
    });
  }

  /**
   * Saves state, history entry and comment in one transaction.
   *
   * The version check lives in the UPDATE itself (WHERE id AND instanceVersion):
   * reading first and comparing afterwards would let two transactions read the same
   * version and both write. Here the database decides, row by row.
   */
  async commit(change: InstanceChange): Promise<void> {
    const { instance, expectedInstanceVersion } = change;
    await this.dataSource.transaction(async (manager) => {
      const { id, ...fields } = instance;
      const result = await manager.update(
        ENTITY.instance,
        { id, instanceVersion: expectedInstanceVersion },
        fields,
      );
      if (result.affected !== 1) {
        // Nothing was written. Read only now, to explain why.
        throw await whyNotUpdated(manager, id, expectedInstanceVersion);
      }
      await manager.insert(ENTITY.history, { ...change.entry });
      if (change.comment !== null) {
        await manager.insert(ENTITY.comment, { ...change.comment });
      }
    });
  }

  async addNote(comment: Comment): Promise<void> {
    await this.dataSource.getRepository(ENTITY.comment).insert({ ...comment });
  }

  async findOverdue(now: Date): Promise<readonly ProcessInstance[]> {
    const rows = await this.dataSource.getRepository<ProcessInstance>(ENTITY.instance).find({
      where: { status: 'in_progress', holdReason: IsNull(), slaDueAt: LessThan(now) },
      order: { slaDueAt: 'ASC' },
    });
    return rows.map(toInstance);
  }
}

async function whyNotUpdated(
  manager: EntityManager,
  id: string,
  expectedVersion: number,
): Promise<Error> {
  const stored = await manager.getRepository<ProcessInstance>(ENTITY.instance).findOneBy({ id });
  if (stored === null) {
    return new InstanceNotFoundError(id);
  }
  return new VersionConflictError(id, expectedVersion, stored.instanceVersion);
}

// Explicit mappings: the domain objects get exactly their own fields, in a fixed
// shape, whatever the driver returns (`seq` stays in the database).

function toInstance(row: ProcessInstance): ProcessInstance {
  return {
    id: row.id,
    workflowId: row.workflowId,
    workflowVersion: row.workflowVersion,
    requesterId: row.requesterId,
    currentStepId: row.currentStepId,
    status: row.status,
    assigneeId: row.assigneeId ?? null,
    data: row.data,
    instanceVersion: row.instanceVersion,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    closedAt: row.closedAt ?? null,
    comeBackToStepId: row.comeBackToStepId ?? null,
    slaDueAt: row.slaDueAt ?? null,
    holdReason: row.holdReason ?? null,
    heldSince: row.heldSince ?? null,
  };
}

function toEntry(row: HistoryRow): HistoryEntry {
  return {
    id: row.id,
    instanceId: row.instanceId,
    action: row.action,
    fromStepId: row.fromStepId ?? null,
    toStepId: row.toStepId,
    userId: row.userId,
    metadata: row.metadata,
    occurredAt: row.occurredAt,
  };
}

function toComment(row: CommentRow): Comment {
  return {
    id: row.id,
    instanceId: row.instanceId,
    stepId: row.stepId,
    userId: row.userId,
    text: row.text,
    source: row.source,
    historyEntryId: row.historyEntryId ?? null,
    createdAt: row.createdAt,
  };
}
