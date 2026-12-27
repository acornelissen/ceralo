import { describe, expect, it } from "vitest";
import { createTaskQueue } from "./queue";

describe("createTaskQueue", () => {
  it("starts a task only when the one before it has finished", async () => {
    const enqueue = createTaskQueue();
    const log: string[] = [];
    let finishFirst = (): void => {};
    const first = enqueue(async () => {
      log.push("first starts");
      await new Promise<void>((resolve) => (finishFirst = resolve));
      log.push("first ends");
    });
    const second = enqueue(async () => {
      log.push("second starts");
    });
    await new Promise((resolve) => setTimeout(resolve));
    expect(log).toEqual(["first starts"]);
    finishFirst();
    await Promise.all([first, second]);
    expect(log).toEqual(["first starts", "first ends", "second starts"]);
  });

  it("reports a failure to its caller and still runs the next task", async () => {
    const enqueue = createTaskQueue();
    const failed = enqueue(() => Promise.reject(new Error("disk full")));
    const next = enqueue(async () => "saved");
    await expect(failed).rejects.toThrow("disk full");
    await expect(next).resolves.toBe("saved");
  });
});
