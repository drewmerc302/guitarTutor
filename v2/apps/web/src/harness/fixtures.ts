/**
 * Built-in fixtures for a quick demo. They go through the same worker path as
 * a file the user chooses.
 */

// Only the five offered fixtures are bundled (keep the braces in step with FIXTURE_NAMES): the other
// fixtures of v2/fixtures are test data and are not shipped with the page.
const sources = import.meta.glob<string>("../../../../fixtures/{blues-12bar-bm,bend-full,vibrato,repeat-endings,drop-d-capo2}/source.atex", {
  query: "?raw",
  import: "default",
});

/** Fixture names offered in the select. */
export const FIXTURE_NAMES = ["blues-12bar-bm", "bend-full", "vibrato", "repeat-endings", "drop-d-capo2"] as const;

/** The alphaTex bytes of a fixture, or `undefined` when there is none of that name. Rejects when the module cannot be loaded. */
export async function loadFixtureBytes(name: string): Promise<Uint8Array | undefined> {
  const load = sources[`../../../../fixtures/${name}/source.atex`];
  if (load === undefined) return undefined;
  return new TextEncoder().encode(await load());
}
