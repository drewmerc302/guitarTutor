/**
 * The typed failure convention (02 section 3, rule 5).
 *
 * Every public engine function is total over its documented domain. Where a
 * musical impossibility can occur (no voicing exists, a fret leaves the neck,
 * a file is not a score) the function returns a `Result` instead of throwing.
 * Each module declares the failure codes it can return as a string-literal
 * union, so callers can switch on `reason` exhaustively.
 */

/**
 * The success branch of a {@link Result}.
 * @public
 */
export interface Ok<T> {
  ok: true;
  value: T;
}

/**
 * The failure branch of a {@link Result}. `Detail` is a typed payload for
 * failure codes that must name what failed as data (for example the chord in
 * NK-VL-4); it defaults to `undefined`, so a plain `Fail<Code>` carries none.
 * @public
 */
export interface Fail<Code extends string, Detail = undefined> {
  ok: false;
  /** Machine-readable failure code from the module's failure union. */
  reason: Code;
  /** Optional human-readable text. Never contains raw file bytes. Tests assert on `reason` and `detail`, not on this text. */
  message?: string;
  /** Typed detail for failure codes that need one; the module's failure doc says when it is set. */
  detail?: Detail;
}

/**
 * Outcome of a function that can fail for a musical or input reason.
 * Narrow on `ok` before reading `value` or `reason`. `Detail` defaults to
 * `undefined`, see {@link Fail}.
 * @public
 */
export type Result<T, Code extends string, Detail = undefined> = Ok<T> | Fail<Code, Detail>;
