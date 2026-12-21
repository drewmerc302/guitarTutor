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
export function enqueue<T>(_batch: Batch<T>, _files: readonly T[]): Batch<T> {
  throw new Error("not built yet");
}

/** The next file to start and what is left, `null` when none waits. */
export function takeNext<T>(_batch: Batch<T>): { file: T; batch: Batch<T> } | null {
  throw new Error("not built yet");
}

/** The file in hand is finished. The last one finished ends the run. */
export function finishOne<T>(_batch: Batch<T>): Batch<T> {
  throw new Error("not built yet");
}

/** Where the file in hand is in the run: "File 2 of 5"; `null` for a run of one. */
export function placeWords<T>(_batch: Batch<T>): string | null {
  throw new Error("not built yet");
}
