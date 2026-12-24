import {
  AlreadyClaimedError,
  CommentRequiredError,
  DetourPendingError,
  ForbiddenActionError,
  InstanceClosedError,
  InstanceNotFoundError,
  InstanceOnHoldError,
  InvalidForwardTargetError,
  InvalidInputError,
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
import { checkData, checkId } from '../domain/check-input.js';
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
  /** Optional. Blank means no comment. */
  readonly comment?: string;
}

export interface RejectInput {
  readonly userId: string;
  /** Required. */
  readonly comment: string;
}

export interface ReleaseInput {
  readonly userId: string;
  /** Required: why it goes back to the queue. */
  readonly comment: string;
}

export interface ForwardInput {
  readonly userId: string;
  /** Must be another member of the current step groups. */
  readonly toUserId: string;
  /** Optional. Blank means no comment. */
  readonly comment?: string;
}

/**
 * - 'follow_flow': the request follows the normal transitions again.
 * - 'back_to_sender': a detour; resubmit goes straight back to the sender.
 */
export type ReturnMode = 'follow_flow' | 'back_to_sender';

export interface ReturnInput {
  readonly userId: string;
  /** A step already passed. */
  readonly toStepId: string;
  readonly mode: ReturnMode;
  /** Required. */
  readonly comment: string;
}

export interface ResubmitInput {
  readonly userId: string;
  /** Required: what was done during the detour. */
  readonly comment: string;
}

export interface TakeOverInput {
  /** Must be an admin. */
  readonly userId: string;
  /** A member of the step groups, or null for the queue. */
  readonly toUserId: string | null;
  /** Required: why the request was taken. */
  readonly comment: string;
}

export interface PauseInput {
  readonly userId: string;
  /** Required: what the request is waiting for. */
  readonly comment: string;
}

export interface ResumeInput {
  readonly userId: string;
  /** Optional. Blank means no comment. */
  readonly comment?: string;
}

export interface ReturnToRequesterInput {
  readonly userId: string;
  /** Required: what the requester must correct. */
  readonly comment: string;
}

export interface UpdateDataInput {
  readonly userId: string;
  /** Top-level fields to set. Nested objects are replaced whole. */
  readonly changes: Record<string, unknown>;
  /** Optional. Blank means no comment. */
  readonly comment?: string;
}

export interface CancelInput {
  /** The requester or a member of the admin group. */
  readonly userId: string;
  /** Required. */
  readonly comment: string;
}

export interface AddCommentInput {
  /** The requester, or a member of any step's groups. */
  readonly userId: string;
  /** Required. */
  readonly text: string;
}

export class WorkflowEngine {
  private readonly deps: WorkflowEngineDeps;

  constructor(deps: WorkflowEngineDeps) {
    this.deps = deps;
  }

  /** Opens a request on the initial step of the latest workflow version. */
  async start(input: StartInput): Promise<ProcessInstance> {
    checkId('workflowId', input.workflowId);
    checkId('userId', input.userId);
    checkData('data', input.data);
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
    const { instance, step } = await this.loadOpen(instanceId, input.userId);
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
    const { instance, workflow, step } = await this.loadOpen(instanceId, input.userId);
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
    const { instance, step } = await this.loadOpen(instanceId, input.userId);
    await this.checkGroup(input.userId, step, 'reject');
    checkAssignee(instance, input.userId);
    checkNotOnHold(instance, 'reject');
    // Permissions first, then the comment.
    if (isBlank(input.comment)) {
      throw new CommentRequiredError('reject');
    }

    const now = this.deps.clock.now();
    const updated = nextVersion(
      {
        ...instance,
        status: 'rejected',
        assigneeId: null,
        closedAt: now,
        comeBackToStepId: null,
        slaDueAt: null,
      },
      now,
    );
    const entry = this.newEntry(updated, 'reject', step.id, input.userId, now);

    const comment = this.actionComment(entry, step.id, input.comment);
    return this.commitAction({ previous: instance, updated, entry, comment });
  }

  /** The assignee gives the request back to the queue of the step groups. */
  async release(instanceId: string, input: ReleaseInput): Promise<ProcessInstance> {
    const { instance, step } = await this.loadOpen(instanceId, input.userId);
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
    const { instance, step } = await this.loadOpen(instanceId, input.userId);
    await this.checkGroup(input.userId, step, 'forward');
    checkAssignee(instance, input.userId);
    checkNotOnHold(instance, 'forward');
    checkNoDetour(instance, 'forward');
    checkId('toUserId', input.toUserId);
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
    const { instance, workflow, step } = await this.loadOpen(instanceId, input.userId);
    await this.checkGroup(input.userId, step, 'return');
    checkAssignee(instance, input.userId);
    checkNotOnHold(instance, 'return');
    checkNoDetour(instance, 'return');
    if (isBlank(input.comment)) {
      throw new CommentRequiredError('return');
    }
    checkId('toStepId', input.toStepId);
    checkReturnMode(input.mode);
    if (input.toStepId === step.id) {
      throw new InvalidReturnTargetError(instance.id, input.toStepId, 'current_step');
    }
    // Valid targets: steps already passed.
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
        slaDueAt: slaDueAt(target.slaMinutes, now), // new stay, new deadline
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
   * Requester: sends a corrected request back to the same step's queue.
   * Assignee: ends a detour, going back to the step that sent it.
   */
  async resubmit(instanceId: string, input: ResubmitInput): Promise<ProcessInstance> {
    const { instance, workflow, step } = await this.loadOpen(instanceId, input.userId);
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
        assigneeId: null, // back in the queue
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
    const { instance, step } = await this.loadOpen(instanceId, input.userId);
    if (!(await this.isAdmin(input.userId))) {
      throw new ForbiddenActionError(input.userId, step.id, 'take_over');
    }
    if (isBlank(input.comment)) {
      throw new CommentRequiredError('take_over');
    }
    if (input.toUserId !== null) {
      checkId('toUserId', input.toUserId);
      if (input.toUserId === instance.assigneeId) {
        throw new InvalidForwardTargetError(instance.id, input.toUserId, step.id, 'self');
      }
      if (!(await this.isInStepGroups(input.toUserId, step))) {
        throw new InvalidForwardTargetError(instance.id, input.toUserId, step.id, 'not_in_step_groups');
      }
    }

    const now = this.deps.clock.now();
    // Taking over ends any hold.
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

  /** The assignee stops the SLA clock. */
  async pause(instanceId: string, input: PauseInput): Promise<ProcessInstance> {
    const { instance, step } = await this.loadOpen(instanceId, input.userId);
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
    const { instance, step } = await this.loadOpen(instanceId, input.userId);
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

  /** The assignee sends the request to its requester for a correction. The clock stops. */
  async returnToRequester(instanceId: string, input: ReturnToRequesterInput): Promise<ProcessInstance> {
    const { instance, step } = await this.loadOpen(instanceId, input.userId);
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

  /** Changes top-level data fields. Allowed to the assignee, or to the requester while it awaits them. */
  async updateData(instanceId: string, input: UpdateDataInput): Promise<ProcessInstance> {
    const { instance, step } = await this.loadOpen(instanceId, input.userId);
    if (!isWithRequester(instance, input.userId)) {
      await this.checkGroup(input.userId, step, 'update_data');
      checkAssignee(instance, input.userId);
      checkNotOnHold(instance, 'update_data');
    }
    checkData('changes', input.changes);
    const fields = Object.entries(input.changes);
    if (fields.length === 0) {
      throw new NoDataChangesError(instance.id);
    }
    for (const [field, to] of fields) {
      // undefined is lost in JSON.
      if (to === undefined) {
        throw new InvalidInputError('changes', `field ${field} is undefined; use null to clear it`);
      }
    }
    // `from` is null for new fields, and for inherited ones like `constructor`.
    const changes = Object.fromEntries(
      fields.map(([field, to]) => [
        field,
        { from: Object.hasOwn(instance.data, field) ? instance.data[field] : null, to },
      ]),
    );

    const now = this.deps.clock.now();
    const updated = nextVersion({ ...instance, data: { ...instance.data, ...input.changes } }, now);
    const entry = this.newEntry(updated, 'update_data', step.id, input.userId, now, { changes });
    const comment = this.actionComment(entry, step.id, input.comment);
    return this.commitAction({ previous: instance, updated, entry, comment });
  }

  /** The requester or an admin closes the request. Works on hold and during detours. */
  async cancel(instanceId: string, input: CancelInput): Promise<ProcessInstance> {
    const { instance, step } = await this.loadOpen(instanceId, input.userId);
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
    checkId('instanceId', instanceId);
    const instance = await this.deps.instances.get(instanceId);
    if (instance === null) {
      throw new InstanceNotFoundError(instanceId);
    }
    return this.deps.instances.getHistory(instanceId);
  }

  /** Adds a free note. Works on closed requests; changes neither the instance nor its history. */
  async addComment(instanceId: string, input: AddCommentInput): Promise<Comment> {
    const { instance, workflow, step } = await this.load(instanceId, input.userId);
    if (!(await this.isInvolved(input.userId, instance, workflow))) {
      throw new NotInvolvedError(instance.id, input.userId);
    }
    if (isBlank(input.text, 'text')) {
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
    checkId('instanceId', instanceId);
    const instance = await this.deps.instances.get(instanceId);
    if (instance === null) {
      throw new InstanceNotFoundError(instanceId);
    }
    return this.deps.instances.getComments(instanceId);
  }

  /** The requester, or a member of any step's groups. */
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

  /** Always false when the engine has no admin group. */
  private async isAdmin(userId: string): Promise<boolean> {
    const adminGroupId = this.deps.adminGroupId;
    if (adminGroupId === undefined) {
      return false;
    }
    const groupIds = await this.deps.membership.getGroupIds(userId);
    return groupIds.includes(adminGroupId);
  }

  /** Common first checks for actions: the request exists and is open. */
  private async loadOpen(instanceId: string, userId: string): Promise<LoadedInstance> {
    const loaded = await this.load(instanceId, userId);
    if (loaded.instance.status !== 'in_progress') {
      throw new InstanceClosedError(loaded.instance.id, loaded.instance.status);
    }
    return loaded;
  }

  /** Loads the request, its workflow version and current step. Ids are checked before any read. */
  private async load(instanceId: string, userId: string): Promise<LoadedInstance> {
    checkId('instanceId', instanceId);
    checkId('userId', userId);
    const instance = await this.deps.instances.get(instanceId);
    if (instance === null) {
      throw new InstanceNotFoundError(instanceId);
    }
    // The version the request started on, not the latest.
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
      // The version read before the action.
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
    const trimmed = text.trim();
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
  /** The instance after the action, via nextVersion. */
  readonly updated: ProcessInstance;
  readonly entry: HistoryEntry;
  readonly comment: Comment | null;
}

interface LoadedInstance {
  readonly instance: ProcessInstance;
  readonly workflow: WorkflowDefinition;
  readonly step: Step;
}

/** Undefined, null, empty or only spaces. Throws when the value is not text. */
function isBlank(text: unknown, field = 'comment'): boolean {
  if (text === undefined || text === null) {
    return true;
  }
  if (typeof text !== 'string') {
    throw new InvalidInputError(field, 'it must be text');
  }
  return text.trim() === '';
}

/** Only 'follow_flow' and 'back_to_sender' are valid. */
function checkReturnMode(mode: unknown): void {
  if (mode !== 'follow_flow' && mode !== 'back_to_sender') {
    throw new InvalidInputError('mode', "it must be 'follow_flow' or 'back_to_sender'");
  }
}

/** While a detour is pending, only resubmit and reject may move the instance. */
function checkNoDetour(instance: ProcessInstance, action: ActionType): void {
  if (instance.comeBackToStepId !== null) {
    throw new DetourPendingError(instance.id, action, instance.comeBackToStepId);
  }
}

/** Refuses the action while the request is on hold. */
function checkNotOnHold(instance: ProcessInstance, action: ActionType): void {
  if (instance.holdReason !== null) {
    throw new InstanceOnHoldError(instance.id, action, instance.holdReason);
  }
}

/** The request awaits a correction from this user, its requester. */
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

/** Only the assignee may act. */
function checkAssignee(instance: ProcessInstance, userId: string): void {
  if (instance.assigneeId !== userId) {
    throw new NotAssigneeError(instance.id, userId, instance.assigneeId);
  }
}

/** The next state after an action: bumps instanceVersion and updatedAt. */
function nextVersion(instance: ProcessInstance, now: Date): ProcessInstance {
  return { ...instance, instanceVersion: instance.instanceVersion + 1, updatedAt: now };
}

/** A missing step means the definition is broken. */
function findStep(workflow: WorkflowDefinition, stepId: string): Step {
  const step = workflow.steps.find((s) => s.id === stepId);
  if (step === undefined) {
    throw new StepNotFoundError(workflow.id, stepId);
  }
  return step;
}
