import type { WorkflowDefinition } from '../domain/workflow.js';

/** Example process used in tests and in the README. */
export const purchaseRequestV1: WorkflowDefinition = {
  id: 'purchase_request',
  version: 1,
  name: 'Purchase request',
  initialStepId: 'manager_review',
  steps: [
    { id: 'manager_review', name: 'Manager review', type: 'task', allowedGroupIds: ['managers'] },
    { id: 'finance_review', name: 'Finance review', type: 'task', allowedGroupIds: ['finance'] },
    { id: 'done', name: 'Done', type: 'end', allowedGroupIds: [] },
  ],
  transitions: [
    { from: 'manager_review', to: 'finance_review', action: 'approve' },
    { from: 'finance_review', to: 'done', action: 'approve' },
  ],
};
