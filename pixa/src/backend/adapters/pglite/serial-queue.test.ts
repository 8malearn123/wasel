import { describe, expect, it } from 'vitest';
import { serialQueue } from './serial-queue';

/** A job that finishes when the test says so. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const asError = (e: unknown) => `failed: ${e instanceof Error ? e.message : String(e)}`;

describe('serialQueue', () => {
  it('runs one job at a time, in the order they came', async () => {
    const queue = serialQueue();
    const first = deferred<string>();
    const started: string[] = [];
    const a = queue.run(() => {
      started.push('a');
      return first.promise;
    }, asError);
    const b = queue.run(() => {
      started.push('b');
      return Promise.resolve('b');
    }, asError);
    await Promise.resolve();
    expect(started).toEqual(['a']);
    first.resolve('a');
    expect(await Promise.all([a, b])).toEqual(['a', 'b']);
    expect(started).toEqual(['a', 'b']);
  });

  it('answers a job that throws with its error, and still runs the next one', async () => {
    const queue = serialQueue();
    const failed = queue.run(() => Promise.reject(new Error('the database would not close')), asError);
    const thrown = queue.run(() => {
      throw new Error('thrown, not rejected');
    }, asError);
    const next = queue.run(() => Promise.resolve('next'), asError);
    expect(await failed).toBe('failed: the database would not close');
    expect(await thrown).toBe('failed: thrown, not rejected');
    expect(await next).toBe('next');
  });

  it('keeps going even when the error’s own answer throws', async () => {
    const queue = serialQueue();
    const broken = queue.run(
      () => Promise.reject(new Error('first')),
      () => {
        throw new Error('second');
      },
    );
    await expect(broken).rejects.toThrow('second');
    await expect(queue.run(() => Promise.resolve('after'), asError)).resolves.toBe('after');
  });

  it('is idle once every job so far has finished, failed ones too', async () => {
    const queue = serialQueue();
    const slow = deferred<string>();
    let done = false;
    void queue.run(() => slow.promise, asError);
    void queue.run(() => Promise.reject(new Error('x')), asError);
    const idle = queue.idle().then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    slow.reject(new Error('slow failed'));
    await idle;
    expect(done).toBe(true);
  });
});
