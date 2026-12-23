import { describe, expect, it } from 'vitest';
import { purchaseRequestV1 } from '../examples/purchase-request.js';
import { InMemoryWorkflowRepository } from './in-memory-workflow-repository.js';

describe('InMemoryWorkflowRepository', () => {
  const purchaseRequestV2 = { ...purchaseRequestV1, version: 2, name: 'Purchase request (v2)' };
  // v2 is listed first on purpose: the list order must not matter.
  const workflows = new InMemoryWorkflowRepository([purchaseRequestV2, purchaseRequestV1]);

  it('returns the latest version of a workflow', async () => {
    const latest = await workflows.getLatest('purchase_request');

    expect(latest?.version).toBe(2);
  });

  it('returns a specific version of a workflow', async () => {
    const v1 = await workflows.get('purchase_request', 1);

    expect(v1).toEqual(purchaseRequestV1);
  });

  it('returns null for an unknown workflow', async () => {
    expect(await workflows.getLatest('vacation_request')).toBeNull();
    expect(await workflows.get('vacation_request', 1)).toBeNull();
  });

  it('returns null for an unknown version', async () => {
    expect(await workflows.get('purchase_request', 99)).toBeNull();
  });

  it('returns a version published after it was created', async () => {
    const repo = new InMemoryWorkflowRepository([purchaseRequestV1]);

    repo.publish(purchaseRequestV2);

    expect((await repo.getLatest('purchase_request'))?.version).toBe(2);
  });
});
