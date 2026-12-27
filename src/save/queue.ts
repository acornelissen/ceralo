/** Run a task once every task queued before it has finished, whatever its outcome. */
export type TaskQueue = <T>(task: () => Promise<T>) => Promise<T>;

/**
 * A queue that runs one task at a time, in the order asked for. Saves go through
 * one so that an older, slower write can never land on top of a newer one.
 */
export function createTaskQueue(): TaskQueue {
  let last: Promise<unknown> = Promise.resolve();
  return (task) => {
    const result = last.then(task);
    last = result.catch(() => undefined); // a failed task must not block the next
    return result;
  };
}
