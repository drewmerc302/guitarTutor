import { expect, test, type Page } from "@playwright/test";

/**
 * The transport runtime on a real AudioContext in headless Chromium (WP-42).
 * The runtime runs in the page (e2e/support/transport-check.ts, loaded through
 * the Vite dev server); this file only calls it and asserts.
 */

type Support = typeof import("./support/transport-check");
type Check = { [K in keyof Support]: Support[K] extends (...args: never[]) => Promise<unknown> ? K : never }[keyof Support];

const SUPPORT = "/e2e/support/transport-check.ts";

/**
 * Calls an exported check of the support module inside the page. The first
 * load through the Vite dev server may reload the page once it discovers the
 * engine dependencies; retry then.
 */
async function call<K extends Check>(page: Page, name: K, ...args: Parameters<Support[K]>): Promise<Awaited<ReturnType<Support[K]>>> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result: unknown = await page.evaluate(
        async ({ url, fn, params }) => {
          const m = (await import(/* @vite-ignore */ url)) as Record<string, (...a: unknown[]) => Promise<unknown>>;
          const f = m[fn];
          if (f === undefined) throw new Error(`transport-check has no export ${fn}`);
          return f(...params);
        },
        { url: SUPPORT, fn: name as string, params: args as unknown[] },
      );
      return result as Awaited<ReturnType<Support[K]>>;
    } catch (error) {
      const retryable = /Execution context was destroyed|Target page, context or browser has been closed/.test(String(error));
      if (!retryable || attempt >= 4) throw error;
      await page.waitForLoadState("load").catch(() => undefined);
      await page.goto("/#/harness").catch(() => undefined);
    }
  }
}

/**
 * Upper bound of the per-frame tick delta's standard deviation relative to its
 * mean over 2 s of steady play (headless Chromium, 60 Hz). A raw
 * `currentTime`, which steps once per audio callback, measures far above it.
 */
const SMOOTHNESS_BOUND = 0.01;

const FIXTURES = ["bend-full", "blues-12bar-bm"] as const;
const SPEEDS = [1, 0.5] as const;

test.describe("transport runtime", { tag: "@slow" }, () => {
  test.describe.configure({ timeout: 90_000 });

  test.beforeEach(async ({ page }) => {
    await page.goto("/#/harness");
  });

  for (const fixture of FIXTURES) {
    for (const speed of SPEEDS) {
      test(`published frame ticks track positionAt(state, visualTime) and advance at the tempo map rate times speed: ${fixture} at speed ${speed}`, async ({ page }) => {
        const r = await call(page, "trackingReport", fixture, speed, 2);
        console.log(
          `tracking ${fixture} x${speed}: ${r.frames} frames over ${r.seconds.toFixed(2)} s, advanced ${r.advanced.toFixed(0)} ticks, expected ${r.expected.toFixed(0)} (one frame ${r.frameTicks.toFixed(1)}), max |tick - positionAt| ${r.maxTickError.toExponential(2)}`,
        );
        expect(r.seconds).toBeGreaterThanOrEqual(1.5);
        expect(r.frames).toBeGreaterThan(40);
        expect(r.maxTickError).toBeLessThan(1e-6);
        expect(Math.abs(r.advanced - r.expected)).toBeLessThanOrEqual(r.frameTicks);
      });
    }
  }

  for (const fixture of FIXTURES) {
    for (const speed of SPEEDS) {
      test(`audio and visual agree: every scheduled guitar event of ${fixture} at speed ${speed} is heard when the transport position equals its tick, within 5 ms`, async ({ page }) => {
        const r = await call(page, "agreementReport", fixture, speed, 40);
        console.log(`agreement ${fixture} x${speed}: ${r.events} events, max error ${r.maxErrorMs.toFixed(4)} ms (latency ${r.latencyMs.toFixed(1)} ms, offset ${r.offsetMs} ms)`);
        expect(r.events).toBeGreaterThanOrEqual(3);
        expect(r.maxErrorMs).toBeLessThanOrEqual(5);
      });
    }
  }

  test("loop over two bars of blues-12bar-bm: published ticks wrap from B to A at least twice and no scheduled event crosses B", async ({ page }) => {
    test.setTimeout(120_000);
    const r = await call(page, "loopReport", "blues-12bar-bm", 2, 3);
    console.log(`loop: ${r.wraps} wraps, ticks ${r.minTick.toFixed(0)}..${r.maxTick.toFixed(0)} in [${r.loop.a}, ${r.loop.b}), ${r.events} events, ${r.crossings} crossings, a note planned ${r.maxRepeats} times`);
    expect(r.wraps).toBeGreaterThanOrEqual(2);
    expect(r.minTick).toBeGreaterThanOrEqual(r.loop.a);
    expect(r.maxTick).toBeLessThanOrEqual(r.loop.b);
    expect(r.crossings).toBe(0);
    expect(r.maxRepeats).toBeGreaterThanOrEqual(3);
  });

  test("step mode on blues-12bar-bm: each step publishes a frame whose active markers are the next group's notes and schedules only that group's events", async ({ page }) => {
    const rows = await call(page, "stepReport", "blues-12bar-bm", 4);
    expect(rows.length).toBe(4);
    rows.forEach((row, i) => {
      console.log(`step ${i + 1}: group ${row.group} tick ${row.tick} active ${row.activeIds.join(",")} scheduled ${row.scheduledIds.join(",")}`);
      expect(row.group).toBe(i + 1);
      expect(row.activeIds).toEqual(row.groupIds);
      expect(row.scheduledIds).toEqual(row.groupIds);
      expect(row.scheduledVoices).toEqual(["guitar"]);
      expect(row.scheduleCalls).toBe(1);
    });
  });

  for (const fixture of FIXTURES) {
    test(`a latency offset of +100 ms shifts the published tick back by 100 ms of ticks at the same context time: ${fixture}`, async ({ page }) => {
      const r = await call(page, "offsetShiftReport", fixture);
      console.log(`offset: diff at 0 ms ${r.zeroDiffTicks.toFixed(4)} ticks, at +100 ms ${r.shiftedDiffTicks.toFixed(2)} ticks (100 ms = ${r.expectedShiftTicks.toFixed(2)})`);
      expect(Math.abs(r.zeroDiffTicks)).toBeLessThan(1e-6);
      expect(Math.abs(r.shiftedDiffTicks - r.expectedShiftTicks)).toBeLessThan(0.5);
    });
  }

  for (const fixture of FIXTURES) {
    test(`fps over 2 s of play is above 30 and the audio-to-visual offset readout is finite: ${fixture}`, async ({ page }) => {
      const r = await call(page, "performanceReport", fixture, 2);
      console.log(`performance ${fixture}: fps ${r.fps.toFixed(1)}, offset readout ${r.offsetMs.toFixed(2)} ms, ${r.published} snapshots, latency estimate ${r.latencyMs.toFixed(1)} ms, getOutputTimestamp ${r.hasOutputTimestamp}`);
      expect(r.fps).toBeGreaterThan(30);
      expect(Number.isFinite(r.offsetMs)).toBe(true);
    });
  }

  test("pause stops scheduling (no new schedule calls while paused) and seek replans from the target: blues-12bar-bm", async ({ page }) => {
    const r = await call(page, "pauseSeekReport", "blues-12bar-bm", 6);
    console.log(`pause/seek: ${r.scheduleCallsAtPause} schedule calls at pause, ${r.scheduleCallsAfterPause} after 0.7 s paused; after seek the first tick is ${r.firstTickAfterSeek} (target ${r.target})`);
    expect(r.scheduleCallsAtPause).toBeGreaterThan(0);
    expect(r.scheduleCallsAfterPause).toBe(r.scheduleCallsAtPause);
    expect(r.cancelAfterAtPause).toBe(true);
    expect(r.pausedTickHeld).toBe(true);
    expect(r.eventsAfterSeek).toBeGreaterThan(0);
    expect(r.firstTickAfterSeek).toBeGreaterThanOrEqual(r.target);
    expect(r.publishedAfterSeek).toBeGreaterThanOrEqual(r.target);
  });

  for (const offsetMs of [0, 100]) {
    for (const action of ["setSpeed", "pause", "setLoop"] as const) {
      test(`no jump in position: the tick published right after ${action} equals positionAt(old state, visualTime) within one frame, real latency and offset ${offsetMs} ms: blues-12bar-bm`, async ({ page }) => {
        const r = await call(page, "continuityReport", "blues-12bar-bm", offsetMs, action);
        console.log(
          `continuity ${action} U=${offsetMs} ms (L=${r.latencyMs.toFixed(1)} ms): jump ${r.jumpTicks.toExponential(2)} ticks (one frame ${r.frameTicks.toFixed(1)}), the new state alone would be ${r.newStateAheadTicks.toFixed(1)} ticks ahead, steps ${r.minStepTicks.toFixed(2)}..${r.maxStepTicks.toFixed(2)} over ${r.frames} frames`,
        );
        expect(r.jumpTicks).toBeLessThanOrEqual(r.frameTicks);
        // Without the held state the picture would have jumped by latency plus offset of motion. The size depends on the
        // device's latency estimate (21 ms or 173 ms seen in headless Chromium), so the check scales with it rather than
        // using a fixed number of frames (ledger J48). frameTicks is one 1/60 s frame of motion.
        const expectedAheadTicks = ((r.latencyMs + offsetMs) * r.frameTicks) / (1000 / 60);
        expect(r.newStateAheadTicks).toBeGreaterThan(expectedAheadTicks * 0.5);
        // The steps after the call are logged, not asserted: they follow the browser's own frame cadence and audio clock,
        // which a loaded host disturbs (the deterministic frame-by-frame check is the unit test).
      });
    }
  }

  test("smooth visual clock: the per-frame tick delta over 2 s of steady play has a small relative standard deviation: blues-12bar-bm", async ({ page }) => {
    const r = await call(page, "smoothnessReport", "blues-12bar-bm", 2);
    console.log(
      `smoothness: ${r.frames} frames (${r.irregularFrames} irregular rAF intervals left out, median ${r.frameMs.toFixed(2)} ms), delta mean ${r.meanTicks.toFixed(3)} ticks, std ${r.stdTicks.toFixed(3)} ticks (${(r.relativeStd * 100).toFixed(2)} % of the mean), min ${r.minTicks.toFixed(2)}, max ${r.maxTicks.toFixed(2)}`,
    );
    expect(r.frames).toBeGreaterThan(80);
    expect(r.irregularFrames).toBeLessThan(r.frames / 4);
    expect(r.relativeStd).toBeLessThan(SMOOTHNESS_BOUND);
  });

  test("calibration: taps injected through tapAt at +120 ms give 120 ms within 5 ms, flash on each click, and the setting is unchanged", async ({ page }) => {
    const r = await call(page, "calibrationReport", 120, 150);
    console.log(
      `calibration: ${r.clicks} clicks, ${r.flashes} flashes, injected ${r.injectedMs} ms, measured ${r.offsetMs.toFixed(2)} ms, latency estimate ${r.latencyMs.toFixed(1)} ms, suggested ${r.suggestedOffsetMs?.toFixed(2)} ms`,
    );
    expect(r.clicks).toBeGreaterThanOrEqual(6);
    expect(r.ok).toBe(true);
    expect(Math.abs(r.offsetMs - r.injectedMs)).toBeLessThanOrEqual(5);
    expect(r.flashes).toBeGreaterThanOrEqual(r.clicks);
    expect(r.settingAfter).toBe(r.settingBefore);
    expect(r.suggestedOffsetMs).toBeDefined();
  });

  for (const bars of [1, 2] as const) {
    test(`count-in of ${bars} bar${bars === 1 ? "" : "s"}: the clicks sound before tick 0, one a beat, at the times positionAt gives: blues-12bar-bm`, async ({ page }) => {
      const r = await call(page, "countInReport", "blues-12bar-bm", bars);
      console.log(`count-in ${bars}: ${r.clicks} clicks, ticks ${r.ticks.map((t) => t.toFixed(0)).join(",")}, max error ${r.maxErrorMs.toFixed(4)} ms, last click ${r.lastClickBeforeTickZeroMs.toFixed(1)} ms from tick 0`);
      expect(r.clicks).toBe(bars * 4);
      expect(r.maxErrorMs).toBeLessThanOrEqual(1);
      expect(r.lastClickBeforeTickZeroMs).toBeLessThan(0);
      expect(r.levels.filter((_, i) => i % 4 === 0).every((l) => l === "accent")).toBe(true);
      expect(r.firstGuitarAfterTickZero).toBe(true);
      expect(r.ticks.every((t) => t < 0)).toBe(true);
    });
  }

  test("hidden page (emulated: document.visibilityState override plus a visibilitychange event through browserRuntimeDeps): plans 2 s ahead at once, one intact stream, listener removed on dispose: blues-12bar-bm", async ({ page }) => {
    const r = await call(page, "hiddenReport", "blues-12bar-bm");
    console.log(`hidden: ahead ${r.aheadVisibleSeconds.toFixed(3)} s visible, ${r.aheadHiddenSeconds.toFixed(3)} s right after hiding, ${r.events} guitar events, ${r.scheduleCallsAfterDispose} calls after dispose`);
    // The last guitar note handed over: at most the visible lookahead ahead before, most of the 2 s once hidden.
    expect(r.aheadVisibleSeconds).toBeLessThan(0.2);
    expect(r.aheadHiddenSeconds).toBeGreaterThan(1);
    expect(r.streamIntact).toBe(true);
    expect(r.scheduleCallsAfterDispose).toBe(0);
  });
});
