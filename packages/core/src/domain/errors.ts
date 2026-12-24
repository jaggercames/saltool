import type { ActionType } from './history.js';
import type { HoldReason, InstanceStatus } from './instance.js';

/** Base class of every error the engine throws on purpose. */
export class SaltoolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = this.constructor.name;
  }
}

export class WorkflowNotFoundError extends SaltoolError {
  readonly workflowId: string;
  /** Null when the latest version was requested. */
  readonly version: number | null;

  constructor(workflowId: string, version: number | null = null) {
    const which = version === null ? 'latest version' : `version ${version}`;
    super(`Workflow ${workflowId} (${which}) not found`);
    this.workflowId = workflowId;
    this.version = version;
  }
}

export class InstanceNotFoundError extends SaltoolError {
  readonly instanceId: string;

  constructor(instanceId: string) {
    super(`Instance ${instanceId} not found`);
    this.instanceId = instanceId;
  }
}

export class InstanceClosedError extends SaltoolError {
  readonly instanceId: string;
  readonly status: InstanceStatus;

  constructor(instanceId: string, status: InstanceStatus) {
    super(`Instance ${instanceId} is closed (status: ${status})`);
    this.instanceId = instanceId;
    this.status = status;
  }
}

export class ForbiddenActionError extends SaltoolError {
  readonly userId: string;
  readonly stepId: string;
  readonly action: ActionType;

  constructor(userId: string, stepId: string, action: ActionType) {
    super(`User ${userId} may not ${action} on step ${stepId}`);
    this.userId = userId;
    this.stepId = stepId;
    this.action = action;
  }
}

export class VersionConflictError extends SaltoolError {
  readonly instanceId: string;
  readonly expectedVersion: number;
  readonly actualVersion: number;

  constructor(instanceId: string, expectedVersion: number, actualVersion: number) {
    super(
      `Instance ${instanceId} was expected at version ${expectedVersion} but is at version ${actualVersion}`,
    );
    this.instanceId = instanceId;
    this.expectedVersion = expectedVersion;
    this.actualVersion = actualVersion;
  }
}

export class InvalidTransitionError extends SaltoolError {
  readonly stepId: string;
  readonly action: ActionType;

  constructor(stepId: string, action: ActionType) {
    super(`No '${action}' transition leaves step ${stepId}`);
    this.stepId = stepId;
    this.action = action;
  }
}

export class CommentRequiredError extends SaltoolError {
  /** The action that needed a comment, or 'note' for a free note. */
  readonly action: ActionType | 'note';

  constructor(action: ActionType | 'note') {
    super(`A comment is required to ${action}`);
    this.action = action;
  }
}

/** Why a return target was refused. */
export type ReturnTargetProblem = 'current_step' | 'not_on_trail';

export class InvalidReturnTargetError extends SaltoolError {
  readonly instanceId: string;
  readonly toStepId: string;
  readonly reason: ReturnTargetProblem;

  constructor(instanceId: string, toStepId: string, reason: ReturnTargetProblem) {
    super(
      reason === 'current_step'
        ? `Instance ${instanceId} cannot return to step ${toStepId}: it is already there`
        : `Instance ${instanceId} cannot return to step ${toStepId}: it is not on the route taken so far`,
    );
    this.instanceId = instanceId;
    this.toStepId = toStepId;
    this.reason = reason;
  }
}

export class NotAssigneeError extends SaltoolError {
  readonly instanceId: string;
  readonly userId: string;
  /** Null when nobody has claimed the instance yet. */
  readonly assigneeId: string | null;

  constructor(instanceId: string, userId: string, assigneeId: string | null) {
    super(
      assigneeId === null
        ? `User ${userId} must claim instance ${instanceId} before acting`
        : `User ${userId} may not act on instance ${instanceId}: it is claimed by ${assigneeId}`,
    );
    this.instanceId = instanceId;
    this.userId = userId;
    this.assigneeId = assigneeId;
  }
}

export class AlreadyClaimedError extends SaltoolError {
  readonly instanceId: string;
  readonly assigneeId: string;

  constructor(instanceId: string, assigneeId: string) {
    super(`Instance ${instanceId} is already claimed by ${assigneeId}`);
    this.instanceId = instanceId;
    this.assigneeId = assigneeId;
  }
}

/** A definition points to a step it does not have. */
export class StepNotFoundError extends SaltoolError {
  readonly workflowId: string;
  readonly stepId: string;

  constructor(workflowId: string, stepId: string) {
    super(`Step ${stepId} not found in workflow ${workflowId}`);
    this.workflowId = workflowId;
    this.stepId = stepId;
  }
}

/** Why a forward target was refused. */
export type ForwardTargetProblem = 'self' | 'not_in_step_groups';

export class InvalidForwardTargetError extends SaltoolError {
  readonly instanceId: string;
  readonly toUserId: string;
  readonly stepId: string;
  readonly reason: ForwardTargetProblem;

  constructor(instanceId: string, toUserId: string, stepId: string, reason: ForwardTargetProblem) {
    super(
      reason === 'self'
        ? `Cannot forward instance ${instanceId} to ${toUserId}: it is already theirs`
        : `Cannot forward instance ${instanceId} to ${toUserId}: not a member of any group of step ${stepId}`,
    );
    this.instanceId = instanceId;
    this.toUserId = toUserId;
    this.stepId = stepId;
    this.reason = reason;
  }
}

/** An action other than resubmit or reject was tried while a detour is pending. */
export class DetourPendingError extends SaltoolError {
  readonly instanceId: string;
  readonly action: ActionType;
  readonly comeBackToStepId: string;

  constructor(instanceId: string, action: ActionType, comeBackToStepId: string) {
    super(
      `Instance ${instanceId} is on a detour back to ${comeBackToStepId}: ${action} is not allowed, only resubmit or reject`,
    );
    this.instanceId = instanceId;
    this.action = action;
    this.comeBackToStepId = comeBackToStepId;
  }
}

/** Resubmit was tried, but the instance is not on a detour. */
export class NoDetourPendingError extends SaltoolError {
  readonly instanceId: string;

  constructor(instanceId: string) {
    super(`Instance ${instanceId} has no pending detour: there is nowhere to resubmit it to`);
    this.instanceId = instanceId;
  }
}

/** Someone outside the process tried to add a note. */
export class NotInvolvedError extends SaltoolError {
  readonly instanceId: string;
  readonly userId: string;

  constructor(instanceId: string, userId: string) {
    super(`User ${userId} is not involved in instance ${instanceId}`);
    this.instanceId = instanceId;
    this.userId = userId;
  }
}

/** The action is not allowed while the instance is on hold. */
export class InstanceOnHoldError extends SaltoolError {
  readonly instanceId: string;
  readonly action: ActionType;
  readonly reason: HoldReason;

  constructor(instanceId: string, action: ActionType, reason: HoldReason) {
    super(`Instance ${instanceId} is on hold (${reason}): ${action} is not allowed`);
    this.instanceId = instanceId;
    this.action = action;
    this.reason = reason;
  }
}

/** resume was called, but the instance is not paused. */
export class NotPausedError extends SaltoolError {
  readonly instanceId: string;

  constructor(instanceId: string) {
    super(`Instance ${instanceId} is not paused: there is nothing to resume`);
    this.instanceId = instanceId;
  }
}

/** A runtime value has the wrong shape, e.g. a missing id or a comment that is not text. */
export class InvalidInputError extends SaltoolError {
  /** e.g. 'instanceId' or 'comment'. */
  readonly field: string;
  readonly reason: string;

  constructor(field: string, reason: string) {
    super(`Invalid ${field}: ${reason}`);
    this.field = field;
    this.reason = reason;
  }
}

/** updateData was called without any field. */
export class NoDataChangesError extends SaltoolError {
  readonly instanceId: string;

  constructor(instanceId: string) {
    super(`No data changes were given for instance ${instanceId}`);
    this.instanceId = instanceId;
  }
}
