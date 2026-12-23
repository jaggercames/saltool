import type { WorkflowDefinition } from '../domain/workflow.js';
import type { WorkflowRepository } from '../ports/workflow-repository.js';

/** Workflow definitions kept in a list. For tests and examples. */
export class InMemoryWorkflowRepository implements WorkflowRepository {
  private definitions: readonly WorkflowDefinition[];

  constructor(definitions: readonly WorkflowDefinition[]) {
    this.definitions = definitions;
  }

  async getLatest(workflowId: string): Promise<WorkflowDefinition | null> {
    let latest: WorkflowDefinition | null = null;
    for (const definition of this.definitions) {
      if (definition.id !== workflowId) continue;
      if (latest === null || definition.version > latest.version) {
        latest = definition;
      }
    }
    return latest;
  }

  async get(workflowId: string, version: number): Promise<WorkflowDefinition | null> {
    const found = this.definitions.find((d) => d.id === workflowId && d.version === version);
    return found ?? null;
  }

  /** Adds a definition, e.g. a new version of an existing workflow. */
  publish(definition: WorkflowDefinition): void {
    this.definitions = [...this.definitions, definition];
  }
}
