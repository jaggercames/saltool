import {
  type WorkflowDefinition,
  type WorkflowRepository,
  checkId,
  checkVersion,
  validateWorkflow,
} from '@saltool/core';
import type { DataSource } from 'typeorm';
import { ENTITY, type WorkflowRow } from './entities.js';
import { InvalidWorkflowError } from './errors.js';
import { oneAtATime } from './one-at-a-time.js';

/** Stores published workflow definitions. A published version never changes. */
export class TypeOrmWorkflowRepository implements WorkflowRepository {
  private readonly dataSource: DataSource;

  constructor(dataSource: DataSource) {
    this.dataSource = dataSource;
  }

  // Ids and versions are checked before any query.

  async getLatest(workflowId: string): Promise<WorkflowDefinition | null> {
    checkId('workflowId', workflowId);
    return oneAtATime(this.dataSource, async () => {
      const row = await this.rows().findOne({ where: { id: workflowId }, order: { version: 'DESC' } });
      return row === null ? null : row.definition;
    });
  }

  async get(workflowId: string, version: number): Promise<WorkflowDefinition | null> {
    checkId('workflowId', workflowId);
    checkVersion(version);
    return oneAtATime(this.dataSource, async () => {
      const row = await this.rows().findOneBy({ id: workflowId, version });
      return row === null ? null : row.definition;
    });
  }

  /** Validates, then inserts a new version. Throws InvalidWorkflowError; an existing version fails. */
  async publish(definition: WorkflowDefinition): Promise<void> {
    const problems = validateWorkflow(definition);
    if (problems.length > 0) {
      throw new InvalidWorkflowError(definition.id, definition.version, problems);
    }
    await oneAtATime(this.dataSource, () =>
      this.rows().insert({
        id: definition.id,
        version: definition.version,
        name: definition.name,
        definition: { ...definition },
      }),
    );
  }

  private rows() {
    return this.dataSource.getRepository<WorkflowRow>(ENTITY.workflow);
  }
}
