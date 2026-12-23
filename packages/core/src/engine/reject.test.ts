import { describe, expect, it } from "vitest";
import {
  CommentRequiredError,
  ForbiddenActionError,
  InstanceClosedError,
  InstanceNotFoundError,
  NotAssigneeError,
} from "../domain/errors.js";
import { openRequest, setupEngine, t1 } from "./engine-test-setup.js";

describe("reject", () => {
  it("the assignee rejects with a comment and the request closes on the same step", async () => {
    const { engine, clock } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: "ana" });
    clock.setTo(t1);

    const rejected = await engine.reject(request.id, {
      userId: "ana",
      comment: "Over budget.",
    });

    expect(rejected).toEqual({
      ...request,
      currentStepId: "manager_review", // the step does not change
      status: "rejected",
      assigneeId: null, // a closed request has no assignee
      instanceVersion: 3,
      updatedAt: t1,
      closedAt: t1,
    });
  });

  it("records a reject entry that stays on the same step", async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: "ana" });

    await engine.reject(request.id, { userId: "ana", comment: "Over budget." });

    const history = await engine.getHistory(request.id);
    expect(history.map((e) => e.action)).toEqual(["start", "claim", "reject"]);
    expect(history[2]).toMatchObject({
      fromStepId: "manager_review",
      toStepId: "manager_review",
      userId: "ana",
    });
  });

  it("saves the required comment, linked to the reject entry", async () => {
    const { engine, instances } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: "ana" });

    await engine.reject(request.id, { userId: "ana", comment: "Over budget." });

    const rejectEntry = (await engine.getHistory(request.id))[2];
    expect(await instances.getComments(request.id)).toEqual([
      expect.objectContaining({
        text: "Over budget.",
        source: "action",
        stepId: "manager_review",
        userId: "ana",
        historyEntryId: rejectEntry?.id,
      }),
    ]);
  });

  it("throws CommentRequiredError for an empty comment and saves nothing", async () => {
    const { engine, instances } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: "ana" });

    await expect(
      engine.reject(request.id, { userId: "ana", comment: "" }),
    ).rejects.toThrow(CommentRequiredError);

    const stored = await instances.get(request.id);
    expect(stored?.status).toBe("in_progress");
    expect(stored?.instanceVersion).toBe(2);
    expect(await engine.getHistory(request.id)).toHaveLength(2);
  });

  it("throws CommentRequiredError for a blank comment", async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: "ana" });

    await expect(
      engine.reject(request.id, { userId: "ana", comment: "   " }),
    ).rejects.toThrow(CommentRequiredError);
  });

  it("throws CommentRequiredError when a plain JavaScript caller sends no comment", async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: "ana" });
    // `any` switches TypeScript off for this value, so it behaves like plain
    // JavaScript or a JSON body without the "comment" field.
    const input: any = { userId: "ana" };

    await expect(engine.reject(request.id, input)).rejects.toThrow(
      CommentRequiredError,
    );
  });

  it("checks permissions before the comment: Maria gets ForbiddenActionError even without a comment", async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);

    await expect(
      engine.reject(request.id, { userId: "maria", comment: "" }),
    ).rejects.toThrow(ForbiddenActionError);
  });

  it("throws NotAssigneeError when someone else holds the request", async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: "ana" });

    await expect(
      engine.reject(request.id, { userId: "bruno", comment: "Over budget." }),
    ).rejects.toThrow(NotAssigneeError);
  });

  it("throws InstanceClosedError for any action on a rejected request", async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: "ana" });
    await engine.reject(request.id, { userId: "ana", comment: "Over budget." });

    await expect(
      engine.reject(request.id, { userId: "ana", comment: "Again." }),
    ).rejects.toThrow(InstanceClosedError);
    await expect(engine.claim(request.id, { userId: "bruno" })).rejects.toThrow(
      InstanceClosedError,
    );
    await expect(
      engine.approve(request.id, { userId: "bruno", comment: "Looks good!" }),
    ).rejects.toThrow(InstanceClosedError);
  });

  it("throws InstanceNotFoundError for an unknown request", async () => {
    const { engine } = setupEngine();

    await expect(
      engine.reject("nope", { userId: "ana", comment: "Over budget." }),
    ).rejects.toThrow(InstanceNotFoundError);
  });
});
