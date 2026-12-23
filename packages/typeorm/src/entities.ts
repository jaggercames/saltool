import type { Comment, HistoryEntry, ProcessInstance, WorkflowDefinition } from '@saltool/core';
import { type ColumnType, EntitySchema, type EntitySchemaColumnOptions } from 'typeorm';

/** The databases this package supports. SQL Server is experimental. */
export type SaltoolDatabase = 'postgres' | 'mssql' | 'better-sqlite3';

/** Entity names, used by the repositories to reach the tables. */
export const ENTITY = {
  instance: 'SaltoolInstance',
  history: 'SaltoolHistoryEntry',
  comment: 'SaltoolComment',
  workflow: 'SaltoolWorkflow',
} as const;

/** A history entry as stored: `seq` keeps the insertion order. Never returned. */
export interface HistoryRow extends HistoryEntry {
  readonly seq?: number;
}

/** A comment as stored: `seq` keeps the insertion order. Never returned. */
export interface CommentRow extends Comment {
  readonly seq?: number;
}

/** A published workflow version. The definition is stored as JSON and never updated. */
export interface WorkflowRow {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly definition: WorkflowDefinition;
}

/**
 * The TypeORM entities of Saltool for one database. Add them to your DataSource:
 *
 *   new DataSource({ type: 'postgres', url, entities: [...saltoolEntities('postgres')] })
 */
export function saltoolEntities(database: SaltoolDatabase): EntitySchema[] {
  const id: EntitySchemaColumnOptions = { type: 'varchar', length: 255 };
  const optionalId: EntitySchemaColumnOptions = { ...id, nullable: true };
  const shortText: EntitySchemaColumnOptions = { type: 'varchar', length: 32 };
  const date: EntitySchemaColumnOptions = { type: dateType(database) };
  const optionalDate: EntitySchemaColumnOptions = { ...date, nullable: true };
  const json: EntitySchemaColumnOptions = { type: 'simple-json' };
  const seq: EntitySchemaColumnOptions = { type: 'int', primary: true, generated: 'increment' };

  const instance = new EntitySchema<ProcessInstance>({
    name: ENTITY.instance,
    tableName: 'saltool_instance',
    columns: {
      id: { ...id, primary: true },
      workflowId: id,
      workflowVersion: { type: 'int' },
      requesterId: id,
      currentStepId: id,
      status: shortText,
      assigneeId: optionalId,
      data: json,
      instanceVersion: { type: 'int' },
      createdAt: date,
      updatedAt: date,
      closedAt: optionalDate,
      comeBackToStepId: optionalId,
      slaDueAt: optionalDate,
      holdReason: { ...shortText, nullable: true },
      heldSince: optionalDate,
    },
    indices: [
      // findOverdue: open instances ordered by deadline.
      { name: 'IDX_saltool_instance_status_sla', columns: ['status', 'slaDueAt'] },
      // "My requests": what a user holds.
      { name: 'IDX_saltool_instance_assignee', columns: ['assigneeId'] },
    ],
  });

  const history = new EntitySchema<HistoryRow>({
    name: ENTITY.history,
    tableName: 'saltool_history',
    columns: {
      seq,
      id: { ...id, unique: true },
      instanceId: id,
      action: shortText,
      fromStepId: optionalId,
      toStepId: id,
      userId: id,
      metadata: json,
      occurredAt: date,
    },
    indices: [{ name: 'IDX_saltool_history_instance', columns: ['instanceId'] }],
  });

  const comment = new EntitySchema<CommentRow>({
    name: ENTITY.comment,
    tableName: 'saltool_comment',
    columns: {
      seq,
      id: { ...id, unique: true },
      instanceId: id,
      stepId: id,
      userId: id,
      text: longText(database),
      source: shortText,
      historyEntryId: optionalId,
      createdAt: date,
    },
    indices: [{ name: 'IDX_saltool_comment_instance', columns: ['instanceId'] }],
  });

  const workflow = new EntitySchema<WorkflowRow>({
    name: ENTITY.workflow,
    tableName: 'saltool_workflow',
    columns: {
      id: { ...id, primary: true },
      version: { type: 'int', primary: true },
      name: id,
      definition: json,
    },
  });

  return [instance, history, comment, workflow];
}

/** A date with its time zone, so the stored instant never shifts. */
function dateType(database: SaltoolDatabase): ColumnType {
  if (database === 'postgres') {
    return 'timestamptz';
  }
  if (database === 'mssql') {
    return 'datetimeoffset';
  }
  return 'datetime'; // SQLite: TypeORM stores it as UTC text
}

/** Comment text of any length. */
function longText(database: SaltoolDatabase): EntitySchemaColumnOptions {
  return database === 'mssql' ? { type: 'nvarchar', length: 'MAX' } : { type: 'text' };
}
