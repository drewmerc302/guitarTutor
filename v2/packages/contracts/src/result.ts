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
 * The failure branch of a {@link Result}.
 * @public
 */
export interface Fail<Code extends string> {
  ok: false;
  /** Machine-readable failure code from the module's failure union. */
  reason: Code;
  /** Optional human-readable detail. Never contains raw file bytes. */
  message?: string;
}

/**
 * Outcome of a function that can fail for a musical or input reason.
 * Narrow on `ok` before reading `value` or `reason`.
 * @public
 */
export type Result<T, Code extends string> = Ok<T> | Fail<Code>;
