/**
 * Headless CLI commands (03 section 12).
 */

/**
 * Output format of `gt frames`.
 * @public
 */
export type FramesFormat = "ascii" | "json";

/**
 * A parsed `gt` command line.
 * @public
 */
export type CliCommand =
  | { command: "inspect"; file: string }
  | {
      command: "frames";
      file: string;
      /** Track index as given on the command line. */
      track: number;
      /** 1-based unrolled bars, inclusive. */
      fromBar: number;
      toBar: number;
      fps: number;
      format: FramesFormat;
    }
  | { command: "lens"; description: string }
  | {
      command: "golden";
      update: boolean;
      /** Required with `update`; written into the commit message template. */
      reason?: string;
    };

/**
 * Failure codes of the CLI. `missing-reason` is `gt golden --update` without
 * a reason (CL-3); every failure exits non-zero.
 * @public
 */
export type CliFailure =
  | "bad-arguments"
  | "missing-reason"
  | "file-not-found"
  | "import-failed"
  | "unrecognised-lens";
