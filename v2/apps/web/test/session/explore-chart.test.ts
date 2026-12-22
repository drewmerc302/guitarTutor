import type { ChordQualityId, GuitarAudioEvent } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import { must, sessionRig } from "./rig";

const A = { letter: "A", accidental: 0 } as const;
const B_FLAT = { letter: "B", accidental: -1 } as const;

type Rig = Awaited<ReturnType<typeof sessionRig>>;

/** The chord lens on A, shown as a chart. */
async function charted(): Promise<Rig> {
  const rig = await sessionRig();
  must(rig.session.explore.commands.setLens({ type: "chord", root: A, quality: "maj" }));
  rig.session.explore.commands.setChordView("chart");
  return rig;
}

const symbols = (rig: Rig): string[] => rig.session.explore.getState().chart.map((c) => c.symbol);

/** The lowest fretted fret of a diagram: where on the neck the shape lies. */
const lowest = (d: { baseFret: number; dots: { row: number }[]; barres: { row: number }[] }): number =>
  d.baseFret + Math.min(...d.dots.map((x) => x.row), ...d.barres.map((b) => b.row)) - 1;

describe("explore: the chord chart", () => {
  it("is off until it is asked for, and only the chord lens has one", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    expect(session.explore.getState().chordView).toBe("neck");
    expect(session.explore.getState().chart).toEqual([]);
    commands.setChordView("chart");
    // The scale lens has no chart: the view is the neck, and nothing is worked out.
    expect(session.explore.getState().chordView).toBe("neck");
    expect(session.explore.getState().chart).toEqual([]);
    must(commands.setLens({ type: "chord", root: A, quality: "maj" }));
    expect(session.explore.getState().chordView).toBe("chart");
    expect(session.explore.getState().chart.length).toBeGreaterThan(20);
    commands.setChordView("neck");
    expect(session.explore.getState().chordView).toBe("neck");
    expect(session.explore.getState().chart).toEqual([]);
    commands.setChordView("chart");
    must(commands.setLens({ type: "arpeggio", root: A, quality: "m7" }));
    expect(session.explore.getState().chordView).toBe("neck");
    expect(session.explore.getState().chart).toEqual([]);
  });

  it("lists the chords of one root in a guitarist's order, the usual eleven first, the seven of the root row at the head", async () => {
    const rig = await charted();
    const all = symbols(rig);
    expect(all.slice(0, 11)).toEqual(["A", "Am", "A7", "Am7", "Amaj7", "Asus4", "Adim", "A6", "Am6", "Asus2", "Aaug"]);
    // The rest follows, each chord once.
    expect(new Set(all).size).toBe(all.length);
    expect(all).toContain("A9");
    expect(all).toContain("Am7b5");
    const entries = rig.session.explore.getState().chart;
    expect(entries[0]?.words).toBe("A major");
    expect(entries[1]?.words).toBe("A minor");
    expect(entries[3]?.words).toBe("A minor 7");
    expect(entries.every((c) => c.shapes.length > 0 && c.shapes.every((s) => s.diagram.name === c.symbol))).toBe(true);
  });

  it("gives each chord its shapes in neck order, the open shape first", async () => {
    const rig = await charted();
    const [major, minor] = rig.session.explore.getState().chart;
    for (const entry of [major, minor]) {
      const keys = (entry?.shapes ?? []).map((s) => lowest(s.diagram));
      expect(keys).toEqual([...keys].sort((a, b) => a - b));
      expect(entry?.shapes.length).toBeGreaterThan(2);
    }
    const first = major?.shapes[0]?.diagram;
    expect(first?.baseFret).toBe(1);
    expect(first?.open.length).toBeGreaterThan(0);
    // Each shape says its place in the list the neck view steps through.
    const places = (major?.shapes ?? []).map((s) => s.place);
    expect([...places].sort((a, b) => a - b)).toEqual(places.map((_, i) => i));
  });

  it("follows the key note, and the root that was chosen", async () => {
    const { session } = await sessionRig();
    must(session.explore.commands.setLens({ type: "chord", quality: "m" }));
    session.explore.commands.setChordView("chart");
    session.explore.commands.setKey(B_FLAT, "ionian");
    expect(session.explore.getState().chart.slice(0, 3).map((c) => c.symbol)).toEqual(["Bb", "Bbm", "Bb7"]);
    expect(session.explore.getState().chart[0]?.words).toBe("Bb major");
    session.explore.commands.setKey({ letter: "F", accidental: 1 }, "ionian");
    expect(session.explore.getState().chart[1]?.symbol).toBe("F#m");
    // A root that was picked on the dial stays where the key goes.
    must(session.explore.commands.setLens({ type: "chord", root: A, quality: "m" }));
    expect(session.explore.getState().chart[1]?.symbol).toBe("Am");
  });

  it("marks the shape that is on the neck", async () => {
    const rig = await charted();
    const now = rig.session.explore.getState();
    expect(now.chart[0]?.current).toBe(0);
    expect(now.chart.slice(1).every((c) => c.current === null)).toBe(true);
  });

  it("sounds a shape as a strum, and chooses it, with the chart still showing", async () => {
    const rig = await charted();
    const { session, sink } = rig;
    const minor = session.explore.getState().chart[1];
    const shape = minor?.shapes[2];
    expect(shape).toBeDefined();
    sink.clear();
    must(session.explore.commands.showVoicing("m", shape?.place ?? 0));
    const now = session.explore.getState();
    expect(now.chordView).toBe("chart");
    expect(now.choice).toEqual({ type: "chord", root: A, quality: "m" });
    expect(now.voicingIndex).toBe(shape?.place);
    expect(now.voicings[now.voicingIndex]).toEqual(shape?.diagram);
    expect(now.chart[1]?.current).toBe(2);
    expect(now.chart[0]?.current).toBeNull();
    const heard = sink.handedOver();
    // One note for each string that is played: the dots and the open strings, a barre being under its dots.
    expect(heard.length).toBe((shape?.diagram.dots.length ?? 0) + (shape?.diagram.open.length ?? 0));
    const starts = heard.map((h) => h.start);
    expect(Math.max(...starts) - Math.min(...starts)).toBeLessThan(0.3);
    expect(heard.every((h) => (h.event as GuitarAudioEvent).midi > 0)).toBe(true);
  });

  it("goes on from there on the neck: Previous and Next step from the shape that was pressed", async () => {
    const rig = await charted();
    const { session } = rig;
    const { commands } = session.explore;
    const pressed = session.explore.getState().chart[2]?.shapes[1];
    must(commands.showVoicing("7", pressed?.place ?? 0));
    commands.setChordView("neck");
    const n = session.explore.getState().voicings.length;
    expect(session.explore.getState().chordView).toBe("neck");
    expect(session.explore.getState().voicings[session.explore.getState().voicingIndex]).toEqual(pressed?.diagram);
    commands.stepVoicing(1);
    expect(session.explore.getState().voicingIndex).toBe(((pressed?.place ?? 0) + 1) % n);
    commands.stepVoicing(-1);
    commands.stepVoicing(-1);
    expect(session.explore.getState().voicingIndex).toBe(((pressed?.place ?? 0) - 1 + n) % n);
  });

  it("refuses a shape that is not there, and a press outside the chord lens", async () => {
    const rig = await charted();
    const { commands } = rig.session.explore;
    const before = rig.session.explore.getState().choice;
    expect(commands.showVoicing("m", 99).ok).toBe(false);
    expect(commands.showVoicing("m", -1).ok).toBe(false);
    expect(commands.showVoicing("nonsense" as ChordQualityId, 0).ok).toBe(false);
    expect(rig.session.explore.getState().choice).toEqual(before);
    must(commands.setLens({ type: "scale", scale: "minor-pentatonic" }));
    expect(commands.showVoicing("m", 0).ok).toBe(false);
  });

  it("puts the chord designer away when the chart opens", async () => {
    const rig = await sessionRig();
    const { commands } = rig.session.explore;
    must(commands.setLens({ type: "chord", root: A, quality: "maj" }));
    commands.setDesigner(true);
    commands.setChordView("chart");
    expect(rig.session.explore.getState().designer.active).toBe(false);
  });
});
