import { expect, test, type Page } from "@playwright/test";

/**
 * The web audio sink rendered offline in headless Chromium (WP-41). The
 * analysis runs in the page (e2e/support/audio-check.ts, loaded through the
 * Vite dev server); this file only calls it and asserts.
 */

type Support = typeof import("./support/audio-check");
type Check = { [K in keyof Support]: Support[K] extends (...args: never[]) => Promise<unknown> ? K : never }[keyof Support];

const SUPPORT = "/e2e/support/audio-check.ts";

/** Calls an exported check of the support module inside the page. */
async function call<K extends Check>(page: Page, name: K, ...args: Parameters<Support[K]>): Promise<Awaited<ReturnType<Support[K]>>> {
  const result: unknown = await page.evaluate(
    async ({ url, fn, params }) => {
      const m = (await import(/* @vite-ignore */ url)) as Record<string, (...a: unknown[]) => Promise<unknown>>;
      const f = m[fn];
      if (f === undefined) throw new Error(`audio-check has no export ${fn}`);
      return f(...params);
    },
    { url: SUPPORT, fn: name as string, params: args as unknown[] },
  );
  return result as Awaited<ReturnType<Support[K]>>;
}

/** Pitch tolerance in semitones (see the brief: 0.15 semitone at every analysis frame). */
const PITCH_TOLERANCE = 0.15;

const pitchTable: string[] = [];
const row = (r: { fixture: string; speed: number; source: string; events: number; frames: number; maxAbs: number; meanAbs: number }): string =>
  `${r.fixture.padEnd(18)} speed ${r.speed.toFixed(2)}  ${r.source.padEnd(7)}  events ${String(r.events).padStart(2)}  frames ${String(r.frames).padStart(4)}  max ${r.maxAbs.toFixed(4)}  mean ${r.meanAbs.toFixed(4)}`;

test.describe("audio sink", () => {
  test.describe.configure({ timeout: 180_000 });

  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test.afterAll(() => {
    if (pitchTable.length > 0) {
      console.log(`\nBend pitch error vs frameAt pitchOffset (semitones, 10 ms frames)\n${pitchTable.join("\n")}\n`);
    }
  });

  for (const fixture of ["tempo-change", "eighth-triplets", "repeat-endings"]) {
    test(`onsets: every guitar event of ${fixture} starts within 10 ms of a detected onset, with no extra onsets`, async ({ page }) => {
      const r = await call(page, "onsetReport", fixture);
      console.log(`onsets ${fixture}: ${r.matched}/${r.expected} matched, ${r.detected} detected, max error ${r.maxErrorMs} ms`);
      expect(r.source).toBe("samples");
      expect(r.expected).toBeGreaterThan(3);
      expect(r.missing, "planned starts with no onset").toEqual([]);
      expect(r.extra, "onsets with no planned start").toEqual([]);
      expect(r.matched).toBe(r.expected);
      expect(r.maxErrorMs).toBeLessThanOrEqual(10);
    });
  }

  test("onsets: the notes of each strum in strum-chord start 20 ms apart in strum order", async ({ page }) => {
    const r = await call(page, "strumReport", "strum-chord");
    console.log(`strum-chord: ${r.rows.map((x) => `${x.eventId} ${x.dir}#${x.index} at ${x.onsetMs} ms`).join(", ")}`);
    expect(r.spreadMs).toBe(20);
    expect(r.rows.length).toBe(12);
    expect(new Set(r.rows.map((x) => x.dir))).toEqual(new Set(["down", "up"]));
    for (const x of r.rows) {
      expect(x.expectedMs).toBeCloseTo(x.index * 20, 6);
      expect(Math.abs(x.onsetMs - x.expectedMs), `${x.eventId} (${x.dir} #${x.index})`).toBeLessThanOrEqual(2);
    }
  });

  test("onsets: the click track of tempo-change has its onsets on the beats, accent louder than normal", async ({ page }) => {
    const r = await call(page, "clickReport", "tempo-change");
    console.log(`clicks tempo-change: ${r.matched}/${r.expected} beats matched, max error ${r.maxErrorMs} ms`);
    expect(r.expected).toBe(8);
    expect(r.missing).toEqual([]);
    expect(r.extra).toEqual([]);
    expect(r.maxErrorMs).toBeLessThanOrEqual(10);
    expect(r.accentPeak).toBeGreaterThan(r.normalPeak);
    expect(r.normalPeak).toBeGreaterThan(0);
  });

  const bendFixtures = [
    "bend-full",
    "bend-half",
    "bend-release",
    "bend-release-pull",
    "bend-tied",
    "prebend-release",
    "double-stop-bend",
    "unison-bend",
    "blues-12bar-bm",
  ];
  for (const fixture of bendFixtures) {
    test(`bend pitch: every bent note of ${fixture} follows frameAt's pitchOffset within 0.15 semitone`, async ({ page }) => {
      const r = await call(page, "bendReport", fixture, {});
      pitchTable.push(row(r));
      console.log(row(r), r.worst === undefined ? "" : `worst ${JSON.stringify(r.worst)}`);
      expect(r.source).toBe("samples");
      expect(r.events).toBeGreaterThan(0);
      expect(r.frames).toBeGreaterThan(10 * r.events);
      expect(r.undetected).toBe(0);
      expect(r.maxAbs).toBeLessThanOrEqual(PITCH_TOLERANCE);
    });
  }

  test("bend pitch at speed 0.5: bend-full's curve is unchanged as a function of tick", async ({ page }) => {
    const r = await call(page, "bendReport", "bend-full", { speed: 0.5 });
    const normal = await call(page, "bendReport", "bend-full", {});
    pitchTable.push(row(r));
    console.log(row(r), r.worst === undefined ? "" : `worst ${JSON.stringify(r.worst)}`);
    expect(r.source).toBe("samples");
    expect(r.events).toBe(1);
    // Times doubled: twice the analysis frames of speed 1.
    expect(r.frames).toBeGreaterThan(1.8 * normal.frames);
    expect(r.undetected).toBe(0);
    expect(r.maxAbs).toBeLessThanOrEqual(PITCH_TOLERANCE);
  });

  test("vibrato: each vibrato note of vibrato oscillates upward only at the planned rate and depth", async ({ page }) => {
    const r = await call(page, "vibratoReport", "vibrato");
    for (const x of r.rows) {
      console.log(
        `vibrato ${x.eventId}: rate ${x.detectedRate.toFixed(2)} Hz (planned ${x.plannedRate}), peak ${x.peak.toFixed(3)} st (planned ${x.plannedDepth}), min ${x.min.toFixed(3)} st, ${x.frames} frames`,
      );
    }
    expect(r.rows.length).toBe(2);
    expect(new Set(r.rows.map((x) => x.plannedDepth))).toEqual(new Set([0.4, 0.7]));
    for (const x of r.rows) {
      expect(x.undetected).toBe(0);
      expect(x.frames).toBeGreaterThan(20);
      expect(Math.abs(x.detectedRate - x.plannedRate), `${x.eventId} rate`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(x.peak - x.plannedDepth), `${x.eventId} peak deviation`).toBeLessThanOrEqual(PITCH_TOLERANCE);
      expect(x.min, `${x.eventId} never goes below the note`).toBeGreaterThanOrEqual(-0.1);
    }
  });

  test("dead note: each dead note of dead-note sounds for at most 60 ms", async ({ page }) => {
    const r = await call(page, "deadReport", "dead-note");
    console.log(`dead-note: ${r.rows.map((x) => `${x.eventId} ${x.soundMs} ms`).join(", ")}`);
    expect(r.rows.length).toBe(3);
    for (const x of r.rows) {
      expect(x.peak, `${x.eventId} is audible`).toBeGreaterThan(0.01);
      expect(x.soundMs, x.eventId).toBeLessThanOrEqual(60);
    }
  });

  test("palm mute: each palm-muted note of palm-mute has less energy above 2 kHz than the same note unmuted", async ({ page }) => {
    const r = await call(page, "palmReport", "palm-mute");
    console.log(`palm-mute: ${r.rows.map((x) => `${x.eventId} ${x.ratio.toFixed(3)}`).join(", ")}`);
    expect(r.rows.length).toBe(8);
    for (const x of r.rows) {
      expect(x.open, `${x.eventId} unmuted has energy above 2 kHz`).toBeGreaterThan(0);
      expect(x.muted, x.eventId).toBeLessThan(x.open);
    }
  });

  test("fallback: with sample loading forced to fail, bend-full's pitch follows frameAt on synthesized buffers", async ({ page }) => {
    const r = await call(page, "bendReport", "bend-full", { failLoading: true });
    pitchTable.push(row(r));
    console.log(row(r), r.worst === undefined ? "" : `worst ${JSON.stringify(r.worst)}`);
    expect(r.source).toBe("synth");
    expect(r.events).toBe(1);
    expect(r.frames).toBeGreaterThan(10);
    expect(r.undetected).toBe(0);
    expect(r.maxAbs).toBeLessThanOrEqual(PITCH_TOLERANCE);
  });
});
