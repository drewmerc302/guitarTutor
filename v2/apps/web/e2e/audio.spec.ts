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

test.describe("audio sink", { tag: "@slow" }, () => {
  test.describe.configure({ timeout: 180_000 });

  test.beforeEach(async ({ page }) => {
    await page.goto("/#/harness");
  });

  test.afterAll(() => {
    if (pitchTable.length > 0) {
      console.log(`\nBend pitch error vs frameAt pitchOffset (semitones, 10 ms frames)\n${pitchTable.join("\n")}\n`);
    }
  });

  test("balance: each end is one side alone, no other track cuts my string, and closing the hat ends an open one", async ({ page }) => {
    const r = await call(page, "balanceReport");
    expect(r.loudest).toBeGreaterThan(0.05);
    expect(r.onlyMine).toBeLessThan(1e-4);
    expect(r.onlyBand).toBeLessThan(1e-3);
    expect(r.openHat).toBeGreaterThan(0);
    expect(r.closedOn).toBeLessThan(r.openHat / 100);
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

  test("a note that comes again is another take of it, and the amp gives it a room to end in", async ({ page }) => {
    const r = await call(page, "takesReport");
    console.log(`takes: ${JSON.stringify(r)}`);
    expect(r.source).toBe("samples");
    // Three takes go round: the second and third are other recordings, the fourth is the first again.
    expect(r.dry.apart[0]).toBeGreaterThan(0.1);
    expect(r.dry.apart[1]).toBeGreaterThan(0.1);
    expect(r.dry.apart[2]).toBeLessThan(0.01);
    expect(r.dry.after).toBeLessThan(0.001);
    expect(r.amp.after).toBeGreaterThan(0.01);
    expect(Math.max(r.dry.peak, r.amp.peak)).toBeLessThan(1);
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
      expect(Number.isFinite(r.meanAbs), "mean error is finite").toBe(true);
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
    expect(Number.isFinite(r.meanAbs), "mean error is finite").toBe(true);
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

  test("palm mute: each palm-muted note of palm-mute has under half the energy above 2 kHz of the same note unmuted, and dies away sooner", async ({
    page,
  }) => {
    const r = await call(page, "palmReport", "palm-mute");
    console.log(
      `palm-mute: ${r.rows.map((x) => `${x.eventId} hf ${x.ratio.toFixed(3)} late ${(x.lateMuted / x.lateOpen).toFixed(3)}`).join(", ")}`,
    );
    expect(r.rows.length).toBe(8);
    for (const x of r.rows) {
      expect(x.open, `${x.eventId} unmuted has energy above 2 kHz`).toBeGreaterThan(0);
      expect(x.muted / x.open, `${x.eventId} muted over open energy above 2 kHz`).toBeLessThan(0.5);
      expect(x.lateOpen, `${x.eventId} unmuted still sounds after 150 ms`).toBeGreaterThan(0);
      expect(x.lateMuted, `${x.eventId} late energy (after 150 ms), muted below open`).toBeLessThan(x.lateOpen);
    }
  });

  test("stopAll: silences a sounding note, one scheduled for later and one stopped at a future time, and leaves notes scheduled afterwards alone", async ({
    page,
  }) => {
    const r = await call(page, "stopAllReport");
    console.log(`stopAll: ${JSON.stringify(r)}`);
    expect(r.errors).toEqual([]);
    expect(r.midNote.before, "sounds before the stop").toBeGreaterThan(0.02);
    expect(r.midNote.after, "silent after stopAll() mid-note").toBeLessThan(1e-4);
    expect(r.atFutureTime.before).toBeGreaterThan(0.02);
    expect(r.atFutureTime.after, "silent after stopAll(0.5)").toBeLessThan(1e-4);
    expect(r.beforeStart.cancelledNote, "a note stopped before it started never sounds").toBeLessThan(1e-4);
    expect(r.beforeStart.noteScheduledAfterStopAll, "a note scheduled after stopAll still sounds").toBeGreaterThan(0.02);
  });

  test("cancelAfter: a note that started earlier plays on untouched, later notes are silent", async ({ page }) => {
    const r = await call(page, "cancelAfterReport");
    console.log(`cancelAfter: ${JSON.stringify(r)}`);
    expect(r.errors).toEqual([]);
    expect(r.e0Peak, "the earlier note keeps sounding").toBeGreaterThan(0.02);
    expect(r.diffFromE0Alone, "nothing but the earlier note is left").toBeLessThan(0.001);
    expect(r.controlDiffFromE0Alone, "without the cancel the later note is audible").toBeGreaterThan(0.05);
    expect(r.lateWindowPeak, "a note after the cancel point is silent").toBeLessThan(1e-4);
  });

  test("setGain: scales later sound by the gain, clamps above 1, and the initial gain option is clamped", async ({ page }) => {
    const r = await call(page, "gainReport");
    console.log(`gain: ${JSON.stringify(r)}`);
    expect(r.errors).toEqual([]);
    expect(r.beforeRatio, "unchanged before the gain change").toBeCloseTo(1, 2);
    expect(r.afterRatio, "0.25 after").toBeCloseTo(0.25, 2);
    expect(r.aboveOneRatio, "setGain(5) is clamped to 1").toBeCloseTo(1, 2);
    expect(r.nanAfter, "setGain(NaN) is silence").toBeLessThan(1e-4);
    expect(r.plainPeak).toBeGreaterThan(0.02);
    expect(r.initialGainFivePeak, "createSink gain 5 is clamped to unity").toBeLessThanOrEqual(r.plainPeak * 1.0001);
  });

  test("same-string cut: a new note on a string silences the previous one, also at an equal start time, and other strings are not cut", async ({
    page,
  }) => {
    const r = await call(page, "sameStringReport");
    console.log(`same-string: ${JSON.stringify(r)}`);
    expect(r.errors).toEqual([]);
    expect(r.laterStart, "later start: only the new note after the cut").toBeLessThan(0.05);
    expect(r.laterStartControlOtherString, "other string: the old note rings on").toBeGreaterThan(0.3);
    expect(r.equalStart, "equal start: only the second note sounds").toBeLessThan(0.05);
    expect(r.equalStartControlOtherString, "equal start on other strings: both sound").toBeGreaterThan(0.3);
  });

  test("voices: drums, bass, comping and harmonic notes each render sound at their pitch and level", async ({ page }) => {
    const r = await call(page, "voicesReport");
    console.log(`voices: ${JSON.stringify(r)}`);
    expect(r.errors).toEqual([]);
    for (const [name, x] of [
      ["kick", r.kick],
      ["snare", r.snare],
      ["hat", r.hat],
    ] as const) {
      expect(x.after, `${name} sounds`).toBeGreaterThan(0.02);
      expect(x.before, `${name} is silent before its time`).toBeLessThan(1e-4);
    }
    expect(r.kickVelocityRatio, "velocity 0.5 kick is half as loud").toBeCloseTo(0.5, 1);
    expect(r.bass.peak).toBeGreaterThan(0.02);
    expect(Math.abs(r.bass.pitchError), "bass pitch in semitones off").toBeLessThan(0.3);
    expect(r.bass.highShare, "the bass is lowpassed").toBeLessThan(r.bass.guitarHighShare);
    expect(r.comping.peak).toBeGreaterThan(0.02);
    expect(Math.abs(r.comping.pitchError), "comping pitch in semitones off").toBeLessThan(0.3);
    // At 0.6 of its level, from the soft recordings: a little under or over that by peak.
    expect(r.comping.levelVsGuitar, "comping sits under the guitar").toBeGreaterThan(0.4);
    expect(r.comping.levelVsGuitar, "comping sits under the guitar").toBeLessThan(0.7);
    expect(r.harmonic.peak).toBeGreaterThan(0.02);
    expect(r.harmonic.peak, "a harmonic stays within unity").toBeLessThanOrEqual(1);
    expect(Math.abs(r.harmonic.pitchError), "harmonic pitch in semitones off").toBeLessThan(0.3);
  });

  test("levels: velocity above 1 and a harmonic never exceed unity", async ({ page }) => {
    const r = await call(page, "levelReport");
    console.log(`levels: ${JSON.stringify(r)}`);
    expect(r.unity).toBeGreaterThan(0.02);
    expect(r.velocity5, "velocity 5 is clamped to 1").toBeCloseTo(r.unity, 4);
    expect(r.harmonic).toBeLessThanOrEqual(1);
    expect(r.harmonicVelocity5).toBeLessThanOrEqual(1);
  });

  test("limiter: the shuffle groove with the blues lead on top, at full master gain, peaks below 0 dBFS", async ({ page }) => {
    const r = await call(page, "denseReport");
    console.log(`dense: ${JSON.stringify(r)}`);
    expect(r.source).toBe("samples");
    expect(r.voices).toEqual(["bass", "comping", "drum", "guitar"]);
    expect(r.finite).toBe(true);
    expect(r.atFullScale, "samples at or over full scale").toBe(0);
    expect(r.peak).toBeLessThan(1);
    // The band's toms and cymbals go with its drums, not with the other tracks of a song.
    expect(r.fills).toBeGreaterThan(3);
    expect(r.fillsOn).toBeGreaterThan(0.1);
    expect(r.fillsOff).toBeLessThan(0.001);
  });

  for (const style of ["ballad", "rock", "shuffle", "funk"] as const) test(`jam: the full band in a ${style} is under full scale on both sides, every player is in it, and nobody plays when all are off`, async ({ page }) => {
    const r = await call(page, "jamReport", style);
    console.log(`jam, ${style}: ${JSON.stringify(r.all)}`);
    console.log(`jam, ${style}, with a solo: ${JSON.stringify(r.withSolo)}`);
    for (const side of r.withSolo) expect(side.bent).toBeLessThan(0.002);
    for (const side of [...r.all, ...r.withSolo]) {
      expect(side.finite).toBe(true);
      expect(side.peak).toBeLessThan(1);
    }
    for (const side of r.all) {
      // The limiter is for the odd peak: a band that leans on it sounds crushed.
      expect(side.bent).toBeLessThan(0.001);
      expect(side.rms).toBeGreaterThan(0.05);
    }
    const [left, right] = r.all.map((s) => s.rms) as [number, number];
    expect(Math.abs(20 * Math.log10(left / right))).toBeLessThan(2);
    for (const [player, sides] of Object.entries(r.alone)) expect(Math.max(...sides.map((s) => s.rms)), player).toBeGreaterThan(0.01);
    for (const side of r.nobody) expect(side.peak).toBeLessThan(1e-4);
  });

  test("hostile events: NaN, Infinity, velocity 5 and MIDI 1e9 in any numeric field neither throw nor abort the rest of the batch", async ({
    page,
  }) => {
    const { rows, batch } = await call(page, "hostileReport");
    expect(rows.length).toBeGreaterThan(80);
    // Every row is checked and the problems listed together, so a failure shows the whole damage.
    const problems: string[] = [];
    for (const r of [...rows, batch]) {
      if (r.errors.length > 0) problems.push(`${r.label}: schedule threw ${r.errors[0]}`);
      if (!(r.goodPeak > 0.02)) problems.push(`${r.label}: the good event after it is silent (peak ${r.goodPeak})`);
      if (!r.finite) problems.push(`${r.label}: rendered samples are not finite`);
      // The one-batch row sums every valid (clamped) event at once, so only single events are held to unity.
      if (r !== batch && !(r.peak <= 1.0001)) problems.push(`${r.label}: output peak ${r.peak} exceeds unity`);
      if (r.invalid && r.nodes !== 0) problems.push(`${r.label}: an invalid event built ${r.nodes} nodes before being dropped`);
    }
    expect(problems).toEqual([]);
  });

  test("automation points: out-of-order points sound like the sorted ones", async ({ page }) => {
    const r = await call(page, "unsortedPointsReport");
    console.log(`unsorted points: ${JSON.stringify(r)}`);
    expect(r.sortedPeak).toBeGreaterThan(0.02);
    expect(r.shuffledDiff).toBeLessThan(0.001);
    expect(r.earlyShuffledDiff, "the point at time 0 wins over an earlier one however they are ordered").toBeLessThan(0.001);
  });

  test("late events: one that started more than 20 ms ago is skipped, a slightly late or upcoming one plays", async ({ page }) => {
    const r = await call(page, "lateEventReport");
    console.log(`late events: ${JSON.stringify(r)}`);
    expect(r.maxLateSeconds).toBe(0.02);
    expect(r.late100ms.errors).toEqual([]);
    expect(r.late100ms.peak, "100 ms late: not re-attacked").toBeLessThan(1e-4);
    expect(r.late10ms.peak, "10 ms late: still plays").toBeGreaterThan(0.02);
    expect(r.upcoming.peak, "upcoming: plays").toBeGreaterThan(0.02);
  });

  test("duration clamp: a note of a million seconds is cut off 30 s after it starts", async ({ page }) => {
    const r = await call(page, "durationClampReport");
    console.log(`duration clamp: ${JSON.stringify(r)}`);
    expect(r.errors).toEqual([]);
    expect(r.maxNoteSeconds).toBe(30);
    expect(r.peak).toBeGreaterThan(0.02);
    expect(r.stops).toBeGreaterThan(0);
    expect(r.latestStop, "no source runs past start + 30 s + release").toBeLessThanOrEqual(r.start + r.maxNoteSeconds + r.releaseSeconds + 0.01);
  });

  test("onended: every node of a finished, cut or cancelled voice is disconnected", async ({ page }) => {
    const r = await call(page, "disconnectReport");
    console.log(`disconnect: ${JSON.stringify(r)}`);
    expect(r.errors).toEqual([]);
    expect(r.played.nodes).toBeGreaterThan(20);
    expect(r.played.notDisconnected).toBe(0);
    expect(r.cancelled.nodes).toBeGreaterThan(0);
    expect(r.cancelled.notDisconnected).toBe(0);
  });

  test("fallback: with sample loading forced to fail, bend-full's pitch follows frameAt on synthesized buffers", async ({ page }) => {
    const r = await call(page, "bendReport", "bend-full", { failLoading: true });
    pitchTable.push(row(r));
    console.log(row(r), r.worst === undefined ? "" : `worst ${JSON.stringify(r.worst)}`);
    expect(r.source).toBe("synth");
    expect(r.events).toBe(1);
    expect(r.frames).toBeGreaterThan(10);
    expect(r.undetected).toBe(0);
    expect(Number.isFinite(r.meanAbs), "mean error is finite").toBe(true);
    expect(r.maxAbs).toBeLessThanOrEqual(PITCH_TOLERANCE);
  });
});
