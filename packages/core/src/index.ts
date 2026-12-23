// Public API of @saltool/core.
// Everything that users of the engine can import is exported from here.

// Domain
export * from './domain/workflow';
export * from './domain/instance';
export * from './domain/history';
export * from './domain/comment';
export * from './domain/errors';
export * from './domain/validate-workflow';
export { slaStatus } from './domain/sla';
export type { SlaStatus } from './domain/sla';

// Engine
export * from './engine/workflow-engine';

// Ports: what the engine needs from the outside world
export * from './ports/clock';
export * from './ports/id-generator';
export * from './ports/membership-provider';
export * from './ports/workflow-repository';
export * from './ports/instance-repository';

// In-memory implementations, for tests and examples
export * from './in-memory/fixed-clock';
export * from './in-memory/sequential-id-generator';
export * from './in-memory/in-memory-membership-provider';
export * from './in-memory/in-memory-workflow-repository';
export * from './in-memory/in-memory-instance-repository';

// Example process
export * from './examples/purchase-request';
