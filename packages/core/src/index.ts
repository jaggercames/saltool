// Public API of @saltool/core.

// Domain
export * from './domain/workflow.js';
export * from './domain/instance.js';
export * from './domain/history.js';
export * from './domain/comment.js';
export * from './domain/errors.js';
export * from './domain/validate-workflow.js';
export { checkData, checkId, checkVersion } from './domain/check-input.js';
export { slaStatus } from './domain/sla.js';
export type { SlaStatus } from './domain/sla.js';

// Engine
export * from './engine/workflow-engine.js';

// Ports
export * from './ports/clock.js';
export * from './ports/id-generator.js';
export * from './ports/membership-provider.js';
export * from './ports/workflow-repository.js';
export * from './ports/instance-repository.js';

// In-memory adapters, for tests and examples
export * from './in-memory/fixed-clock.js';
export * from './in-memory/sequential-id-generator.js';
export * from './in-memory/in-memory-membership-provider.js';
export * from './in-memory/in-memory-workflow-repository.js';
export * from './in-memory/in-memory-instance-repository.js';

// Example process
export * from './examples/purchase-request.js';
