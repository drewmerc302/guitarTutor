import type { Instrument, Score, StrumChar, StrumPattern, TimeSignature, Voicing } from "@gt/contracts";
import { TUNINGS, makeInstrument } from "@gt/fretboard";
import { validate } from "@gt/score";
import { fcParams } from "@gt/testkit";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  STRUM_PATTERNS,
  countLabels,
  hand,
  parsePattern,
  slotTicks,
  strumChanges,
  strumScore,
} from "../../src/strum/index.js";

function mustParse(
  text: string,
  meter: TimeSignature,
  slotsPerBeat: 2 | 3 | 4,
  extra: { swing?: number; tripletHand?: "alternate" | "reset" } = {},
): StrumPattern {
  const r = parsePattern(text, { meter, slotsPerBeat, ...extra });
  if (!r.ok) throw new Error(`parse failed: ${r.reason}`);
  return r.value;
}

function guitar(): Instrument {
  const r = makeInstrument(TUNINGS.standard.tuning, 0, 22);
  if (!r.ok) throw new Error("instrument");
  return r.value;
}

/** C major, x32010: low string first, so frets by string 1..6 are [0, 1, 0, 2, 3, null]. */
const C_OPEN: Voicing = {
  frets: [0, 1, 0, 2, 3, null],
  fingers: [0, 1, 0, 2, 3, null],
  barres: [],
  baseFret: 1,
  toneRoles: [null, null, null, null, null, null],
  omitted: [],
  source: "authored",
  difficulty: 0,
};

function mustScore(p: StrumPattern, v: Voicing, bpm: number, bars: number): Score {
  const r = strumScore(p, v, { instrument: guitar(), bpm, bars });
  if (!r.ok) throw new Error(`strumScore failed: ${r.reason}`);
  return r.value;
}

describe("strum", () => {
  it("ST-1 D.DU.UDU in 4/4 with 2 slots per beat: hand D U D U D U D U, contacts at 0 2 3 5 6 7", () => {
    const p = mustParse("D.DU.UDU", [4, 4], 2);
    const h = hand(p);
    expect(h.slots.map((s) => s.dir)).toEqual(["down", "up", "down", "up", "down", "up", "down", "up"]);
    expect(h.slots.flatMap((s) => (s.contact ? [s.index] : []))).toEqual([0, 2, 3, 5, 6, 7]);
    expect(h.warnings).toEqual([]);
  });

  it("ST-2 swing eighths: the second slot of each beat lands at 2/3 of the beat", () => {
    const p = mustParse("D.DU.UDU", [4, 4], 2, { swing: 66.7 });
    const t = slotTicks(p);
    expect(t.filter((_, i) => i % 2 === 1)).toEqual([640, 1600, 2560, 3520]);
    expect(t.filter((_, i) => i % 2 === 0)).toEqual([0, 960, 1920, 2880]);
  });

  it("ST-3 swing sixteenths: slots land at 0, 1/3, 1/2, 5/6 of the beat", () => {
    const p = mustParse("DUDUDUDUDUDUDUDU", [4, 4], 4, { swing: 66.7 });
    const t = slotTicks(p);
    expect(t.slice(0, 4)).toEqual([0, 320, 480, 800]);
    expect(t.slice(4, 8)).toEqual([960, 1280, 1440, 1760]);
  });

  it("ST-4 count labels: eighths, sixteenths, triplets", () => {
    const e = mustParse("D.DU.UDU", [4, 4], 2);
    expect(countLabels(e).join(" ")).toBe("1 + 2 + 3 + 4 +");
    const s = mustParse("DUDUDUDUDUDUDUDU", [4, 4], 4);
    expect(countLabels(s).slice(0, 4).join(" ")).toBe("1 e + a");
    expect(countLabels(s).slice(4, 8).join(" ")).toBe("2 e + a");
    const t = mustParse("DUDUDUDUDUDU", [4, 4], 3);
    expect(countLabels(t).slice(0, 3).join(" ")).toBe("1 + a");
    expect(countLabels(t).slice(3, 6).join(" ")).toBe("2 + a");
  });

  it("ST-5 triplets with alternate: beat 2 starts with an up swing; reset starts down", () => {
    const alt = mustParse("DUDUDUDUDUDU", [4, 4], 3, { tripletHand: "alternate" });
    const dirs = hand(alt).slots.map((s) => s.dir);
    expect(dirs[0]).toBe("down");
    expect(dirs[3]).toBe("up");
    expect(dirs[6]).toBe("down");
    expect(dirs[9]).toBe("up");
    const rst = mustParse("DUDDUDDUDDUD", [4, 4], 3, { tripletHand: "reset" });
    const rdirs = hand(rst).slots.map((s) => s.dir);
    expect([rdirs[0], rdirs[3], rdirs[6], rdirs[9]]).toEqual(["down", "down", "down", "down"]);
    expect(hand(rst).warnings).toEqual([]);
  });

  it("ST-6 a pattern with U on a down-swing slot produces a warning", () => {
    const p = mustParse("U.DU.UDU", [4, 4], 2);
    const h = hand(p);
    expect(h.warnings).toHaveLength(1);
    expect(h.warnings[0]?.code).toBe("direction-contradicts-pendulum");
    expect(h.warnings[0]?.slot).toBe(0);
    // A warning is not an error: the pattern still parses and renders.
    expect(strumScore(p, C_OPEN, { instrument: guitar(), bpm: 90, bars: 1 }).ok).toBe(true);
  });

  it("ST-7 strumScore for a down strum on x32010 emits strings 5 to 1 in order, 15 to 25 ms apart at 90 bpm", () => {
    const p = mustParse("D.......", [4, 4], 2);
    const score = mustScore(p, C_OPEN, 90, 1);
    const beat = score.tracks[0]?.bars[0]?.voices[0]?.[0];
    expect(beat?.notes.map((n) => n.string)).toEqual([5, 4, 3, 2, 1]);
    expect(beat?.strum?.dir).toBe("down");
    const spread = beat?.strum?.spread ?? 0;
    const gapMs = (spread / 4) * (60000 / (90 * 960));
    expect(gapMs).toBeGreaterThanOrEqual(15);
    expect(gapMs).toBeLessThanOrEqual(25);
    expect(validate(score).filter((i) => i.severity === "error")).toEqual([]);
  });

  it("ST-7 upstrokes use fewer strings, highest first", () => {
    const p = mustParse(".U......", [4, 4], 2);
    const score = mustScore(p, C_OPEN, 90, 1);
    const beat = score.tracks[0]?.bars[0]?.voices[0]?.find((b) => !b.rest);
    expect(beat?.strum?.dir).toBe("up");
    expect(beat?.notes.map((n) => n.string)).toEqual([1, 2, 3]);
  });

  it("ST-8 6/8 pattern at tempo 60 (dotted quarter) has six slots per bar", () => {
    const p = mustParse("D.DU.U", [6, 8], 3);
    expect(slotTicks(p)).toEqual([0, 480, 960, 1440, 1920, 2400]);
    expect(hand(p).slots).toHaveLength(6);
    expect(countLabels(p).join(" ")).toBe("1 + a 2 + a");
    // 60 dotted quarters per minute is 90 quarter notes per minute.
    const score = mustScore(p, C_OPEN, 90, 2);
    expect(score.masterBars).toHaveLength(2);
    expect(validate(score).filter((i) => i.severity === "error")).toEqual([]);
  });

  it("parse failures are typed", () => {
    const o = { meter: [4, 4] as TimeSignature, slotsPerBeat: 2 as const };
    const empty = parsePattern("  ", o);
    expect(!empty.ok && empty.reason).toBe("empty-pattern");
    const bad = parsePattern("D.DU.UDQ", o);
    expect(!bad.ok && bad.reason).toBe("unknown-symbol");
    const wrong = parsePattern("D.DU", o);
    expect(!wrong.ok && wrong.reason).toBe("wrong-slot-count");
  });

  it("parse accepts several bars separated by | and keeps them in order", () => {
    const p = mustParse("D.D.D.D. | D.DU.UDU", [4, 4], 2);
    expect(p.bars).toEqual(["D.D.D.D.", "D.DU.UDU"]);
    expect(slotTicks(p)).toHaveLength(16);
    expect(slotTicks(p)[8]).toBe(3840);
  });

  it("every bundled pattern parses; only flagged ones warn; there are about 30", () => {
    expect(STRUM_PATTERNS.length).toBeGreaterThanOrEqual(28);
    expect(Object.isFrozen(STRUM_PATTERNS)).toBe(true);
    const ids = new Set(STRUM_PATTERNS.map((p) => p.id));
    expect(ids.size).toBe(STRUM_PATTERNS.length);
    for (const preset of STRUM_PATTERNS) {
      const r = parsePattern(preset.text, {
        meter: preset.meter,
        slotsPerBeat: preset.slotsPerBeat,
        swing: preset.swing,
        tripletHand: preset.tripletHand,
      });
      expect(r.ok, preset.id).toBe(true);
      if (!r.ok) continue;
      expect(hand(r.value).warnings.length > 0, preset.id).toBe(preset.warns);
      expect(strumScore(r.value, C_OPEN, { instrument: guitar(), bpm: 80, bars: 2 }).ok, preset.id).toBe(true);
    }
    const levels = STRUM_PATTERNS.map((p) => p.level);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
  });

  it("property: hand contact slots equal the non-dot characters and strumScore validates", () => {
    const chars: StrumChar[] = ["D", "U", "d", "u", "x", "p", "b", "s", "."];
    const shape = fc.constantFrom<{ meter: TimeSignature; spb: 2 | 3 | 4; slots: number }>(
      { meter: [4, 4], spb: 2, slots: 8 },
      { meter: [4, 4], spb: 3, slots: 12 },
      { meter: [4, 4], spb: 4, slots: 16 },
      { meter: [3, 4], spb: 2, slots: 6 },
      { meter: [6, 8], spb: 3, slots: 6 },
    );
    fc.assert(
      fc.property(
        shape,
        fc.constantFrom<"alternate" | "reset">("alternate", "reset"),
        fc.integer({ min: 50, max: 75 }),
        fc.integer({ min: 1, max: 2 }),
        fc.array(fc.integer({ min: 0, max: 8 }), { minLength: 16, maxLength: 16 }),
        fc.integer({ min: 40, max: 200 }),
        ({ meter, spb, slots }, tripletHand, swing, nBars, picks, bpm) => {
          const bars = Array.from({ length: nBars }, (_, b) =>
            Array.from({ length: slots }, (_, j) => chars[picks[(b * 5 + j) % 16] ?? 0] ?? ".").join(""),
          );
          const parsed = parsePattern(bars.join("|"), { meter, slotsPerBeat: spb, swing, tripletHand });
          expect(parsed.ok).toBe(true);
          if (!parsed.ok) return;
          const h = hand(parsed.value);
          const text = bars.join("");
          expect(h.slots.map((s) => s.contact)).toEqual([...text].map((c) => c !== "."));
          const score = strumScore(parsed.value, C_OPEN, { instrument: guitar(), bpm, bars: 3 });
          expect(score.ok).toBe(true);
          if (!score.ok) return;
          expect(validate(score.value).filter((i) => i.severity === "error")).toEqual([]);
        },
      ),
      fcParams,
    );
  });
});

describe("WP-27 gate fixes", () => {
  it("caps bars at 1000", () => {
    const p = mustParse("DUDUDUDU", [4, 4], 2);
    const opts = { instrument: guitar(), bpm: 90 };
    expect(strumScore(p, C_OPEN, { ...opts, bars: 1000 }).ok).toBe(true);
    const r = strumScore(p, C_OPEN, { ...opts, bars: 1001 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("invalid-pattern");
  });

  it("rejects unsupported meter and slotsPerBeat at runtime", () => {
    const bad: [string, TimeSignature, number][] = [
      ["DUDUD", [4, 4], 5],
      ["DUDUDUDU", [4, 0] as unknown as TimeSignature, 2],
      ["DUDUDUDU", [4, 3] as unknown as TimeSignature, 2],
      ["DU", [0, 4], 2],
      ["DU", [33, 4], 2],
      ["DU", [2.5, 4], 2],
    ];
    for (const [text, meter, spb] of bad) {
      const r = parsePattern(text, { meter, slotsPerBeat: spb as 2 });
      expect(r.ok, `${meter} ${spb}`).toBe(false);
      if (!r.ok) expect(r.reason).toBe("wrong-slot-count");
    }
  });

  it("parsed patterns never make countLabels or slotTicks throw", () => {
    const p = mustParse("DUDUDUDU", [4, 4], 2);
    expect(() => countLabels(p)).not.toThrow();
    expect(slotTicks(p).every(Number.isFinite)).toBe(true);
  });
});

describe("strumChanges", () => {
  const instrument = { tuning: [64, 59, 55, 50, 45, 40], capo: 0, frets: 22 };
  const shape = (frets: (number | null)[]): Voicing => ({ frets, fingers: frets.map(() => null), barres: [], baseFret: 1, toneRoles: [], omitted: [], source: "generated", difficulty: 0 });
  const em = shape([0, 0, 0, 2, 2, 0]);
  const am = shape([0, 1, 2, 2, 0, null]);
  const parsed = parsePattern("D.......", { meter: [4, 4], slotsPerBeat: 2 });
  const pattern = parsed.ok ? parsed.value : undefined;

  it("lets a chord begin inside a bar, with a strum of its own where the pattern has none, and fills the last bar", () => {
    if (pattern === undefined) throw new Error("no pattern");
    const r = strumChanges(pattern, [{ voicing: em, ticks: 1920 }, { voicing: am, ticks: 3840 }], { instrument, bpm: 90 });
    if (!r.ok) throw new Error(r.reason);
    const bars = r.value.tracks[0]?.bars ?? [];
    expect(bars).toHaveLength(2);
    const strings = bars.map((bar) => (bar.voices[0] ?? []).filter((b) => b.notes.length > 0).map((b) => b.notes.length));
    // Six strings of E minor, then five of A minor on beat 3 and again where the pattern strums.
    expect(strings).toEqual([[6, 5], [5]]);
  });

  it("leaves the beats before the first chord silent, and refuses lengths that are none", () => {
    if (pattern === undefined) throw new Error("no pattern");
    const r = strumChanges(pattern, [{ voicing: em, ticks: 1920 }], { instrument, bpm: 90, lead: 1920 });
    expect(r.ok && r.value.tracks[0]?.bars[0]?.voices[0]?.[0]?.notes).toEqual([]);
    expect(strumChanges(pattern, [{ voicing: em, ticks: 0 }], { instrument, bpm: 90 }).ok).toBe(false);
    expect(strumChanges(pattern, [], { instrument, bpm: 90 }).ok).toBe(false);
  });
});
