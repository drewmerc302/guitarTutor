/**
 * Built-in fixtures for a quick demo. They go through the same worker path as
 * a file the user chooses.
 */

const sources = import.meta.glob<string>("../../../../fixtures/*/source.atex", { query: "?raw", import: "default" });

/** Fixture names offered in the select. */
export const FIXTURE_NAMES = ["blues-12bar-bm", "bend-full", "vibrato", "repeat-endings", "drop-d-capo2"] as const;

/** The alphaTex bytes of a fixture, or `undefined` when there is none of that name. */
export async function loadFixtureBytes(name: string): Promise<Uint8Array | undefined> {
  const load = sources[`../../../../fixtures/${name}/source.atex`];
  if (load === undefined) return undefined;
  return new TextEncoder().encode(await load());
}
