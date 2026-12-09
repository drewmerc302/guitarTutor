import { afterEach, beforeEach, vi } from "vitest";
import type { MockInstance } from "vitest";
import * as alphaTab from "@coderline/alphatab";
import type { ImportResult, ImportedScore, Note, Score, Track } from "@gt/contracts";
import { loadFixture } from "@gt/testkit";
import { importScore } from "../src/index.js";

/** UTF-8 bytes of a text. */
export function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** Bytes of a fixture's `source.atex`. */
export function fixtureBytes(name: string): Uint8Array {
  return bytesOf(loadFixture(name).source);
}

/** Unwraps a successful import or throws with the failure code. */
export function expectOk(result: ImportResult): ImportedScore {
  if (!result.ok) throw new Error(`import failed: ${result.reason} ${result.message ?? ""}`);
  return result.value;
}

/** Imports alphaTex text and unwraps the result. */
export function importTex(text: string, filename = "test.atex"): ImportedScore {
  return expectOk(importScore(bytesOf(text), { filename }));
}

/** Imports a fixture by name and unwraps the result. */
export function importFixture(name: string): ImportedScore {
  return expectOk(importScore(fixtureBytes(name), { filename: `${name}.atex` }));
}

/** Every note of a track in bar, voice and beat order. */
export function trackNotes(track: Track): Note[] {
  return track.bars.flatMap((bar) => bar.voices.flatMap((voice) => voice.flatMap((beat) => beat.notes)));
}

/** First track of a score, failing loudly when there is none. */
export function firstTrack(score: Score): Track {
  const track = score.tracks[0];
  if (track === undefined) throw new Error("score has no tracks");
  return track;
}

/** GP7 (`.gp`) bytes of a fixture, written by alphaTab's own exporter. */
export function fixtureGp7(name: string): Uint8Array {
  const settings = new alphaTab.Settings();
  const model = alphaTab.importer.ScoreLoader.loadAlphaTex(loadFixture(name).source, settings);
  return new alphaTab.exporter.Gp7Exporter().export(model, settings);
}

const CONSOLE_METHODS = ["log", "info", "warn", "error", "debug", "trace"] as const;

/**
 * Replaces every console method with a silent spy for the duration of each test in the
 * calling file; `consoleCalls()` counts how many times any of them was called.
 */
export function spyOnConsole(): () => number {
  let spies: MockInstance[] = [];
  beforeEach(() => {
    spies = CONSOLE_METHODS.map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
  });
  afterEach(() => {
    for (const s of spies) s.mockRestore();
    spies = [];
  });
  return () => spies.reduce((sum, s) => sum + s.mock.calls.length, 0);
}
