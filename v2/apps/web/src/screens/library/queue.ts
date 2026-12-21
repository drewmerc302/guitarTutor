/** Files dropped together are taken one after another. */

export interface Batch<T> {
  /** Not started yet, in order. */
  waiting: readonly T[];
  /** Files in this run, counting the one in hand. */
  total: number;
  /** Files finished: added, cancelled or closed after a failure. */
  done: number;
}

export const NO_BATCH: Batch<never> = { waiting: [], total: 0, done: 0 };

/** Adds files to the end. A run that was over starts again from one. */
export function enqueue<T>(batch: Batch<T>, files: readonly T[]): Batch<T> {
  return { waiting: [...batch.waiting, ...files], total: batch.total + files.length, done: batch.done };
}

/** The next file to start and what is left, `null` when none waits. */
export function takeNext<T>(batch: Batch<T>): { file: T; batch: Batch<T> } | null {
  const [file, ...rest] = batch.waiting;
  return file === undefined ? null : { file, batch: { ...batch, waiting: rest } };
}

/** The file in hand is finished. The last one finished ends the run. */
export function finishOne<T>(batch: Batch<T>): Batch<T> {
  if (batch.done >= batch.total) return batch;
  const done = batch.done + 1;
  return done >= batch.total && batch.waiting.length === 0 ? NO_BATCH : { ...batch, done };
}

/** Where the file in hand is in the run: "File 2 of 5"; `null` for a run of one. */
export function placeWords<T>(batch: Batch<T>): string | null {
  return batch.total <= 1 ? null : `File ${String(batch.done + 1)} of ${String(batch.total)}`;
}

/** The file in hand was given up for others the player chose in its place: it does not count in the run. */
export function forgetOne<T>(batch: Batch<T>): Batch<T> {
  const total = batch.total - 1;
  return total <= 0 && batch.waiting.length === 0 ? NO_BATCH : { ...batch, total: Math.max(total, 1) };
}
