import { describe, expect, it } from "vitest";
import { createCore } from "../../src/session/core";
import { createTuner } from "../../src/session/tuner";
import type { MicrophoneHost, SessionDeps } from "../../src/session/deps";
import { stillDeps } from "./fake";

/** A tuner whose clock and microphone are in the hands of the test. */
function tuner(microphone?: () => Promise<MicrophoneHost | "insecure" | "refused" | "none">) {
  let now = 0;
  const timers = new Map<number, { fn: () => void; at: number }>();
  let count = 0;
  let tones = 0;
  const deps = {
    ...stillDeps(),
    audio: () => ({ resume: () => undefined, runtime: { clock: { now: () => now / 1000 }, sink: { schedule: () => void tones++, stopAll: () => undefined } } }) as unknown as ReturnType<SessionDeps["audio"]>,
    clock: { epochMs: () => 0, utcOffsetMinutes: () => 0, perfNow: () => now },
    setTimeout: (fn: () => void, ms: number) => (timers.set(++count, { fn, at: now + ms }), count),
    clearTimeout: (id: unknown) => void timers.delete(id as number),
    ...(microphone === undefined ? {} : { microphone }),
  };
  const made = createTuner(createCore(deps), () => undefined);
  return {
    ...made,
    /** How many times a tone was plucked. */
    tones: () => tones,
    /** So many looks at the microphone. */
    looks(n: number) {
      for (let i = 0; i < n; i++) {
        now += 60;
        for (const [id, t] of [...timers]) {
          if (t.at > now) continue;
          timers.delete(id);
          t.fn();
        }
      }
    },
  };
}

describe("the tuner", () => {
  it("finds the string that is heard, says which way it is off, and ticks it once it is in tune", async () => {
    let hz: number | null = null;
    let closed = false;
    const t = tuner(() => Promise.resolve({ hear: () => hz, close: () => void (closed = true) }));
    expect(t.getState().strings.map((s) => s.note).join("")).toBe("EADGBE");
    await t.commands.listen();
    expect(t.getState()).toMatchObject({ mic: "on", at: null, cents: null });
    hz = 110 * 2 ** (-30 / 1200);
    t.looks(8);
    expect(t.getState()).toMatchObject({ at: 5, cents: -30, says: "low" });
    hz = 110 * 2 ** (20 / 1200);
    t.looks(8);
    expect(t.getState()).toMatchObject({ at: 5, cents: 20, says: "high" });
    hz = 110;
    t.looks(8);
    expect(t.getState()).toMatchObject({ at: 5, cents: 0, says: "in" });
    expect(t.getState().strings.filter((s) => s.tuned).map((s) => s.string)).toEqual([5]);
    // The needle stays a moment after the note, then goes.
    hz = null;
    t.looks(10);
    expect(t.getState().cents).toBe(0);
    t.looks(30);
    expect(t.getState()).toMatchObject({ at: 5, cents: null });
    t.commands.stop();
    expect(closed).toBe(true);
    expect(t.getState()).toMatchObject({ mic: "off", at: null });
  });

  it("says why it cannot listen, and lets go of a microphone that comes after it was closed", async () => {
    for (const why of ["insecure", "refused", "none"] as const) {
      const t = tuner(() => Promise.resolve(why));
      await t.commands.listen();
      expect(t.getState().mic).toBe(why);
    }
    let closed = false;
    const late = tuner(() => Promise.resolve({ hear: () => null, close: () => void (closed = true) }));
    const asked = late.commands.listen();
    late.commands.stop();
    await asked;
    expect(closed).toBe(true);
    expect(late.getState().mic).toBe("off");
  });

  it("plays a tone again and again without a microphone, until the same string is pressed or it starts to listen", async () => {
    let asked = 0;
    let hz: number | null = null;
    const t = tuner(() => (asked++, Promise.resolve({ hear: () => hz, close: () => undefined })));
    t.commands.play(5);
    expect(t.getState()).toMatchObject({ mic: "off", sounding: 5, at: 5 });
    // Five seconds on, it still sounds.
    t.looks(84);
    expect(t.getState().sounding).toBe(5);
    expect(t.tones()).toBe(4);
    t.commands.play(4);
    expect(t.getState().sounding).toBe(4);
    t.commands.play(4);
    expect(t.getState()).toMatchObject({ sounding: null, at: null });
    expect(asked).toBe(0);
    t.commands.play(6);
    await t.commands.listen();
    expect(t.getState()).toMatchObject({ mic: "on", sounding: null });
    // One that listens waits for the tone to stop, and does not take it for the guitar.
    hz = 110;
    t.commands.play(5);
    t.looks(20);
    expect(t.getState()).toMatchObject({ mic: "on", sounding: 5, cents: null });
    t.commands.play(5);
    t.looks(20);
    expect(t.getState()).toMatchObject({ sounding: null, at: 5, says: "in" });
  });
});

