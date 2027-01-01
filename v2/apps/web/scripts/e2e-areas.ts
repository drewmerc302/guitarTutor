/**
 * Which browser specs a change needs (`pnpm e2e:changed`).
 *
 * The suite has three parts, one Playwright project each:
 * - `core`: what the screens do.
 * - `matrix`: the screens at several window sizes. It matters when a layout changes.
 * - `slow`: tests tagged @slow. Damaged and oversized files, the audio and timing engine, the frame rate. They matter
 *   when their own code changes.
 *
 * A changed file maps to the specs of its area, and to the slow tests of those specs where the area says so. `--sizes`
 * adds the area's size checks. A file this map cannot place runs all of `core` (`all`). `pnpm e2e` is core and matrix:
 * run it once before a merge. `pnpm e2e:all` is everything.
 *
 * Before a push, `--push`: the size checks too, the specs that look at the whole app (`EVERY_PUSH`), and everything for a
 * file this map cannot place. `pnpm push:check` runs that beside the work, and `pnpm push:check --full` the rest after.
 *
 * Paths are relative to apps/web.
 */

/** The size matrix: the `matrix` project in playwright.config.ts. */
export const MATRIX = /^(fit-[a-z]+|sizes)\.spec\.ts$/;

export const isMatrix = (spec: string): boolean => MATRIX.test(spec);

/** What a push runs whatever changed: the app as it is shipped, its start, the page it opens on, and every page at once. */
export const EVERY_PUSH = ["app", "built", "hub", "shell", "start"].map((n) => `${n}.spec.ts`);

interface Area {
  /** Path prefixes, relative to apps/web. The first area with a matching prefix wins, so a file goes before its folder. */
  readonly paths: readonly string[];
  /** Specs to run for a change here. */
  readonly specs: readonly string[];
  /** Specs added with --sizes. */
  readonly sizes?: readonly string[];
  /** Also run the @slow tests of these specs. */
  readonly slow?: true;
}

const EXPLORE = ["explore", "explore-chart", "explore-help", "explore-roots"];
const PLAY = ["play", "tracks", "added-note"];
const LIBRARY = ["library", "library-bulk", "added-note", "built"];
const IMPORT = ["harness", "hostile", "pdf", "built", "library"];

const session = (...names: string[]): string[] => names.map((n) => `src/session/${n}`);
const pkg = (...names: string[]): string[] => names.map((n) => `../../packages/${n}/`);

const AREAS: readonly Area[] = [
  // Screens
  { paths: ["src/screens/play/", "test/play/support/"], specs: [...PLAY, "pdf", "practice"], sizes: ["fit-play", "sizes"] },
  { paths: ["src/screens/library/", "test/library/support/"], specs: LIBRARY, sizes: ["sizes"] },
  // One page, Practice, made of two folders: the neck with its lenses, and the drill.
  // pdf.spec is the one that opens the song page, which is made of parts of Play.
  { paths: ["src/screens/explore/", "src/screens/practice/", "test/explore/support/", "test/practice/support/"], specs: [...EXPLORE, "practice", "hub", "jam", "licks", "pdf"], sizes: ["fit-explore", "fit-practice", "sizes"] },
  // The Labels row and the tuning readout beside the neck of Practice; Settings has the same choice.
  { paths: ["src/screens/setup/"], specs: [...EXPLORE, "practice", "shell"], sizes: ["fit-explore", "fit-practice", "sizes"] },
  { paths: ["src/shell/", "test/shell/support/"], specs: ["shell", "app"], sizes: ["fit-shell", "sizes"] },
  // Shared drawing
  { paths: ["src/neck/", "test/neck/support/"], specs: ["neck", "parts", "jam", "licks"], sizes: ["fit-explore", "fit-play", "fit-practice"], slow: true },
  { paths: ["src/parts/", "test/parts/support/"], specs: ["parts", "controls"], sizes: ["sizes"], slow: true },
  { paths: ["src/design/", "test/design/support/"], specs: ["parts", "controls", "words"], sizes: ["sizes", "fit-shell"] },
  // The neck, the tab and the arcs share its geometry; the gallery page itself has no browser tests.
  { paths: ["src/reference/"], specs: ["neck", "parts"] },
  // Sound and time
  { paths: ["src/transport/"], specs: ["transport", "play"], slow: true },
  { paths: ["src/audio/"], specs: ["audio", "transport", "jam", "licks"], slow: true },
  // Reading files
  { paths: ["src/import/", "src/harness/", "src/session/host/"], specs: IMPORT, slow: true },
  // The session the page-side harnesses share
  { paths: ["test/session/fake.ts"], specs: [...EXPLORE, ...PLAY, ...LIBRARY, "practice", "shell"], sizes: ["fit-explore", "fit-play", "fit-practice", "fit-shell", "sizes"] },
  // Helpers of a few specs; the other helpers in e2e/support serve them all
  { paths: ["e2e/support/controls.ts"], specs: ["controls", "fit-practice", "jam", "licks", "library-bulk"] },
  { paths: ["e2e/support/look.ts"], specs: ["controls", "explore", "fit-practice", "jam", "licks", "library-bulk", "shell"] },
  { paths: ["e2e/support/layout.ts"], specs: ["added-note", "controls", "explore", "fit-play", "fit-shell", "jam", "licks", "library", "parts", "play", "practice", "shell", "sizes"] },
  { paths: ["e2e/support/fit.ts"], specs: ["fit-explore", "fit-play", "fit-practice", "fit-shell", "sizes"] },
  { paths: ["e2e/support/together.ts"], specs: ["explore", "fit-explore", "fit-play", "fit-practice"] },
  { paths: ["e2e/support/hostile.ts"], specs: ["hostile", "library-bulk"], slow: true },
  { paths: ["e2e/support/audio-check.ts", "e2e/support/transport-check.ts"], specs: ["audio", "transport"], slow: true },
  // The session, file by file: each belongs to the screens whose state it holds
  // The drill in Practice is made from the view on its neck (session.ts)
  { paths: session("explore.ts"), specs: [...EXPLORE, "practice", "session"] },
  { paths: session("chart.ts", "sound.ts", "glossary.ts"), specs: [...EXPLORE, "session"] },
  { paths: session("play.ts", "trackChoice.ts"), specs: [...PLAY, "session"] },
  { paths: session("picture.ts", "piece.ts"), specs: [...PLAY, "practice", "session"] },
  { paths: session("practice.ts", "drill.ts", "metronome.ts"), specs: ["practice", "session", "hub"] },
  { paths: session("jam.ts", "jamSong.ts", "jamBallad.ts", "jamRock.ts", "jamSolo.ts", "jamShuffle.ts", "jamFunk.ts"), specs: ["jam", "licks", "session"] },
  { paths: session("riff.ts", "loop.ts", "licks.ts", "lickBook.ts", "technique.ts", "exerciseBook.ts"), specs: ["licks", "jam", "session"] },
  { paths: session("library.ts"), specs: [...LIBRARY, "start", "session"] },
  { paths: session("progression.ts", "make.ts"), specs: ["library", "practice", "session"] },
  { paths: session("shell.ts", "responsive.ts", "keymap.ts"), specs: ["shell", "app", "session"], sizes: ["fit-shell"] },
  { paths: session("tuning.ts"), specs: ["shell", "explore", "session"] },
  { paths: session("toast.ts"), specs: ["shell", "added-note"] },
  { paths: session("keys.ts", "music.ts", "typed.ts", "link.ts"), specs: [...EXPLORE, "practice", "library", "session"] },
  { paths: session("storage/"), specs: ["session", "library", "practice", "start"] },
  // What every screen stands on: core.ts, store.ts, session.ts and the rest
  { paths: ["src/session/"], specs: ["session", ...PLAY, ...LIBRARY, "practice", ...EXPLORE, "shell", "start"] },
  { paths: ["src/app/"], specs: ["app", "start", "shell", "hub", "mount-takeover"] },
  // The engine. Its own unit tests prove the music; these prove the screens still read it.
  { paths: pkg("importers", "score"), specs: IMPORT, slow: true },
  { paths: pkg("pdftab"), specs: ["pdf"] },
  { paths: pkg("audioplan"), specs: ["audio", "transport"], slow: true },
  { paths: pkg("timeline", "lens"), specs: ["transport", "practice", "explore", ...PLAY], slow: true },
  { paths: pkg("fretboard"), specs: [...EXPLORE, "practice"] },
  { paths: pkg("theory"), specs: [...EXPLORE, "practice", "library"] },
  { paths: pkg("generators", "practice"), specs: ["practice"] },
  { paths: pkg("persistence"), specs: ["session", "library", "practice", "start"] },
];

/** Changes no browser spec can see: unit tests, docs, notes, and the session's types (the typecheck reads those). */
const IGNORED = [
  /\.md$/,
  /^test\/.*\.test\.tsx?$/,
  // Helpers of unit tests alone
  /^test\/(session\/rig|transport\/harness|design\/keys)\.ts$/,
  /^\.\.\/\.\.\/packages\/([a-z]+\/test|testkit)\//,
  /^docs\//,
  /^scripts\/e2e-/,
  /^\.\.\/\.\.\/scripts\//,
  /^src\/session\/types\.ts$/,
];

const SPEC_FILE = /^e2e\/([a-z0-9-]+\.spec\.ts)$/;
const BASELINE = /^e2e\/__screenshots__\/([a-z0-9-]+\.spec\.ts)\//;

/** Names in the map that are no spec: a spec was renamed or removed and the map was not. */
export const unknownSpecs = (specs: readonly string[]): string[] => [...new Set(AREAS.flatMap((a) => [...a.specs, ...(a.sizes ?? [])]))].map((n) => `${n}.spec.ts`).filter((n) => !specs.includes(n));

export function specsFor(changed: readonly string[], specs: readonly string[], opts: { sizes: boolean; push?: boolean }): { specs: string[]; all: boolean; slow: boolean; unplaced?: string } {
  const wanted = new Set<string>();
  let slow = false;
  for (const file of changed) {
    const own = SPEC_FILE.exec(file) ?? BASELINE.exec(file);
    if (own?.[1] !== undefined) {
      wanted.add(own[1]);
      continue;
    }
    if (IGNORED.some((re) => re.test(file))) continue;
    const area = AREAS.find((a) => a.paths.some((p) => file.startsWith(p)));
    if (area === undefined) return { specs: [], all: true, slow: false, unplaced: file };
    for (const name of area.specs) wanted.add(`${name}.spec.ts`);
    if (area.slow) slow = true;
    if (opts.sizes || opts.push === true) for (const name of area.sizes ?? []) wanted.add(`${name}.spec.ts`);
  }
  if (opts.push === true && wanted.size > 0) for (const spec of EVERY_PUSH) wanted.add(spec);
  return { specs: [...wanted].filter((s) => specs.includes(s)).sort(), all: false, slow };
}
