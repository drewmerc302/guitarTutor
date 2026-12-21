import { describe, expect, test } from "vitest";
import type {
  ActiveMarker,
  FretboardFrame,
  Handedness,
  MarkerSettings,
  MarkerVM,
  NeckVM,
  Orientation,
  StringVM,
} from "@gt/contracts";
import { makeInstrument } from "@gt/fretboard";
import { markerVMs, neckVM, stringVMs, type MarkerContext } from "../src/index.js";
import { EPS, frameOf, hasDecimal, prepare } from "./helpers.js";

const piece = prepare("bend-full");
const ctx: MarkerContext = { key: piece.key, instrument: piece.timeline.instrument };
const across: MarkerSettings = { depiction: "across", labels: "degree", colorBy: "role" };
const along: MarkerSettings = { depiction: "along", labels: "degree", colorBy: "role" };

function neckFor(frame: FretboardFrame, orientation: Orientation = "horizontal", handedness: Handedness = "right"): NeckVM {
  return neckVM({ instrument: piece.timeline.instrument, viewport: frame.camera, orientation, handedness });
}

function build(frame: FretboardFrame, settings: MarkerSettings = across, neck: NeckVM = neckFor(frame)): MarkerVM[] {
  return markerVMs(frame, neck, settings, ctx);
}

function kindOf(markers: MarkerVM[], kind: MarkerVM["kind"]): MarkerVM {
  const m = markers.find((x) => x.kind === kind);
  if (m === undefined) throw new Error(`no ${kind} marker`);
  return m;
}

/** The frame of the held full bend on string 3 (pitch offset 2.0). */
const held = frameOf(piece, 3360);

/** The held frame with the active marker replaced. */
function withActive(frame: FretboardFrame, patch: (a: ActiveMarker) => ActiveMarker): FretboardFrame {
  return { ...frame, active: frame.active.map(patch) };
}

function spacing(neck: NeckVM): number {
  const a = neck.stringLines[0]?.line.from;
  const b = neck.stringLines[1]?.line.from;
  if (a === undefined || b === undefined) throw new Error("no strings");
  return Math.hypot(b.x - a.x, b.y - a.y);
}

describe("bend depiction", () => {
  test("VM-3 a full bend on string 3 in across mode displaces the marker by 1.0 string spacing toward string 4", () => {
    const neck = neckFor(held);
    const markers = build(held, across, neck);
    const active = kindOf(markers, "active");
    expect(active.string).toBe(3);
    expect(active.fret).toBe(9);
    expect(active.displacement.across).toBeCloseTo(1.0, 9);
    expect(active.displacement.along).toBeCloseTo(0, 9);
    const s3 = neck.stringLines.find((s) => s.string === 3)?.line.from;
    const s4 = neck.stringLines.find((s) => s.string === 4)?.line.from;
    expect(s3).toBeDefined();
    expect(s4).toBeDefined();
    // Resting on string 3, final position one spacing toward string 4.
    expect(Math.abs(active.rest.y - (s3?.y as number))).toBeLessThan(EPS);
    expect(Math.abs(active.at.y - (s4?.y as number))).toBeLessThan(EPS);
    expect(Math.abs(active.at.x - active.rest.x)).toBeLessThan(EPS);
    expect(Math.abs(active.at.y - active.rest.y - spacing(neck))).toBeLessThan(EPS);
    // The origin ring stays put and the ghost marks the target fret on the same string.
    const origin = kindOf(markers, "bend-origin");
    expect(origin.shape).toBe("ring");
    expect(origin.at).toEqual(active.rest);
    const ghost = kindOf(markers, "bend-ghost");
    expect(ghost.string).toBe(3);
    expect(ghost.fret).toBe(11);
    expect(ghost.label).toBe("5");
  });

  test("VM-3 across clamps at 1.5 spacings, honours the neighbour cap, and flips direction after string 3", () => {
    const huge = withActive(held, (a) => ({ ...a, pitchOffset: 4 }));
    expect(kindOf(build(huge), "active").displacement.across).toBeCloseTo(1.5, 9);
    const capped = withActive(held, (a) =>
      a.bend === undefined ? a : { ...a, bend: { ...a.bend, deflectionCap: 0.5 } },
    );
    expect(kindOf(build(capped), "active").displacement.across).toBeCloseTo(0.5, 9);
    const low = withActive(held, (a) => ({ ...a, string: 5, eventId: "1920/5" }));
    expect(kindOf(build(low), "active").displacement.across).toBeCloseTo(-1.0, 9);
  });

  test("CR-P2-1 acrossPerSemitone tunes the across deflection, keeps the 1.5 clamp, and falls back to 0.5 when absent or invalid", () => {
    const at = (settings: MarkerSettings, frame: FretboardFrame = held) => kindOf(build(frame, settings), "active").displacement.across;
    const half = withActive(held, (a) => ({ ...a, pitchOffset: 1 }));
    expect(at({ ...across, acrossPerSemitone: 0.25 })).toBeCloseTo(0.5, 9);
    expect(at({ ...across, acrossPerSemitone: 0.6 })).toBeCloseTo(1.2, 9);
    expect(at({ ...across, acrossPerSemitone: 0.6 }, half)).toBeCloseTo(0.6, 9);
    // The clamp still binds: 2 semitones at 1.0 per semitone would be 2.0.
    expect(at({ ...across, acrossPerSemitone: 1.0 })).toBeCloseTo(1.5, 9);
    // Absent, zero, negative, non-finite or above the clamp: the 0.5 default.
    for (const bad of [undefined, 0, -0.5, Number.NaN, Number.POSITIVE_INFINITY, 1.6]) {
      expect(at({ ...across, acrossPerSemitone: bad })).toBeCloseTo(1.0, 9);
    }
    // `along` ignores it.
    expect(kindOf(build(held, { ...along, acrossPerSemitone: 0.25 }), "active").displacement.along).toBeCloseTo(2.0, 9);
    // The drawn string follows the marker.
    const neck = neckFor(held);
    const tuned = { ...across, acrossPerSemitone: 0.25 };
    const marker = kindOf(build(held, tuned, neck), "active");
    const s3 = stringVMs(held, neck, tuned).find((s) => s.string === 3);
    expect(s3?.deflection).toEqual(marker.at);
  });

  test("CR-P2-2 an active marker reached by hammer, pull or slide carries its link origin; others carry none", () => {
    const cases: [string, number, "hammer" | "pull" | "slide"][] = [
      ["hammer-pull", 720, "hammer"],
      ["tap", 720, "pull"],
      ["slide-legato", 720, "slide"],
    ];
    for (const [name, tick, via] of cases) {
      const p = prepare(name);
      const frame = frameOf(p, tick);
      const neck = neckVM({ instrument: p.timeline.instrument, viewport: frame.camera, orientation: "horizontal", handedness: "right" });
      const markers = markerVMs(frame, neck, across, { key: p.key, instrument: p.timeline.instrument });
      const linked = frame.active.filter((a) => a.linkFrom !== undefined);
      expect(linked.length, name).toBeGreaterThan(0);
      for (const a of frame.active) {
        const vm = markers.find((m) => m.kind === "active" && m.eventId === a.eventId);
        expect(vm, `${name} ${a.eventId}`).toBeDefined();
        if (a.linkFrom === undefined) {
          expect(vm?.link).toBeUndefined();
          continue;
        }
        expect(vm?.link?.via).toBe(via);
        // The origin is where a context marker at that string and fret would rest.
        const other = markerVMs({ ...frame, active: [{ ...a, eventId: "99999/9", fret: a.linkFrom.fret, string: a.linkFrom.string, pitchOffset: 0, bend: undefined, vibrato: undefined, slide: undefined, linkFrom: undefined }] }, neck, across, { key: p.key, instrument: p.timeline.instrument }).find((m) => m.eventId === "99999/9");
        expect(vm?.link?.from).toEqual(other?.rest);
      }
    }
    // A plain picked note has no link.
    expect(build(held).find((m) => m.kind === "active")?.link).toBeUndefined();
  });

  test("a non-finite pitchOffset is treated as 0 in both depictions", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const frame = withActive(held, (a) => ({ ...a, pitchOffset: bad }));
      for (const settings of [across, along]) {
        const active = kindOf(build(frame, settings), "active");
        expect(active.displacement).toEqual({ along: 0, across: 0 });
        expect(Number.isFinite(active.at.x) && Number.isFinite(active.at.y)).toBe(true);
        expect(active.at).toEqual(active.rest);
      }
    }
  });

  test("a full bend on a seven-string neck pushes string 3 toward 4 and string 5 toward 4", () => {
    const r = makeInstrument([64, 59, 55, 50, 45, 40, 35], 0, 24);
    if (!r.ok) throw new Error(r.reason);
    const neck7 = neckVM({ instrument: r.value, viewport: held.camera, orientation: "horizontal", handedness: "right" });
    const run = (string: number) =>
      kindOf(markerVMs(withActive(held, (a) => ({ ...a, string })), neck7, across, ctx), "active");
    const s3 = run(3);
    const s5 = run(5);
    expect(s3.displacement.across).toBeCloseTo(1.0, 9);
    expect(s5.displacement.across).toBeCloseTo(-1.0, 9);
    const y = (n: number) => neck7.stringLines.find((s) => s.string === n)?.line.from.y as number;
    expect(Math.abs(s3.at.y - y(4))).toBeLessThan(EPS);
    expect(Math.abs(s5.at.y - y(4))).toBeLessThan(EPS);
  });

  test("VM-4 the same bend in along mode displaces it by two fret spaces toward the bridge", () => {
    const neck = neckFor(held);
    const active = kindOf(build(held, along, neck), "active");
    expect(active.displacement.along).toBeCloseTo(2.0, 9);
    expect(active.displacement.across).toBeCloseTo(0, 9);
    const wires = new Map(neck.fretWires.map((w) => [w.fret, w.line.from.x]));
    const space = (wires.get(6) as number) - (wires.get(5) as number);
    // The camera window is short, so spacing is uniform: two fret spaces is two widths.
    expect(Math.abs(active.at.x - active.rest.x - 2 * space)).toBeLessThan(EPS);
    expect(Math.abs(active.at.y - active.rest.y)).toBeLessThan(EPS);
  });

  test("VM-4 slides travel along the string from the slide's start fret", () => {
    const slid = withActive(held, (a) => ({
      ...a,
      bend: undefined,
      pitchOffset: 0,
      slide: { fromFret: 7, toFret: 9, t: 0.5 },
    }));
    const active = kindOf(build(slid), "active");
    // The marker rests at fret 9; halfway from fret 7 to fret 9 it is one fret low.
    expect(active.displacement.along).toBeCloseTo(-1, 9);
  });
});

describe("labels", () => {
  test("VM-5 a sounding open string is not named like the pattern's own marker under it", () => {
    const capo = prepare("drop-d-capo2");
    const frame = frameOf(capo, 4800);
    const neck = neckVM({ instrument: capo.timeline.instrument, viewport: frame.camera, orientation: "horizontal", handedness: "right" });
    const markers = markerVMs(frame, neck, across, { key: capo.key, instrument: capo.timeline.instrument });
    const names = markers.map((m) => m.a11yLabel);
    expect(new Set(names).size).toBe(names.length);
    const active = markers.filter((m) => m.kind === "active");
    expect(active.length).toBeGreaterThan(0);
    for (const m of active) expect(m.a11yLabel).toMatch(/, open, .*, sounding$/);
  });

  test("VM-5 a11yLabel reads 'E, string 3, fret 9, fourth of B minor, ring finger' and has no decimal numbers", () => {
    const markers = build(held);
    expect(kindOf(markers, "active").a11yLabel).toBe("E, string 3, fret 9, fourth of B minor, ring finger");
    for (const m of markers) {
      expect(m.a11yLabel.length).toBeGreaterThan(0);
      expect(hasDecimal(m.a11yLabel)).toBe(false);
      if (m.label !== null) expect(hasDecimal(m.label)).toBe(false);
    }
  });

  test("VM-9 a suppressed context marker yields no label", () => {
    expect(held.suppressed).toContainEqual({ string: 4, fret: 9 });
    const markers = build(held);
    const hidden = markers.find((m) => m.kind === "context" && m.string === 4 && m.fret === 9);
    expect(hidden).toBeDefined();
    expect(hidden?.label).toBeNull();
    // Its spoken description is still there.
    expect(hidden?.a11yLabel.length).toBeGreaterThan(0);
    // A context marker that is not suppressed keeps its degree label.
    const shown = markers.find((m) => m.kind === "context" && m.string === 4 && m.fret === 7);
    expect(shown?.label).toBe("b7");
    // Before the bend nothing is suppressed, so the same marker is labelled.
    const before = build(frameOf(piece, 1440));
    expect(before.find((m) => m.kind === "context" && m.string === 4 && m.fret === 9)?.label).toBe("1");
  });

  test("VM-9 label collisions: the active marker's label wins over the context marker under it", () => {
    const frame = frameOf(piece, 1440);
    const markers = build(frame);
    const active = markers.find((m) => m.kind === "active");
    expect(active).toBeDefined();
    const under = markers.find((m) => m.kind === "context" && m.string === active?.string && m.fret === active?.fret);
    expect(under?.label).toBeNull();
    expect(active?.label).not.toBeNull();
  });

  test("label modes: note, finger and none", () => {
    const note = build(held, { ...across, labels: "note" });
    expect(kindOf(note, "active").label).toBe("E");
    const finger = build(held, { ...across, labels: "finger" });
    expect(kindOf(finger, "active").label).toBe("3");
    const none = build(held, { ...across, labels: "none" });
    expect(none.every((m) => m.label === null)).toBe(true);
  });

  test("a bending marker is labelled with the degree of its sounding pitch", () => {
    const rising = frameOf(piece, 2400);
    expect(kindOf(build(rising), "active").label).toBe("b5");
  });

  test("a trill shows the tr badge", () => {
    const trilled = withActive(held, (a) => ({ ...a, trill: true }));
    expect(kindOf(build(trilled), "active").badge).toBe("tr");
    expect(kindOf(build(held), "active").badge).toBeUndefined();
  });

  test("colour keys follow the setting", () => {
    expect(kindOf(build(held), "active").colorKey.startsWith("role:")).toBe(true);
    expect(kindOf(build(held, { ...across, colorBy: "finger" }), "active").colorKey).toBe("finger:3");
  });
});

describe("structure", () => {
  test("z orders active over upcoming over visiting over context, and keys are unique", () => {
    const markers = build(frameOf(piece, 2400));
    const z = (k: MarkerVM["kind"]): number => kindOf(markers, k).z;
    expect(z("active")).toBeGreaterThan(z("upcoming"));
    expect(z("upcoming")).toBeGreaterThan(z("context"));
    expect(new Set(markers.map((m) => m.key)).size).toBe(markers.length);
  });

  test("orientation and handedness transform marker positions like the neck", () => {
    const base = build(held, across, neckFor(held));
    const left = build(held, across, neckFor(held, "horizontal", "left"));
    const vertical = build(held, across, neckFor(held, "vertical", "right"));
    base.forEach((m, i) => {
      expect((left[i] as MarkerVM).rest.x).toBeCloseTo(1 - m.rest.x, 9);
      expect((left[i] as MarkerVM).rest.y).toBeCloseTo(m.rest.y, 9);
      expect((vertical[i] as MarkerVM).rest.x).toBeCloseTo(1 - m.rest.y, 9);
      expect((vertical[i] as MarkerVM).rest.y).toBeCloseTo(m.rest.x, 9);
    });
  });

  test("outputs are deep-frozen and inputs are not mutated", () => {
    const before = JSON.stringify([held, neckFor(held)]);
    const markers = build(held);
    const strings = stringVMs(held, neckFor(held), across);
    expect(JSON.stringify([held, neckFor(held)])).toBe(before);
    const frozen = (v: unknown): boolean =>
      typeof v !== "object" || v === null || (Object.isFrozen(v) && Object.values(v).every(frozen));
    expect(frozen(markers)).toBe(true);
    expect(frozen(strings)).toBe(true);
  });

  test("stringVMs deflects the bent string toward the marker", () => {
    const neck = neckFor(held);
    const strings: StringVM[] = stringVMs(held, neck, across);
    expect(strings.map((s) => s.string)).toEqual([1, 2, 3, 4, 5, 6]);
    const bent = strings.find((s) => s.string === 3);
    const active = kindOf(build(held, across, neck), "active");
    expect(bent?.deflection).toEqual(active.at);
    expect(strings.filter((s) => s.deflection !== undefined)).toHaveLength(1);
    // Along-mode bends move the marker, not the string.
    expect(stringVMs(held, neck, along).every((s) => s.deflection === undefined)).toBe(true);
  });
});
