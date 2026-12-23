import type { Comment } from '../domain/comment.js';
import type { HistoryEntry } from '../domain/history.js';
import type { ProcessInstance } from '../domain/instance.js';

/** Everything one action changes, saved together or not at all. */
export interface InstanceChange {
  /** The instance as it must be after the action, with instanceVersion already +1. */
  readonly instance: ProcessInstance;
  /** The instanceVersion the engine read before deciding. */
  readonly expectedInstanceVersion: number;
  readonly entry: HistoryEntry;
  /** The comment written with the action, or null. */
  readonly comment: Comment | null;
}

/** Stores instances together with their history and comments. */
export interface InstanceRepository {
  /** Returns null when the instance does not exist. */
  get(id: string): Promise<ProcessInstance | null>;
  /** Entries in the order they happened. Empty for an unknown instance. */
  getHistory(instanceId: string): Promise<readonly HistoryEntry[]>;
  /** Comments in the order they were written. Empty for an unknown instance. */
  getComments(instanceId: string): Promise<readonly Comment[]>;
  /** Saves a brand-new instance and its first history entry. */
  create(instance: ProcessInstance, entry: HistoryEntry): Promise<void>;
  /**
   * Saves state, history entry and comment atomically.
   * Throws InstanceNotFoundError if the instance does not exist, and
   * VersionConflictError if the stored instanceVersion is not the expected one.
   */
  commit(change: InstanceChange): Promise<void>;
  /** Saves a free note. It does not touch the instance, so no version check. */
  addNote(comment: Comment): Promise<void>;
  /**
   * In-progress instances whose clock runs (not on hold) and whose slaDueAt is
   * strictly before `now`, the oldest deadline first.
   */
  findOverdue(now: Date): Promise<readonly ProcessInstance[]>;
}
