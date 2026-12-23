import {
  AlreadyClaimedError,
  CommentRequiredError,
  DetourPendingError,
  ForbiddenActionError,
  InstanceClosedError,
  InstanceNotFoundError,
  InstanceOnHoldError,
  InvalidForwardTargetError,
  InvalidReturnTargetError,
  InvalidTransitionError,
  NoDataChangesError,
  NoDetourPendingError,
  NotAssigneeError,
  NotInvolvedError,
  NotPausedError,
  StepNotFoundError,
  WorkflowNotFoundError,
} from '../domain/errors.js';
import type { Comment } from '../domain/comment.js';
import type { ActionType, HistoryEntry } from '../domain/history.js';
import type { HoldReason, ProcessInstance } from '../domain/instance.js';
import { extendDueAt, slaDueAt } from '../domain/sla.js';
import type { Step, WorkflowDefinition } from '../domain/workflow.js';
import type { Clock } from '../ports/clock.js';
import type { IdGenerator } from '../ports/id-generator.js';
import type { InstanceRepository } from '../ports/instance-repository.js';
import type { MembershipProvider } from '../ports/membership-provider.js';
import type { WorkflowRepository } from '../ports/workflow-repository.js';
import { routeTrail } from './route-trail.js';

/** Everything the engine needs from the outside world. */
export interface WorkflowEngineDeps {
  readonly workflows: WorkflowRepository;
  readonly instances: InstanceRepository;
  readonly membership: MembershipProvider;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  /** Members of this group may take over any request. Absent: nobody may. */
  readonly adminGroupId?: string;
}

export interface StartInput {
  readonly workflowId: string;
  readonly userId: string;
  readonly data: Record<string, unknown>;
}

export interface ClaimInput {
  readonly userId: string;
}

export interface ApproveInput {
  readonly userId: string;
  /** Optional. A blank comment counts as no comment. */
  readonly comment?: string;
}

export interface RejectInput {
  readonly userId: string;
  /** Required. A blank comment counts as missing. */
  readonly comment: string;
}

export interface ReleaseInput {
  readonly userId: string;
  /** Required: why the request goes back to the queue. A blank comment counts as missing. */
  readonly comment: string;
}

export interface ForwardInput {
  readonly userId: string;
  /** Must be another member of the current step groups. */
  readonly toUserId: string;
  /** Optional. A blank comment counts as no comment. */
  readonly comment?: string;
}

/**
 * How a request continues after being returned:
 * - 'follow_flow': it follows the normal transitions again;
 * - 'back_to_sender': a detour; on resubmit it goes straight back to the step that returned it.
 */
export type ReturnMode = 'follow_flow' | 'back_to_sender';

export interface ReturnInput {
  readonly userId: string;
  /** A step on the route taken so far, before the current one. */
  readonly toStepId: string;
  readonly mode: ReturnMode;
  /** Required. A blank comment counts as missing. */
  readonly comment: string;
}

export interface ResubmitInput {
  readonly userId: string;
  /** Required: what was done during the detour. A blank comment counts as missing. */
  readonly comment: string;
}

export interface TakeOverInput {
  /** Must belong to the admin group. Need not belong to the step groups. */
  readonly userId: string;
  /** Another member of the current step groups, or null for the group queue. */
  readonly toUserId: string | null;
  /** Required: why the request was taken. A blank comment counts as missing. */
  readonly comment: string;
}

export interface PauseInput {
  readonly userId: string;
  /** Required: what the request is waiting for. A blank comment counts as missing. */
  readonly comment: string;
}

export interface ResumeInput {
  readonly userId: string;
  /** Optional. A blank comment counts as no comment. */
  readonly comment?: string;
}

export interface ReturnToRequesterInput {
  readonly userId: string;
  /** Required: what the requester must correct. A blank comment counts as missing. */
  readonly comment: string;
}

export interface UpdateDataInput {
  readonly userId: string;
  /** Top-level fields to set. A nested object replaces the old one as a whole. */
  readonly changes: Record<string, unknown>;
  /** Optional. A blank comment counts as no comment. */
  readonly comment?: string;
}

export interface CancelInput {
  /** The requester or a member of the admin group. */
  readonly userId: string;
  /** Required. A blank comment counts as missing. */
  readonly comment: string;
}

export interface AddCommentInput {
  /** Must be involved: opened the request, or belongs to a group of any of its steps. */
  readonly userId: string;
  /** Required. A blank text counts as missing. */
  readonly text: string;
}

export class WorkflowEngine {
  private readonly deps: WorkflowEngineDeps;

  constructor(deps: WorkflowEngineDeps) {
    this.deps = deps;
  }

  /** Opens a request on the initial step of the latest workflow version. */
  async start(input: StartInput): Promise<ProcessInstance> {
    const workflow = await this.deps.workflows.getLatest(input.workflowId);
    if (workflow === null) {
      throw new WorkflowNotFoundError(input.workflowId);
    }
    const initialStep = findStep(workflow, workflow.initialStepId);
    const now = this.deps.clock.now();

    const instance: ProcessInstance = {
      id: this.deps.ids.next(),
      workflowId: workflow.id,
      workflowVersion: workflow.version,
      requesterId: input.userId,
      currentStepId: initialStep.id,
      status: 'in_progress',
      assigneeId: null,
      data: { ...input.data },
      instanceVersion: 1,
      createdAt: now,
      updatedAt: now,
      closedAt: null,
      comeBackToStepId: null,
      // The clock starts when the request enters a step.
      slaDueAt: slaDueAt(initialStep.slaMinutes, now),
      holdReason: null,
      heldSince: null,
    };
    const entry: HistoryEntry = {
      id: this.deps.ids.next(),
      instanceId: instance.id,
      action: 'start',
      fromStepId: null,
      toStepId: initialStep.id,
      userId: input.userId,
      metadata: {},
      occurredAt: now,
    };

    await this.deps.instances.create(instance, entry);
    return instance;
  }

  /** A member of the current step's groups takes the request. No comment. */
  async claim(instanceId: string, input: ClaimInput): Promise<ProcessInstance> {
    const { instance, step } = await this.loadOpen(instanceId);
    await this.checkGroup(input.userId, step, 'claim');
    if (instance.assigneeId !== null) {
      throw new AlreadyClaimedError(instance.id, instance.assigneeId);
    }

    const now = this.deps.clock.now();
    const updated = nextVersion({ ...instance, assigneeId: input.userId }, now);
    const entry = this.newEntry(updated, 'claim', step.id, input.userId, now);

    return this.commitAction({ previous: instance, updated, entry, comment: null });
  }

  /** The assignee approves: the request follows the step's 'approve' transition. */
  async approve(instanceId: string, input: ApproveInput): Promise<ProcessInstance> {
    const { instance, workflow, step } = await this.loadOpen(instanceId);
    await this.checkGroup(input.userId, step, 'approve');
    checkAssignee(instance, input.userId);
    checkNotOnHold(instance, 'approve');
    checkNoDetour(instance, 'approve');

    const transition = workflow.transitions.find(
      (t) => t.from === step.id && t.action === 'approve',
    );
    if (transition === undefined) {
      throw new InvalidTransitionError(step.id, 'approve');
    }
    const target = findStep(workflow, transition.to);

    const now = this.deps.clock.now();
    const finished = target.type === 'end';
    const updated = nextVersion(
      {
        ...instance,
        currentStepId: target.id,
        assigneeId: null, // the next step's group must claim it again
        status: finished ? 'approved' : 'in_progress',
        closedAt: finished ? now : null,
        slaDueAt: finished ? null : slaDueAt(target.slaMinutes, now),
      },
      now,
    );
    const entry = this.newEntry(updated, 'approve', step.id, input.userId, now);

    const comment = this.actionComment(entry, step.id, input.comment);
    return this.commitAction({ previous: instance, updated, entry, comment });
  }

  /** The assignee rejects: the request closes on the step where it is. */
  async reject(instanceId: string, input: RejectInput): Promise<ProcessInstance> {
    const { instance, step } = await this.loadOpen(instanceId);
    await this.checkGroup(input.userId, step, 'reject');
    checkAssignee(instance, input.userId);
    checkNotOnHold(instance, 'reject');
    // Permissions first, then the comment (ADR 0006).
    if (isBlank(input.comment)) {
      throw new CommentRequiredError('reject');
    }

    const now = this.deps.clock.now();
    const updated = nextVersion(
      {
        ...instance,
        status: 'rejected',
        assigneeId: null, // a closed request has no assignee
        closedAt: now,
        comeBackToStepId: null, // nor a pending detour
        slaDueAt: null, // nor a deadline
      },
      now,
    );
    const entry = this.newEntry(updated, 'reject', step.id, input.userId, now);

    const comment = this.actionComment(entry, step.id, input.comment);
    return this.commitAction({ previous: instance, updated, entry, comment });
  }

  /** The assignee gives the request back to the queue of the step groups. */
  async release(instanceId: string, input: ReleaseInput): Promise<ProcessInstance> {
    const { instance, step } = await this.loadOpen(instanceId);
    await this.checkGroup(input.userId, step, 'release');
    checkAssignee(instance, input.userId);
    checkNotOnHold(instance, 'release');
    checkNoDetour(instance, 'release');
    if (isBlank(input.comment)) {
      throw new CommentRequiredError('release');
    }

    const now = this.deps.clock.now();
    const updated = nextVersion({ ...instance, assigneeId: null }, now);
    const entry = this.newEntry(updated, 'release', step.id, input.userId, now, {
      previousAssigneeId: instance.assigneeId,
    });
    const comment = this.actionComment(entry, step.id, input.comment);
    return this.commitAction({ previous: instance, updated, entry, comment });
  }

  /** The assignee hands the request to another member of the step groups. */
  async forward(instanceId: string, input: ForwardInput): Promise<ProcessInstance> {
    const { instance, step } = await this.loadOpen(instanceId);
    await this.checkGroup(input.userId, step, 'forward');
    checkAssignee(instance, input.userId);
    checkNotOnHold(instance, 'forward');
    checkNoDetour(instance, 'forward');
    // The actor is allowed; now check the target.
    if (input.toUserId === input.userId) {
      throw new InvalidForwardTargetError(instance.id, input.toUserId, step.id, 'self');
    }
    if (!(await this.isInStepGroups(input.toUserId, step))) {
      throw new InvalidForwardTargetError(instance.id, input.toUserId, step.id, 'not_in_step_groups');
    }

    const now = this.deps.clock.now();
    const updated = nextVersion({ ...instance, assigneeId: input.toUserId }, now);
    const entry = this.newEntry(updated, 'forward', step.id, input.userId, now, {
      previousAssigneeId: instance.assigneeId,
      newAssigneeId: input.toUserId,
    });
    const comment = this.actionComment(entry, step.id, input.comment);
    return this.commitAction({ previous: instance, updated, entry, comment });
  }

  /** The assignee sends the request back to a step on the route it already took. */
  async returnTo(instanceId: string, input: ReturnInput): Promise<ProcessInstance> {
    const { instance, workflow, step } = await this.loadOpen(instanceId);
    await this.checkGroup(input.userId, step, 'return');
    checkAssignee(instance, input.userId);
    checkNotOnHold(instance, 'return');
    checkNoDetour(instance, 'return');
    if (isBlank(input.comment)) {
      throw new CommentRequiredError('return');
    }
    if (input.toStepId === step.id) {
      throw new InvalidReturnTargetError(instance.id, input.toStepId, 'current_step');
    }
    // Valid targets: the steps on the trail before the current one (the last).
    const trail = routeTrail(await this.deps.instances.getHistory(instance.id));
    if (!trail.slice(0, -1).includes(input.toStepId)) {
      throw new InvalidReturnTargetError(instance.id, input.toStepId, 'not_on_trail');
    }
    const target = findStep(workflow, input.toStepId);

    const now = this.deps.clock.now();
    const updated = nextVersion(
      {
        ...instance,
        currentStepId: target.id,
        assigneeId: null,
        comeBackToStepId: input.mode === 'back_to_sender' ? step.id : null,
        slaDueAt: slaDueAt(target.slaMinutes, now), // a new stay on the step, a new deadline
      },
      now,
    );
    const entry = this.newEntry(updated, 'return', step.id, input.userId, now, {
      mode: input.mode,
    });
    const comment = this.actionComment(entry, step.id, input.comment);
    return this.commitAction({ previous: instance, updated, entry, comment });
  }

  /**
   * Two cases:
   * - the requester sends back a request that awaited their correction: it returns
   *   to the queue of the same step, with the deadline pushed by the time waited;
   * - the assignee ends a back_to_sender detour: the request goes straight back to
   *   the step that returned it.
   */
  async resubmit(instanceId: string, input: ResubmitInput): Promise<ProcessInstance> {
    const { instance, workflow, step } = await this.loadOpen(instanceId);
    if (isWithRequester(instance, input.userId)) {
      return this.resubmitByRequester(instance, step, input);
    }
    await this.checkGroup(input.userId, step, 'resubmit');
    checkAssignee(instance, input.userId);
    checkNotOnHold(instance, 'resubmit');
    if (instance.comeBackToStepId === null) {
      throw new NoDetourPendingError(instance.id);
    }
    if (isBlank(input.comment)) {
      throw new CommentRequiredError('resubmit');
    }
    const target = findStep(workflow, instance.comeBackToStepId);

    const now = this.deps.clock.now();
    const updated = nextVersion(
      {
        ...instance,
        currentStepId: target.id,
        assigneeId: null, // waits in the queue of the step that returned it
        comeBackToStepId: null,
        slaDueAt: slaDueAt(target.slaMinutes, now),
      },
      now,
    );
    const entry = this.newEntry(updated, 'resubmit', step.id, input.userId, now);
    const comment = this.actionComment(entry, step.id, input.comment);
    return this.commitAction({ previous: instance, updated, entry, comment });
  }

  /** An admin takes a request from its assignee, e.g. when the assignee left. */
  async takeOver(instanceId: string, input: TakeOverInput): Promise<ProcessInstance> {
    const { instance, step } = await this.loadOpen(instanceId);
    if (!(await this.isAdmin(input.userId))) {
      throw new ForbiddenActionError(input.userId, step.id, 'take_over');
    }
    if (isBlank(input.comment)) {
      throw new CommentRequiredError('take_over');
    }
    if (input.toUserId !== null) {
      if (input.toUserId === instance.assigneeId) {
        throw new InvalidForwardTargetError(instance.id, input.toUserId, step.id, 'self');
      }
      if (!(await this.isInStepGroups(input.toUserId, step))) {
        throw new InvalidForwardTargetError(instance.id, input.toUserId, step.id, 'not_in_step_groups');
      }
    }

    const now = this.deps.clock.now();
    // Taking over ends any hold: the new assignee starts working, so the clock runs again.
    const updated = nextVersion(
      { ...instance, assigneeId: input.toUserId, ...endHold(instance, now) },
      now,
    );
    const entry = this.newEntry(updated, 'take_over', step.id, input.userId, now, {
      previousAssigneeId: instance.assigneeId,
      newAssigneeId: input.toUserId,
    });
    const comment = this.actionComment(entry, step.id, input.comment);
    return this.commitAction({ previous: instance, updated, entry, comment });
  }

  /** The assignee stops the SLA clock while the request waits on something outside it. */
  async pause(instanceId: string, input: PauseInput): Promise<ProcessInstance> {
    const { instance, step } = await this.loadOpen(instanceId);
    await this.checkGroup(input.userId, step, 'pause');
    checkAssignee(instance, input.userId);
    checkNotOnHold(instance, 'pause');
    if (isBlank(input.comment)) {
      throw new CommentRequiredError('pause');
    }

    const now = this.deps.clock.now();
    const updated = nextVersion({ ...instance, holdReason: 'paused', heldSince: now }, now);
    const entry = this.newEntry(updated, 'pause', step.id, input.userId, now);
    const comment = this.actionComment(entry, step.id, input.comment);
    return this.commitAction({ previous: instance, updated, entry, comment });
  }

  /** The assignee restarts the clock; the deadline moves by the time paused. */
  async resume(instanceId: string, input: ResumeInput): Promise<ProcessInstance> {
    const { instance, step } = await this.loadOpen(instanceId);
    await this.checkGroup(input.userId, step, 'resume');
    checkAssignee(instance, input.userId);
    if (instance.holdReason !== 'paused') {
      throw new NotPausedError(instance.id);
    }

    const now = this.deps.clock.now();
    const updated = nextVersion({ ...instance, ...endHold(instance, now) }, now);
    const entry = this.newEntry(updated, 'resume', step.id, input.userId, now);
    const comment = this.actionComment(entry, step.id, input.comment);
    return this.commitAction({ previous: instance, updated, entry, comment });
  }

  /** The assignee hands the request to its requester for a correction. Same step, clock stopped. */
  async returnToRequester(instanceId: string, input: ReturnToRequesterInput): Promise<ProcessInstance> {
    const { instance, step } = await this.loadOpen(instanceId);
    await this.checkGroup(input.userId, step, 'return_to_requester');
    checkAssignee(instance, input.userId);
    checkNotOnHold(instance, 'return_to_requester');
    checkNoDetour(instance, 'return_to_requester');
    if (isBlank(input.comment)) {
      throw new CommentRequiredError('return_to_requester');
    }

    const now = this.deps.clock.now();
    const updated = nextVersion(
      { ...instance, assigneeId: instance.requesterId, holdReason: 'awaiting_requester', heldSince: now },
      now,
    );
    const entry = this.newEntry(updated, 'return_to_requester', step.id, input.userId, now, {
      previousAssigneeId: instance.assigneeId,
    });
    const comment = this.actionComment(entry, step.id, input.comment);
    return this.commitAction({ previous: instance, updated, entry, comment });
  }

  /**
   * Changes top-level fields of the request data. Allowed to the assignee, or to the
   * requester while the request awaits their correction (no group check then).
   */
  async updateData(instanceId: string, input: UpdateDataInput): Promise<ProcessInstance> {
    const { instance, step } = await this.loadOpen(instanceId);
    if (!isWithRequester(instance, input.userId)) {
      await this.checkGroup(input.userId, step, 'update_data');
      checkAssignee(instance, input.userId);
      checkNotOnHold(instance, 'update_data');
    }
    const fields = Object.entries(input.changes ?? {});
    if (fields.length === 0) {
      throw new NoDataChangesError(instance.id);
    }
    // { field: { from, to } }. null, not undefined, for a new field: undefined vanishes in JSON.
    const changes = Object.fromEntries(
      fields.map(([field, to]) => [field, { from: instance.data[field] ?? null, to }]),
    );

    const now = this.deps.clock.now();
    const updated = nextVersion({ ...instance, data: { ...instance.data, ...input.changes } }, now);
    const entry = this.newEntry(updated, 'update_data', step.id, input.userId, now, { changes });
    const comment = this.actionComment(entry, step.id, input.comment);
    return this.commitAction({ previous: instance, updated, entry, comment });
  }

  /** The requester or an admin closes the request for good. Works on hold and during detours. */
  async cancel(instanceId: string, input: CancelInput): Promise<ProcessInstance> {
    const { instance, step } = await this.loadOpen(instanceId);
    if (input.userId !== instance.requesterId && !(await this.isAdmin(input.userId))) {
      throw new ForbiddenActionError(input.userId, step.id, 'cancel');
    }
    if (isBlank(input.comment)) {
      throw new CommentRequiredError('cancel');
    }

    const now = this.deps.clock.now();
    const updated = nextVersion(
      {
        ...instance,
        status: 'cancelled',
        closedAt: now,
        assigneeId: null,
        comeBackToStepId: null,
        slaDueAt: null,
        holdReason: null,
        heldSince: null,
      },
      now,
    );
    const entry = this.newEntry(updated, 'cancel', step.id, input.userId, now);
    const comment = this.actionComment(entry, step.id, input.comment);
    return this.commitAction({ previous: instance, updated, entry, comment });
  }

  /** Open requests past their deadline (clock running), the oldest deadline first. */
  async findOverdue(): Promise<readonly ProcessInstance[]> {
    return this.deps.instances.findOverdue(this.deps.clock.now());
  }

  async getHistory(instanceId: string): Promise<readonly HistoryEntry[]> {
    const instance = await this.deps.instances.get(instanceId);
    if (instance === null) {
      throw new InstanceNotFoundError(instanceId);
    }
    return this.deps.instances.getHistory(instanceId);
  }

  /**
   * Adds a free note. Not an action: no claim needed, works on closed requests,
   * and changes neither the instance (nor its version) nor the history.
   */
  async addComment(instanceId: string, input: AddCommentInput): Promise<Comment> {
    const { instance, workflow, step } = await this.load(instanceId);
    if (!(await this.isInvolved(input.userId, instance, workflow))) {
      throw new NotInvolvedError(instance.id, input.userId);
    }
    if (isBlank(input.text)) {
      throw new CommentRequiredError('note');
    }
    const note: Comment = {
      id: this.deps.ids.next(),
      instanceId: instance.id,
      stepId: step.id,
      userId: input.userId,
      text: input.text.trim(),
      source: 'note',
      historyEntryId: null,
      createdAt: this.deps.clock.now(),
    };
    await this.deps.instances.addNote(note);
    return note;
  }

  /** Action comments and notes together, in the order they were written. */
  async getComments(instanceId: string): Promise<readonly Comment[]> {
    const instance = await this.deps.instances.get(instanceId);
    if (instance === null) {
      throw new InstanceNotFoundError(instanceId);
    }
    return this.deps.instances.getComments(instanceId);
  }

  /** Opened the request, or belongs to a group of any step of its workflow version. */
  private async isInvolved(
    userId: string,
    instance: ProcessInstance,
    workflow: WorkflowDefinition,
  ): Promise<boolean> {
    if (userId === instance.requesterId) {
      return true;
    }
    const groupIds = await this.deps.membership.getGroupIds(userId);
    return workflow.steps.some((step) =>
      step.allowedGroupIds.some((groupId) => groupIds.includes(groupId)),
    );
  }

  /** The requester sends a corrected request back to the queue of the same step. */
  private async resubmitByRequester(
    instance: ProcessInstance,
    step: Step,
    input: ResubmitInput,
  ): Promise<ProcessInstance> {
    if (isBlank(input.comment)) {
      throw new CommentRequiredError('resubmit');
    }
    const now = this.deps.clock.now();
    const updated = nextVersion({ ...instance, assigneeId: null, ...endHold(instance, now) }, now);
    const entry = this.newEntry(updated, 'resubmit', step.id, input.userId, now);
    const comment = this.actionComment(entry, step.id, input.comment);
    return this.commitAction({ previous: instance, updated, entry, comment });
  }

  /** Belongs to the admin group. Nobody does when the engine has no admin group. */
  private async isAdmin(userId: string): Promise<boolean> {
    const adminGroupId = this.deps.adminGroupId;
    if (adminGroupId === undefined) {
      return false;
    }
    const groupIds = await this.deps.membership.getGroupIds(userId);
    return groupIds.includes(adminGroupId);
  }

  /** Common first checks for actions: the request exists and is open. */
  private async loadOpen(instanceId: string): Promise<LoadedInstance> {
    const loaded = await this.load(instanceId);
    if (loaded.instance.status !== 'in_progress') {
      throw new InstanceClosedError(loaded.instance.id, loaded.instance.status);
    }
    return loaded;
  }

  /** Loads the request, the workflow version it follows and its current step. Open or closed. */
  private async load(instanceId: string): Promise<LoadedInstance> {
    const instance = await this.deps.instances.get(instanceId);
    if (instance === null) {
      throw new InstanceNotFoundError(instanceId);
    }
    // Always the version the request started with, never the latest one.
    const workflow = await this.deps.workflows.get(instance.workflowId, instance.workflowVersion);
    if (workflow === null) {
      throw new WorkflowNotFoundError(instance.workflowId, instance.workflowVersion);
    }
    return { instance, workflow, step: findStep(workflow, instance.currentStepId) };
  }

  /** The user must belong to at least one group of the step. */
  private async checkGroup(userId: string, step: Step, action: ActionType): Promise<void> {
    if (!(await this.isInStepGroups(userId, step))) {
      throw new ForbiddenActionError(userId, step.id, action);
    }
  }

  /** Does the user belong to at least one group of the step? */
  private async isInStepGroups(userId: string, step: Step): Promise<boolean> {
    const groupIds = await this.deps.membership.getGroupIds(userId);
    return step.allowedGroupIds.some((groupId) => groupIds.includes(groupId));
  }

  /** Saves what an action changed, all together, and returns the new state. */
  private async commitAction(action: ActionOutcome): Promise<ProcessInstance> {
    await this.deps.instances.commit({
      instance: action.updated,
      // The version the engine read before deciding. Lives here, in one place.
      expectedInstanceVersion: action.previous.instanceVersion,
      entry: action.entry,
      comment: action.comment,
    });
    return action.updated;
  }

  /** The comment written with an action. Null when absent or blank. */
  private actionComment(
    entry: HistoryEntry,
    stepId: string,
    text: string | undefined,
  ): Comment | null {
    if (text === undefined || isBlank(text)) {
      return null;
    }
    const trimmed = text.trim(); // TypeScript knows text is a string: the check above ruled out undefined
    return {
      id: this.deps.ids.next(),
      instanceId: entry.instanceId,
      stepId,
      userId: entry.userId,
      text: trimmed,
      source: 'action',
      historyEntryId: entry.id,
      createdAt: entry.occurredAt,
    };
  }

  /** A history entry that ends on the instance's (new) current step. */
  private newEntry(
    instance: ProcessInstance,
    action: ActionType,
    fromStepId: string,
    userId: string,
    now: Date,
    metadata: Record<string, unknown> = {},
  ): HistoryEntry {
    return {
      id: this.deps.ids.next(),
      instanceId: instance.id,
      action,
      fromStepId,
      toStepId: instance.currentStepId,
      userId,
      metadata,
      occurredAt: now,
    };
  }
}

/** What an action produced, ready to be committed. */
interface ActionOutcome {
  /** The instance as the engine read it. */
  readonly previous: ProcessInstance;
  /** The instance after the action (already passed through nextVersion). */
  readonly updated: ProcessInstance;
  readonly entry: HistoryEntry;
  readonly comment: Comment | null;
}

interface LoadedInstance {
  readonly instance: ProcessInstance;
  readonly workflow: WorkflowDefinition;
  readonly step: Step;
}

/**
 * Missing, empty or only spaces. Accepts undefined on purpose: TypeScript types
 * vanish at runtime, so a plain JavaScript caller (or a JSON body) may omit the
 * field even where the type says it is required.
 */
function isBlank(text: string | undefined): boolean {
  return text === undefined || text.trim() === '';
}

/** While a detour is pending, only resubmit and reject may move the instance. */
function checkNoDetour(instance: ProcessInstance, action: ActionType): void {
  if (instance.comeBackToStepId !== null) {
    throw new DetourPendingError(instance.id, action, instance.comeBackToStepId);
  }
}

/** Actions that need the clock running are refused on hold. Runs after group and assignee. */
function checkNotOnHold(instance: ProcessInstance, action: ActionType): void {
  if (instance.holdReason !== null) {
    throw new InstanceOnHoldError(instance.id, action, instance.holdReason);
  }
}

/** The request awaits a correction and this user is the requester it waits for. */
function isWithRequester(instance: ProcessInstance, userId: string): boolean {
  return instance.holdReason === 'awaiting_requester' && userId === instance.requesterId;
}

/** The fields of an instance that describe its SLA clock. */
interface ClockFields {
  readonly slaDueAt: Date | null;
  readonly holdReason: HoldReason | null;
  readonly heldSince: Date | null;
}

/** Restarts a stopped clock: the deadline moves forward by the time on hold. */
function endHold(instance: ProcessInstance, now: Date): ClockFields {
  const dueAt =
    instance.heldSince === null ? instance.slaDueAt : extendDueAt(instance.slaDueAt, instance.heldSince, now);
  return { slaDueAt: dueAt, holdReason: null, heldSince: null };
}

/** Only the assignee may act. Runs after the group check. */
function checkAssignee(instance: ProcessInstance, userId: string): void {
  if (instance.assigneeId !== userId) {
    throw new NotAssigneeError(instance.id, userId, instance.assigneeId);
  }
}

/**
 * The next state of an instance after an action.
 * THE +1 LIVES HERE, in one place: every action that changes an instance calls this.
 */
function nextVersion(instance: ProcessInstance, now: Date): ProcessInstance {
  return { ...instance, instanceVersion: instance.instanceVersion + 1, updatedAt: now };
}

/** Finds a step of a definition. A missing step means the definition is broken. */
function findStep(workflow: WorkflowDefinition, stepId: string): Step {
  const step = workflow.steps.find((s) => s.id === stepId);
  if (step === undefined) {
    throw new StepNotFoundError(workflow.id, stepId);
  }
  return step;
}
