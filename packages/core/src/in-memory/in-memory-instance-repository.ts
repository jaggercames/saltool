import type { Comment } from '../domain/comment.js';
import { InstanceNotFoundError, VersionConflictError } from '../domain/errors.js';
import type { HistoryEntry } from '../domain/history.js';
import type { ProcessInstance } from '../domain/instance.js';
import type { InstanceChange, InstanceRepository } from '../ports/instance-repository.js';

/** Instances, history and comments kept in Maps. For tests and examples. */
export class InMemoryInstanceRepository implements InstanceRepository {
  private readonly instances = new Map<string, ProcessInstance>();
  private readonly history = new Map<string, readonly HistoryEntry[]>();
  private readonly comments = new Map<string, readonly Comment[]>();

  async get(id: string): Promise<ProcessInstance | null> {
    const found = this.instances.get(id);
    return found === undefined ? null : { ...found };
  }

  async getHistory(instanceId: string): Promise<readonly HistoryEntry[]> {
    return [...(this.history.get(instanceId) ?? [])];
  }

  async getComments(instanceId: string): Promise<readonly Comment[]> {
    return [...(this.comments.get(instanceId) ?? [])];
  }

  async create(instance: ProcessInstance, entry: HistoryEntry): Promise<void> {
    this.instances.set(instance.id, { ...instance });
    this.history.set(instance.id, [{ ...entry }]);
    this.comments.set(instance.id, []);
  }

  async commit(change: InstanceChange): Promise<void> {
    const { instance, expectedInstanceVersion, entry, comment } = change;

    const stored = this.instances.get(instance.id);
    if (stored === undefined) {
      throw new InstanceNotFoundError(instance.id);
    }
    if (stored.instanceVersion !== expectedInstanceVersion) {
      throw new VersionConflictError(instance.id, expectedInstanceVersion, stored.instanceVersion);
    }

    // Every check passed. There is no `await` from the check above to the last
    // write below, and JavaScript runs one thing at a time, so no other commit
    // can slip in between: the three writes happen together, as one.
    this.instances.set(instance.id, { ...instance });
    this.history.set(instance.id, [...(this.history.get(instance.id) ?? []), { ...entry }]);
    if (comment !== null) {
      this.comments.set(instance.id, [...(this.comments.get(instance.id) ?? []), { ...comment }]);
    }
  }

  async addNote(comment: Comment): Promise<void> {
    const existing = this.comments.get(comment.instanceId) ?? [];
    this.comments.set(comment.instanceId, [...existing, { ...comment }]);
  }

  async findOverdue(now: Date): Promise<readonly ProcessInstance[]> {
    const overdue: ProcessInstance[] = [];
    for (const instance of this.instances.values()) {
      const late = instance.slaDueAt !== null && instance.slaDueAt < now;
      if (instance.status === 'in_progress' && instance.holdReason === null && late) {
        overdue.push({ ...instance });
      }
    }
    // Every listed instance has a deadline; `?? 0` only satisfies the type checker.
    return overdue.sort((a, b) => (a.slaDueAt?.getTime() ?? 0) - (b.slaDueAt?.getTime() ?? 0));
  }
}
