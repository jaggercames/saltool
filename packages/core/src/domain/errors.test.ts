import { describe, expect, it } from "vitest";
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
  SaltoolError,
  StepNotFoundError,
  VersionConflictError,
  WorkflowNotFoundError,
} from "./errors.js";

// One example of every domain error, used by the shared tests below.
const allErrors = [
  new WorkflowNotFoundError("purchase_request"),
  new InstanceNotFoundError("req-1"),
  new InstanceClosedError("req-1", "approved"),
  new ForbiddenActionError("maria", "manager_review", "approve"),
  new VersionConflictError("req-1", 3, 4),
  new InvalidTransitionError("done", "approve"),
  new CommentRequiredError("reject"),
  new InvalidReturnTargetError("req-1", "finance_review", "not_on_trail"),
  new NotAssigneeError("req-1", "bruno", "ana"),
  new AlreadyClaimedError("req-1", "ana"),
  new StepNotFoundError("purchase_request", "board_review"),
  new InvalidForwardTargetError("req-1", "carlos", "manager_review", "not_in_step_groups"),
  new DetourPendingError("req-1", "approve", "director_review"),
  new NoDetourPendingError("req-1"),
  new NotInvolvedError("req-1", "diana"),
  new InstanceOnHoldError("req-1", "approve", "paused"),
  new NotPausedError("req-1"),
  new NoDataChangesError("req-1"),
];

describe("domain errors", () => {
  for (const error of allErrors) {
    it(`${error.name} is a SaltoolError and an Error`, () => {
      expect(error).toBeInstanceOf(SaltoolError);
      expect(error).toBeInstanceOf(Error);
    });

    it(`${error.name} has a non-empty message`, () => {
      expect(error.message.length).toBeGreaterThan(0);
    });
  }

  it("uses the class name as the error name", () => {
    const error = new InstanceNotFoundError("req-1");

    expect(error.name).toBe("InstanceNotFoundError");
  });

  it("exposes the data that explains a version conflict", () => {
    const error = new VersionConflictError("req-1", 3, 4);

    expect(error.instanceId).toBe("req-1");
    expect(error.expectedVersion).toBe(3);
    expect(error.actualVersion).toBe(4);
    expect(error.message).toBe(
      "Instance req-1 was expected at version 3 but is at version 4",
    );
  });

  it("remembers which workflow version was missing", () => {
    expect(new WorkflowNotFoundError("purchase_request").version).toBeNull();
    expect(new WorkflowNotFoundError("purchase_request", 2).version).toBe(2);
  });

  it("exposes who was forbidden to do what, and where", () => {
    const error = new ForbiddenActionError(
      "maria",
      "manager_review",
      "approve",
    );

    expect(error.userId).toBe("maria");
    expect(error.stepId).toBe("manager_review");
    expect(error.action).toBe("approve");
  });
  it("exposes which step an invalid return tried to reach", () => {
    const error = new InvalidReturnTargetError("req-1", "finance_review", "not_on_trail");

    expect(error.instanceId).toBe("req-1");
    expect(error.toStepId).toBe("finance_review");
    expect(error.reason).toBe("not_on_trail");
    expect(error.message).toBe(
      "Instance req-1 cannot return to step finance_review: it is not on the route taken so far",
    );
  });

  it("explains a return to the current step", () => {
    const error = new InvalidReturnTargetError("req-1", "manager_review", "current_step");

    expect(error.reason).toBe("current_step");
    expect(error.message).toBe(
      "Instance req-1 cannot return to step manager_review: it is already there",
    );
  });

  it("tells who tried to act and who holds the instance", () => {
    const error = new NotAssigneeError("req-1", "bruno", "ana");

    expect(error.instanceId).toBe("req-1");
    expect(error.userId).toBe("bruno");
    expect(error.assigneeId).toBe("ana");
  });

  it("explains when nobody has claimed the instance yet", () => {
    const error = new NotAssigneeError("req-1", "bruno", null);

    expect(error.assigneeId).toBeNull();
    expect(error.message).toBe("User bruno must claim instance req-1 before acting");
  });

  it("tells who already claimed the instance", () => {
    const error = new AlreadyClaimedError("req-1", "ana");

    expect(error.instanceId).toBe("req-1");
    expect(error.assigneeId).toBe("ana");
  });

  it("tells which step is missing from which workflow", () => {
    const error = new StepNotFoundError("purchase_request", "board_review");

    expect(error.workflowId).toBe("purchase_request");
    expect(error.stepId).toBe("board_review");
  });

  it("explains a forward to someone outside the step groups", () => {
    const error = new InvalidForwardTargetError(
      "req-1",
      "carlos",
      "manager_review",
      "not_in_step_groups",
    );

    expect(error.instanceId).toBe("req-1");
    expect(error.toUserId).toBe("carlos");
    expect(error.stepId).toBe("manager_review");
    expect(error.reason).toBe("not_in_step_groups");
    expect(error.message).toBe(
      "Cannot forward instance req-1 to carlos: not a member of any group of step manager_review",
    );
  });

  it("explains a forward to oneself", () => {
    const error = new InvalidForwardTargetError("req-1", "ana", "manager_review", "self");

    expect(error.reason).toBe("self");
    expect(error.message).toBe("Cannot forward instance req-1 to ana: it is already theirs");
  });

  it("tells which action was refused during a detour, and where it must come back", () => {
    const error = new DetourPendingError("req-1", "approve", "director_review");

    expect(error.instanceId).toBe("req-1");
    expect(error.action).toBe("approve");
    expect(error.comeBackToStepId).toBe("director_review");
    expect(error.message).toBe(
      "Instance req-1 is on a detour back to director_review: approve is not allowed, only resubmit or reject",
    );
  });

  it("explains a resubmit with nothing to come back to", () => {
    const error = new NoDetourPendingError("req-1");

    expect(error.instanceId).toBe("req-1");
    expect(error.message).toBe(
      "Instance req-1 has no pending detour: there is nowhere to resubmit it to",
    );
  });

  it("tells who tried to comment on an instance they are not involved in", () => {
    const error = new NotInvolvedError("req-1", "diana");

    expect(error.instanceId).toBe("req-1");
    expect(error.userId).toBe("diana");
    expect(error.message).toBe("User diana is not involved in instance req-1");
  });

  it("explains that a note needs some text", () => {
    const error = new CommentRequiredError("note");

    expect(error.action).toBe("note");
    expect(error.message).toBe("A comment is required to note");
  });

  it("tells which action was refused while the instance is on hold, and why it is on hold", () => {
    const error = new InstanceOnHoldError("req-1", "approve", "awaiting_requester");

    expect(error.instanceId).toBe("req-1");
    expect(error.action).toBe("approve");
    expect(error.reason).toBe("awaiting_requester");
    expect(error.message).toBe(
      "Instance req-1 is on hold (awaiting_requester): approve is not allowed",
    );
  });

  it("explains a resume on an instance that is not paused", () => {
    const error = new NotPausedError("req-1");

    expect(error.instanceId).toBe("req-1");
    expect(error.message).toBe("Instance req-1 is not paused: there is nothing to resume");
  });

  it("explains a data update without any field", () => {
    const error = new NoDataChangesError("req-1");

    expect(error.instanceId).toBe("req-1");
    expect(error.message).toBe("No data changes were given for instance req-1");
  });

  it("tells which input was invalid and why", () => {
    const error = new InvalidInputError("instanceId", "it must be a non-empty string");

    expect(error).toBeInstanceOf(SaltoolError);
    expect(error.field).toBe("instanceId");
    expect(error.reason).toBe("it must be a non-empty string");
    expect(error.message).toBe("Invalid instanceId: it must be a non-empty string");
  });
});
