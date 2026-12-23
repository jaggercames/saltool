import { beforeEach, describe, expect, it } from "vitest";
import type { Comment } from "../domain/comment.js";
import { InstanceNotFoundError, VersionConflictError } from "../domain/errors.js";
import type { HistoryEntry } from "../domain/history.js";
import type { ProcessInstance } from "../domain/instance.js";
import { InMemoryInstanceRepository } from "./in-memory-instance-repository.js";

const t0 = new Date("2026-01-10T09:00:00Z");
const t1 = new Date("2026-01-10T09:05:00Z");

// A request Maria has just opened: version 1, nobody has claimed it.
const opened: ProcessInstance = {
  id: "req-1",
  workflowId: "purchase_request",
  workflowVersion: 1,
  requesterId: "maria",
  currentStepId: "manager_review",
  status: "in_progress",
  assigneeId: null,
  data: { item: "Notebook", quantity: 3 },
  instanceVersion: 1,
  createdAt: t0,
  updatedAt: t0,
  closedAt: null,
  comeBackToStepId: null,
  slaDueAt: null,
  holdReason: null,
  heldSince: null,
};

const startEntry: HistoryEntry = {
  id: "h-1",
  instanceId: "req-1",
  action: "start",
  fromStepId: null,
  toStepId: "manager_review",
  userId: "maria",
  metadata: {},
  occurredAt: t0,
};

// What a claim looks like: same step, new assignee, version 1 -> 2.
// A claim never carries a comment: the person just takes the request.
function claimBy(
  userId: string,
  entryId: string,
): { instance: ProcessInstance; entry: HistoryEntry } {
  return {
    instance: {
      ...opened,
      assigneeId: userId,
      instanceVersion: 2,
      updatedAt: t1,
    },
    entry: {
      ...startEntry,
      id: entryId,
      action: "claim",
      fromStepId: "manager_review",
      userId,
      occurredAt: t1,
    },
  };
}

// What an approval looks like after a claim: the request moves to the
// finance step, waits in its queue again, version 2 -> 3.
function approvedBy(
  userId: string,
  entryId: string,
): { instance: ProcessInstance; entry: HistoryEntry } {
  return {
    instance: {
      ...opened,
      currentStepId: "finance_review",
      assigneeId: null,
      instanceVersion: 3,
      updatedAt: t1,
    },
    entry: {
      ...startEntry,
      id: entryId,
      action: "approve",
      fromStepId: "manager_review",
      toStepId: "finance_review",
      userId,
      occurredAt: t1,
    },
  };
}

function aComment(
  id: string,
  userId: string,
  source: Comment["source"],
): Comment {
  return {
    id,
    instanceId: "req-1",
    stepId: "manager_review",
    userId,
    text: `comment ${id}`,
    source,
    historyEntryId: null,
    createdAt: t1,
  };
}

describe("InMemoryInstanceRepository", () => {
  let instances: InMemoryInstanceRepository;

  beforeEach(async () => {
    instances = new InMemoryInstanceRepository();
    await instances.create(opened, startEntry);
  });

  it("saves a new instance with its first history entry", async () => {
    expect(await instances.get("req-1")).toEqual(opened);
    expect(await instances.getHistory("req-1")).toEqual([startEntry]);
    expect(await instances.getComments("req-1")).toEqual([]);
  });

  it("returns null and empty lists for an unknown instance", async () => {
    expect(await instances.get("nope")).toBeNull();
    expect(await instances.getHistory("nope")).toEqual([]);
    expect(await instances.getComments("nope")).toEqual([]);
  });

  it("stores a copy, not the object it received", async () => {
    const stored = await instances.get("req-1");

    expect(stored).toEqual(opened); // same content...
    expect(stored).not.toBe(opened); // ...but a different object
  });

  it("commits a change when the expected version matches", async () => {
    const { instance, entry } = claimBy("ana", "h-2");

    await instances.commit({
      instance,
      expectedInstanceVersion: 1,
      entry,
      comment: null,
    });

    expect(await instances.get("req-1")).toEqual(instance);
    expect(await instances.getHistory("req-1")).toEqual([startEntry, entry]);
  });

  it("saves the action comment together with the change", async () => {
    const claim = claimBy("ana", "h-2");
    await instances.commit({ ...claim, expectedInstanceVersion: 1, comment: null });

    const approval = approvedBy("ana", "h-3");
    const comment = {
      ...aComment("c-1", "ana", "action"),
      historyEntryId: "h-3",
    };
    await instances.commit({ ...approval, expectedInstanceVersion: 2, comment });

    expect(await instances.getComments("req-1")).toEqual([comment]);
  });

  it("two users claiming the same version: the first wins, the second gets VersionConflictError", async () => {
    // Both Ana and Bruno read the request at version 1.
    const ana = claimBy("ana", "h-2");
    const bruno = claimBy("bruno", "h-3");

    await instances.commit({
      ...ana,
      expectedInstanceVersion: 1,
      comment: null,
    });
    const brunoCommit = instances.commit({
      ...bruno,
      expectedInstanceVersion: 1,
      comment: null,
    });

    await expect(brunoCommit).rejects.toThrow(VersionConflictError);
    await expect(brunoCommit).rejects.toMatchObject({
      expectedVersion: 1,
      actualVersion: 2,
    });
  });

  it("saves nothing from a commit that conflicts", async () => {
    // Ana claims: version 1 -> 2.
    const claim = claimBy("ana", "h-2");
    await instances.commit({ ...claim, expectedInstanceVersion: 1, comment: null });

    // An approval built from an outdated read (version 1) must be refused whole:
    // no state, no history entry, no comment.
    const approval = approvedBy("ana", "h-3");
    const comment = {
      ...aComment("c-1", "ana", "action"),
      historyEntryId: "h-3",
    };
    await instances
      .commit({ ...approval, expectedInstanceVersion: 1, comment })
      .catch(() => {}); // we only care about what was stored

    expect(await instances.get("req-1")).toEqual(claim.instance);
    expect(await instances.getHistory("req-1")).toEqual([startEntry, claim.entry]);
    expect(await instances.getComments("req-1")).toEqual([]);
  });

  it("throws InstanceNotFoundError when committing an unknown instance", async () => {
    const { instance, entry } = claimBy("ana", "h-2");
    const unknown = { ...instance, id: "nope" };

    await expect(
      instances.commit({
        instance: unknown,
        expectedInstanceVersion: 1,
        entry,
        comment: null,
      }),
    ).rejects.toThrow(InstanceNotFoundError);
  });

  it("saves a note without checking or changing the instance version", async () => {
    const note = aComment("c-1", "maria", "note");

    await instances.addNote(note);

    expect(await instances.getComments("req-1")).toEqual([note]);
    expect((await instances.get("req-1"))?.instanceVersion).toBe(1);
  });
  it("keeps comments in the order they were written", async () => {
    // 1. Maria writes a free note
    const note = {
      ...aComment("c-1", "maria", "note"),
      text: "We need these notebooks before March.",
    };
    await instances.addNote(note);

    // 2. Ana claims the request, without a comment
    const claim = claimBy("ana", "h-2");
    await instances.commit({
      ...claim,
      expectedInstanceVersion: 1, // the note did not change the version
      comment: null,
    });

    // 3. Ana approves, writing a comment linked to the approval entry
    const approval = approvedBy("ana", "h-3");
    const anaComment = {
      ...aComment("c-2", "ana", "action"),
      text: "I'm fine with that!",
      historyEntryId: "h-3",
    };
    await instances.commit({ ...approval, expectedInstanceVersion: 2, comment: anaComment });

    // 4. Comments come back in the order they happened
    const comments = await instances.getComments("req-1");
    expect(comments).toEqual([note, anaComment]);
    expect(comments.map((c) => c.text)).toEqual([
      "We need these notebooks before March.",
      "I'm fine with that!",
    ]);
  });
});
