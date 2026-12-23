import { type WorkflowDefinition, type WorkflowRepository, validateWorkflow } from '@saltool/core';
import type { DataSource } from 'typeorm';
import { ENTITY, type WorkflowRow } from './entities.js';
import { InvalidWorkflowError } from './errors.js';

/** Stores published workflow definitions with TypeORM. A published version never changes. */
export class TypeOrmWorkflowRepository implements WorkflowRepository {
  private readonly dataSource: DataSource;

  constructor(dataSource: DataSource) {
    this.dataSource = dataSource;
  }

  async getLatest(workflowId: string): Promise<WorkflowDefinition | null> {
    const row = await this.rows().findOne({ where: { id: workflowId }, order: { version: 'DESC' } });
    return row === null ? null : row.definition;
  }

  async get(workflowId: string, version: number): Promise<WorkflowDefinition | null> {
    const row = await this.rows().findOneBy({ id: workflowId, version });
    return row === null ? null : row.definition;
  }

  /**
   * Validates the definition and saves it as a new version. Throws
   * InvalidWorkflowError when validateWorkflow finds problems. Publishing a version
   * that already exists fails: it is an INSERT, never an update.
   */
  async publish(definition: WorkflowDefinition): Promise<void> {
    const problems = validateWorkflow(definition);
    if (problems.length > 0) {
      throw new InvalidWorkflowError(definition.id, definition.version, problems);
    }
    await this.rows().insert({
      id: definition.id,
      version: definition.version,
      name: definition.name,
      definition: { ...definition },
    });
  }

  private rows() {
    return this.dataSource.getRepository<WorkflowRow>(ENTITY.workflow);
  }
}
