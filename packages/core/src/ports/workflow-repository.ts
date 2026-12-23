import type { WorkflowDefinition } from '../domain/workflow.js';

/** Reads workflow definitions. Returns null when nothing matches. */
export interface WorkflowRepository {
  getLatest(workflowId: string): Promise<WorkflowDefinition | null>;
  get(workflowId: string, version: number): Promise<WorkflowDefinition | null>;
}
