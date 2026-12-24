/**
 * Which browser specs a change needs (`pnpm e2e:changed`).
 *
 * The suite has two parts:
 * - the size matrix: every screen at many window sizes, the reference gallery and the hostile files. About half the
 *   tests, and they only matter when a layout or a reader changes.
 * - the rest.
 *
 * A changed file maps to the specs of its area. `--sizes` adds the area's size checks. A file this map cannot place
 * runs every spec outside the matrix (`all`). The whole suite, matrix included, is `pnpm e2e`: run it once before a
 * merge.
 *
 * Paths are relative to apps/web.
 */

/** The size matrix: the `matrix` project in playwright.config.ts. */
export const MATRIX = /^(fit-[a-z]+|sizes|reference|hostile)\.spec\.ts$/;

export const isMatrix = (spec: string): boolean => MATRIX.test(spec);

interface Area {
  /** Path prefixes, relative to apps/web. */
  readonly paths: readonly string[];
  /** Specs to run for a change here. */
  readonly specs: readonly string[];
  /** Specs added with --sizes. */
  readonly sizes?: readonly string[];
}

const AREAS: readonly Area[] = [
  { paths: ["src/screens/play/", "test/play/support/"], specs: ["play", "tracks", "added-note"], sizes: ["fit-play", "sizes"] },
  { paths: ["src/screens/library/", "test/library/support/"], specs: ["library", "library-bulk", "added-note", "built"], sizes: ["sizes"] },
  { paths: ["src/screens/explore/", "test/explore/support/"], specs: ["explore", "explore-chart", "explore-help", "explore-roots"], sizes: ["fit-explore", "sizes"] },
  { paths: ["src/screens/practice/", "test/practice/support/"], specs: ["practice"], sizes: ["fit-practice", "sizes"] },
  { paths: ["src/screens/start/", "src/screens/setup/"], specs: ["start", "app"], sizes: ["sizes"] },
  { paths: ["src/shell/", "test/shell/support/"], specs: ["shell", "app"], sizes: ["fit-shell", "sizes"] },
  { paths: ["src/neck/", "test/neck/support/"], specs: ["neck", "parts"], sizes: ["fit-explore", "fit-play", "fit-practice"] },
  { paths: ["src/parts/", "test/parts/support/"], specs: ["parts", "controls"], sizes: ["sizes"] },
  { paths: ["src/design/", "test/design/support/"], specs: ["parts", "controls", "words"], sizes: ["sizes", "fit-shell"] },
  { paths: ["src/transport/"], specs: ["transport", "play"] },
  { paths: ["src/audio/"], specs: ["audio", "transport"] },
  { paths: ["src/import/", "src/harness/"], specs: ["harness", "pdf", "built"], sizes: ["hostile"] },
  { paths: ["src/session/"], specs: ["session", "play", "tracks", "library", "library-bulk", "practice", "explore", "start"] },
  { paths: ["src/app/"], specs: ["app", "start", "shell", "mount-takeover"] },
  { paths: ["src/reference/"], specs: ["reference"] },
];

/** Changes no browser spec reads: unit tests, docs, notes. */
const IGNORED = [/\.md$/, /^test\/.*\.test\.tsx?$/, /^docs\//, /^scripts\/e2e-/];

const SPEC_FILE = /^e2e\/([a-z0-9-]+\.spec\.ts)$/;
const BASELINE = /^e2e\/__screenshots__\/([a-z0-9-]+\.spec\.ts)\//;

export function specsFor(changed: readonly string[], specs: readonly string[], opts: { sizes: boolean }): { specs: string[]; all: boolean; unplaced?: string } {
  const wanted = new Set<string>();
  for (const file of changed) {
    const own = SPEC_FILE.exec(file) ?? BASELINE.exec(file);
    if (own?.[1] !== undefined) {
      wanted.add(own[1]);
      continue;
    }
    if (IGNORED.some((re) => re.test(file))) continue;
    const area = AREAS.find((a) => a.paths.some((p) => file.startsWith(p)));
    if (area === undefined) return { specs: [], all: true, unplaced: file };
    for (const name of area.specs) wanted.add(`${name}.spec.ts`);
    if (opts.sizes) for (const name of area.sizes ?? []) wanted.add(`${name}.spec.ts`);
  }
  return { specs: [...wanted].filter((s) => specs.includes(s)).sort(), all: false };
}
