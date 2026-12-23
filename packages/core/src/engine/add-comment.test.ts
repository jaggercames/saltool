import { describe, expect, it } from "vitest";
import {
  CommentRequiredError,
  InstanceNotFoundError,
  NotInvolvedError,
} from "../domain/errors.js";
import { openRequest, setupEngine, t1 } from "./engine-test-setup.js";

describe("addComment", () => {
  it("the requester adds a note to her own request", async () => {
    const { engine, clock } = setupEngine();
    const request = await openRequest(engine);
    clock.setTo(t1);

    const note = await engine.addComment(request.id, {
      userId: "maria",
      text: "The old notebooks stopped working.",
    });

    expect(note).toEqual({
      id: expect.any(String),
      instanceId: request.id,
      stepId: "manager_review",
      userId: "maria",
      text: "The old notebooks stopped working.",
      source: "note",
      historyEntryId: null,
      createdAt: t1,
    });
  });

  it("a member of a later step's group comments while the request is still on an earlier step", async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);

    const note = await engine.addComment(request.id, {
      userId: "carlos",
      text: "Finance has budget for this.",
    });

    expect(note.userId).toBe("carlos");
    expect(note.stepId).toBe("manager_review");
  });

  it("does not require claiming the request", async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: "ana" });

    const note = await engine.addComment(request.id, {
      userId: "bruno",
      text: "Ana, I already checked the supplier.",
    });

    expect(note.userId).toBe("bruno");
  });

  it("changes neither the instance version nor the history", async () => {
    const { engine, instances } = setupEngine();
    const request = await openRequest(engine);

    await engine.addComment(request.id, { userId: "maria", text: "Any news?" });

    expect(await instances.get(request.id)).toEqual(request);
    expect(await engine.getHistory(request.id)).toHaveLength(1);
  });

  it("accepts a note on a closed request", async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.claim(request.id, { userId: "ana" });
    await engine.reject(request.id, { userId: "ana", comment: "No budget this year." });

    const note = await engine.addComment(request.id, {
      userId: "maria",
      text: "Understood, I will ask again in January.",
    });

    expect(note.stepId).toBe("manager_review");
  });

  it("trims the note text", async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);

    const note = await engine.addComment(request.id, { userId: "maria", text: "  Any news?  " });

    expect(note.text).toBe("Any news?");
  });

  it("throws NotInvolvedError for someone who neither opened the request nor belongs to a group of its workflow", async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);

    await expect(
      engine.addComment(request.id, { userId: "diana", text: "Hello!" }),
    ).rejects.toThrow(NotInvolvedError);
  });

  it("throws CommentRequiredError for a blank note", async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);

    await expect(
      engine.addComment(request.id, { userId: "maria", text: "   " }),
    ).rejects.toThrow(CommentRequiredError);
  });

  it("checks involvement before the text", async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);

    await expect(
      engine.addComment(request.id, { userId: "diana", text: "" }),
    ).rejects.toThrow(NotInvolvedError);
  });

  it("throws InstanceNotFoundError for an unknown request", async () => {
    const { engine } = setupEngine();

    await expect(
      engine.addComment("missing", { userId: "maria", text: "Hello?" }),
    ).rejects.toThrow(InstanceNotFoundError);
  });
});

describe("getComments", () => {
  it("returns action comments and notes together, in the order they were written", async () => {
    const { engine } = setupEngine();
    const request = await openRequest(engine);
    await engine.addComment(request.id, { userId: "maria", text: "It is urgent." });
    await engine.claim(request.id, { userId: "ana" });
    await engine.approve(request.id, { userId: "ana", comment: "Approved, it is urgent indeed." });

    const comments = await engine.getComments(request.id);

    expect(comments.map((comment) => [comment.source, comment.text])).toEqual([
      ["note", "It is urgent."],
      ["action", "Approved, it is urgent indeed."],
    ]);
  });

  it("throws InstanceNotFoundError for an unknown request", async () => {
    const { engine } = setupEngine();

    await expect(engine.getComments("missing")).rejects.toThrow(InstanceNotFoundError);
  });
});
