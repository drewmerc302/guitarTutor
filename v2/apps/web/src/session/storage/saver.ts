export interface Saver {
  /** Something changed: save it after a pause. */
  schedule(): void;
  /** Saves now if anything is waiting; resolves when every write so far is done. */
  flush(): Promise<void>;
}

/** Quiet time before a save, ms. */
const PAUSE_MS = 500;
/** Longest a change waits while changes keep coming, ms. */
const MAX_WAIT_MS = 2000;

/** Debounces `write`, which saves whatever is current when it is called. Writes never overlap. */
export function createSaver(
  write: () => Promise<void>,
  timers: { now(): number; setTimeout(fn: () => void, ms: number): unknown; clearTimeout(handle: unknown): void },
): Saver {
  let timer: unknown;
  let since: number | undefined;
  let last: Promise<void> = Promise.resolve();

  const flush = (): Promise<void> => {
    if (since === undefined) return last;
    timers.clearTimeout(timer);
    since = undefined;
    // Started in this very call: the page may be going away. A write still under way is queued behind it by the database.
    const previous = last;
    last = Promise.all([previous, write()]).then(
      () => undefined,
      () => undefined,
    );
    return last;
  };

  return {
    schedule() {
      const now = timers.now();
      if (since !== undefined) timers.clearTimeout(timer);
      since ??= now;
      timer = timers.setTimeout(() => void flush(), Math.max(0, Math.min(PAUSE_MS, since + MAX_WAIT_MS - now)));
    },
    flush,
  };
}
