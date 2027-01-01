import { describe, expect, it } from "vitest";
import { bands, clicksOf, leads, type FakeBand } from "./bands";
import { sessionRig, type SessionRig } from "./rig";

async function techniqueRig(options: Parameters<typeof sessionRig>[0] = {}): Promise<SessionRig & { bands: FakeBand[]; technique: SessionRig["session"]["technique"] }> {
  const { made, host } = bands();
  const r = await sessionRig({ band: host, ...options });
  return { ...r, bands: made, technique: r.session.technique };
}
function pass({ world }: SessionRig, seconds: number): void {
  const steps = Math.ceil(seconds * 20);
  for (let i = 0; i < steps; i++) world.advance((seconds * 1000) / steps);
}

describe("one exercise", () => {
  it("opens on the first warm-up at fret 5, with the fingers on the neck and the strokes of the pick", async () => {
    const { technique } = await techniqueRig();
    const s = technique.getState();
    expect(s).toMatchObject({ playing: "no", page: "one", title: "One finger a fret", fret: 5, tempo: 70, best: null, goal: 110, bend: null, heading: "One finger a fret, frets 5 to 8" });
    expect(s.kinds.flatMap((k) => k.exercises)).toHaveLength(12);
    expect(s.neck.marks).toHaveLength(24);
    expect(s.strokes!.slice(0, 3).map((x) => x.down)).toEqual([true, false, true]);
    technique.commands.setNames("notes");
    expect(technique.getState().neck.marks.some((m) => m.label === "A")).toBe(true);
    technique.commands.setFret(7);
    expect(technique.getState().heading).toBe("One finger a fret, frets 7 to 10");
  });

  it("goes faster after a clean time and keeps the speed, slower after a messy one, and has both at the next visit", async () => {
    const r = await techniqueRig();
    r.technique.commands.clean();
    expect(r.technique.getState()).toMatchObject({ tempo: 74, best: 70 });
    r.technique.commands.messy();
    expect(r.technique.getState()).toMatchObject({ tempo: 66, best: 70 });
    // Clean again at a slower speed is not a new best.
    r.technique.commands.clean();
    expect(r.technique.getState()).toMatchObject({ tempo: 70, best: 70 });
    const again = await techniqueRig({ subjects: r.subjects });
    expect(again.technique.getState()).toMatchObject({ tempo: 70, best: 70 });
    expect(again.technique.getState().kinds[0]!.exercises[0]).toMatchObject({ best: 70, on: true });
  });

  it("goes on in time where the speed is changed while it plays", async () => {
    const r = await techniqueRig();
    await r.technique.commands.start();
    pass(r, 6 * (60 / 70));
    r.technique.commands.clean();
    pass(r, 6);
    const [band] = r.bands as [FakeBand];
    expect(band.tempos).toEqual([70, 74]);
    const beats = clicksOf(band);
    for (const [i, time] of beats.entries()) if (i > 0) expect([(60 / 70).toFixed(2), (60 / 74).toFixed(2)]).toContain((time - beats[i - 1]!).toFixed(2));
    expect(new Set(leads(band).map((p) => p.time.toFixed(3))).size).toBe(leads(band).length);
  });
});

describe("a bend that is listened to", () => {
  const hertz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
  /** Plays the first bend, a half step from D on string 3, as the player does: so many half steps up. */
  async function bendUp(up: number | null, octave = 0): Promise<{ r: Awaited<ReturnType<typeof techniqueRig>>; closed: () => boolean }> {
    let closed = false;
    const r = await techniqueRig({ microphone: () => Promise.resolve({ hear: () => (up === null ? null : hertz(62 + up + octave)), close: () => void (closed = true) }) });
    r.technique.commands.setExercise("bend-to-the-note");
    await r.technique.commands.listen();
    await r.technique.commands.start();
    pass(r, 4 + 4.5);
    return { r, closed: () => closed };
  }

  it("says whether it was high enough", async () => {
    for (const [up, says] of [
      [1, "right"],
      [1.1, "right"],
      [0.5, "low"],
      [1.5, "high"],
      [null, null],
    ] as const) {
      const { r } = await bendUp(up);
      expect(r.technique.getState().bend, String(up)).toMatchObject({ mic: "on", says });
    }
  });

  it("is heard right where the microphone is an octave off", async () => {
    const { r } = await bendUp(1, -12);
    expect(r.technique.getState().bend!.says).toBe("right");
  });

  it("is left to the player, and the microphone is let go with another exercise and with the page", async () => {
    const { r, closed } = await bendUp(1);
    // The note to reach, and no other.
    const sounded = leads(r.bands[0]!).map((p) => p.midi);
    expect(new Set(sounded.slice(0, 2))).toEqual(new Set([63, 64]));
    r.technique.commands.setExercise("down-and-up");
    expect(closed()).toBe(true);
    expect(r.technique.getState().bend).toBeNull();
    const other = await bendUp(1);
    other.r.session.enterScreen("practice");
    expect(other.closed()).toBe(false);
    other.r.session.enterScreen("library");
    expect(other.closed()).toBe(true);
  });

  it("says why it cannot listen", async () => {
    const r = await techniqueRig({ microphone: () => Promise.resolve("refused") });
    r.technique.commands.setExercise("bend-to-the-note");
    await r.technique.commands.listen();
    expect(r.technique.getState().bend).toMatchObject({ mic: "refused", says: null });
  });
});

describe("five in a row", () => {
  it("has one exercise of each kind, at the fastest it was clean, in about the time that was asked for", async () => {
    const { technique } = await techniqueRig();
    technique.commands.clean();
    technique.commands.clean();
    technique.commands.setPage("row");
    const { row } = technique.getState();
    expect(row.items.map((i) => i.kind)).toEqual(["Warm-up", "Picking", "Hammer-ons and pull-offs", "Slides and vibrato", "Bends"]);
    expect(row.items[0]).toMatchObject({ tempo: 74, on: true });
    for (const minutes of [5, 10, 15]) {
      technique.commands.setMinutes(minutes);
      expect(Math.abs(technique.getState().row.total / 60 - minutes)).toBeLessThan(0.6);
    }
    const before = row.items.map((i) => i.id);
    technique.commands.swap();
    expect(technique.getState().row.items.every((i, at) => i.id !== before[at])).toBe(true);
  });

  it("goes on to the next one by itself, says how many are done, and is silent after the last", async () => {
    const r = await techniqueRig();
    r.technique.commands.setPage("row");
    r.technique.commands.setMinutes(5);
    await r.technique.commands.start();
    const seen: string[] = [];
    for (let i = 0; i < 400 && r.technique.getState().playing === "yes"; i++) {
      const { title } = r.technique.getState();
      if (seen.at(-1) !== title) seen.push(title);
      pass(r, 1);
    }
    const s = r.technique.getState();
    expect(seen).toEqual(s.row.items.map((i) => i.name));
    expect(s.row.done).toBe(true);
    expect(s.playing).toBe("no");
    expect(r.awake.at(-1)).toBe(false);
    expect(r.bands).toHaveLength(5);
    expect(r.bands.every((b) => b.ended)).toBe(true);
    // And another time through begins with the first.
    await r.technique.commands.start();
    expect(r.technique.getState()).toMatchObject({ playing: "yes", title: seen[0], row: { done: false } });
  });

  it("takes another speed for now only: the clean one stays", async () => {
    const r = await techniqueRig();
    r.technique.commands.clean();
    r.technique.commands.setPage("row");
    r.technique.commands.setTempo(50);
    expect(r.technique.getState().row.items[0]!.tempo).toBe(50);
    r.technique.commands.setPage("one");
    expect(r.technique.getState()).toMatchObject({ tempo: 74, best: 70 });
  });
});
