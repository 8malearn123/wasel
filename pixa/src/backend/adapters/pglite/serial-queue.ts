/**
 * Runs jobs one at a time, in the order they came: the leader answers every
 * tab's requests this way (leader.worker.ts), one transaction after another.
 *
 * It never stops. A job that throws answers with `onError(e)` instead, and
 * the next job runs as if nothing happened. A chain of plain `.then()` would
 * not: once one job rejected, every later `.then` would skip its job, no tab
 * would get an answer again, and each would wait for its timeout, forever.
 */
export interface SerialQueue {
  /** Runs `job` after every job before it. Resolves with its result, or with `onError(e)` if it throws. */
  run<T>(job: () => Promise<T>, onError: (error: unknown) => T): Promise<T>;
  /** Resolves once every job accepted so far has finished. */
  idle(): Promise<void>;
}

export function serialQueue(): SerialQueue {
  let tail: Promise<void> = Promise.resolve();
  return {
    run(job, onError) {
      const result = tail.then(job).catch(onError);
      // Even an onError that throws must not stop the jobs after it.
      tail = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
    idle: () => tail,
  };
}
