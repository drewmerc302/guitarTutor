import { describe, expect, it } from "vitest";
import { bands, clicksOf, leads, type FakeBand } from "./bands";
import { must, sessionRig, type SessionRig } from "./rig";

/** Seconds of a beat of the first lick, and of a solo. */
const BEAT = 60 / 76;
const SOLO = 60 / 84;
const LICK = 8;

async function licksRig(options: Parameters<typeof sessionRig>[0] = {}): Promise<SessionRig & { bands: FakeBand[]; licks: SessionRig["session"]["licks"] }> {
  const { made, host } = bands();
  const r = await sessionRig({ band: host, ...options });
  return { ...r, bands: made, licks: r.session.licks };
}
/** So many seconds, in steps as the clock of a page ticks. */
function pass({ world }: SessionRig, seconds: number): void {
  const steps = Math.ceil(seconds * 20);
  for (let i = 0; i < steps; i++) world.advance((seconds * 1000) / steps);
}

describe("one lick", () => {
  it("opens on an easy one in A, silent, with its first note marked as next", async () => {
    const { licks } = await licksRig();
    const s = licks.getState();
    expect(s).toMatchObject({ playing: "no", page: "one", title: "Bend and fall in A", tempo: 76, heading: "Bend and fall, frets 5 to 8", count: null, turn: null, saved: false, otherGuitar: false });
    expect(s.cards).toHaveLength(8);
    expect(s.cards.filter((c) => c.on).map((c) => c.name)).toEqual(["Bend and fall"]);
    expect(s.neck.marks.filter((m) => m.is === "root").map((m) => m.label)).toEqual(["A", "A"]);
    const { now, next } = licks.now();
    expect(now).toEqual([]);
    expect(next.map((i) => s.neck.places[i])).toEqual([{ string: 3, fret: 7 }]);
  });

  it("counts four, then plays every note once and in time, round after round", async () => {
    const r = await licksRig();
    await r.licks.commands.start();
    expect(r.licks.getState()).toMatchObject({ playing: "yes", count: 4 });
    pass(r, 2.4 * BEAT);
    expect(r.licks.getState().count).toBe(2);
    expect(r.licks.now().x).toBe(0);
    pass(r, (2 + 2 * LICK) * BEAT);
    const [band] = r.bands as [FakeBand];
    const played = leads(band);
    const first = played[0]!.time;
    expect(clicksOf(band)[0]).toBeCloseTo(first - 4 * BEAT, 3);
    expect(new Set(played.map((p) => p.time.toFixed(4))).size).toBe(played.length);
    const second = played.filter((p) => p.time > first + LICK * BEAT - 0.01);
    expect(second[0]!.time).toBeCloseTo(first + LICK * BEAT, 3);
    expect(second[0]!.midi).toBe(played[0]!.midi);
    r.licks.commands.pause();
    expect(band.ended).toBe(true);
    expect(r.licks.getState().playing).toBe("no");
  });

  it("is silent but for the click in the player's turn, and says how long the turn is", async () => {
    const r = await licksRig();
    r.licks.commands.setAfter("turns");
    await r.licks.commands.start();
    pass(r, 4.5 * BEAT);
    expect(r.licks.getState().turn).toEqual({ who: "band", beats: 8 });
    pass(r, 9 * BEAT);
    expect(r.licks.getState().turn).toEqual({ who: "you", beats: 7 });
    pass(r, 10 * BEAT);
    const [band] = r.bands as [FakeBand];
    const played = leads(band).map((p) => (p.time - leads(band)[0]!.time) / BEAT);
    expect(played.filter((at) => at > LICK - 0.01 && at < 2 * LICK - 0.01)).toEqual([]);
    expect(played.filter((at) => at > 2 * LICK - 0.01).length).toBeGreaterThan(0);
  });

  it("goes to another key, place and tempo while it plays, and is as it was at the next visit", async () => {
    const r = await licksRig();
    await r.licks.commands.start();
    r.licks.commands.setKey({ letter: "C", accidental: 0 });
    expect(r.licks.getState()).toMatchObject({ playing: "yes", title: "Bend and fall in C", count: 4, heading: "Bend and fall, frets 8 to 11" });
    r.licks.commands.setPlace(3);
    r.licks.commands.setNames("steps");
    r.licks.commands.setTempo(90);
    expect(r.licks.getState().tempo).toBe(90);
    expect(r.licks.getState().neck.marks.some((m) => m.label === "R")).toBe(true);
    const again = await licksRig({ subjects: r.subjects });
    expect(again.licks.getState()).toMatchObject({ playing: "no", title: "Bend and fall in C", place: 3, tempo: 90, names: "steps" });
    // The tempo is the lick's: another one has its own.
    again.licks.commands.setLick("low-and-slow");
    expect(again.licks.getState()).toMatchObject({ tempo: 72, place: 4 === again.licks.getState().place ? 4 : 1 });
  });

  it("stops the band of the Jam page, and is stopped by it", async () => {
    const r = await licksRig();
    await r.licks.commands.start();
    await r.session.jam.commands.start();
    expect(r.licks.getState().playing).toBe("no");
    await r.licks.commands.start();
    expect(r.session.jam.getState().playing).toBe("no");
  });
});

describe("a solo from licks", () => {
  const solo = async (): Promise<Awaited<ReturnType<typeof licksRig>>> => {
    const r = await licksRig();
    r.licks.commands.setPage("solo");
    return r;
  };

  it("is a blues in six parts, half of them the player's", async () => {
    const { licks } = await solo();
    expect(licks.getState().parts.map((p) => `${p.bars} ${p.chords}: ${p.lick ?? "you"}`)).toEqual(["1-2 A7: Bend and fall", "3-4 A7: you", "5-6 D7: Ask and answer", "7-8 A7: you", "9-10 E7 D7: Through the blue note", "11-12 A7 E7: you"]);
  });

  it("puts a lick into the part that was chosen, or leaves it to the player", async () => {
    const { licks } = await solo();
    licks.commands.toPart(1);
    expect(licks.getState()).toMatchObject({ lick: null, tab: null, heading: "Yours: A minor pentatonic, frets 5 to 8" });
    licks.commands.setLick("say-it-twice");
    expect(licks.getState().parts[1]!.lick).toBe("Say it twice");
    licks.commands.leavePart();
    expect(licks.getState().parts[1]!.lick).toBeNull();
  });

  it("plays the band all through and the guitar only in its parts, and goes to a part at a press", async () => {
    const r = await solo();
    await r.licks.commands.start();
    pass(r, 4.5 * SOLO);
    expect(r.licks.getState()).toMatchObject({ turn: { who: "band", beats: 8 } });
    pass(r, 8 * SOLO);
    expect(r.licks.getState()).toMatchObject({ turn: { who: "you", beats: 8 }, lick: null });
    const [band] = r.bands as [FakeBand];
    const start = leads(band)[0]!.time;
    pass(r, 7 * SOLO);
    expect(leads(band).filter((p) => p.time > start + 8 * SOLO - 0.01 && p.time < start + 16 * SOLO - 0.01)).toEqual([]);
    expect(band.played.some(({ time, note }) => note.player === "drums" && time > start + 8 * SOLO)).toBe(true);
    r.licks.commands.toPart(4);
    expect(r.licks.getState()).toMatchObject({ playing: "yes", count: null, lick: { name: "Through the blue note" } });
    // Without the band there is the click.
    r.licks.commands.setBand(false);
    pass(r, 2 * SOLO);
    expect(new Set(r.bands.at(-1)!.played.map((p) => p.note.player))).toEqual(new Set(["click", "lead"]));
  });
});

describe("what is done with a lick", () => {
  it("is saved with the practice, once, and opened from there", async () => {
    const r = await licksRig();
    r.licks.commands.setKey({ letter: "D", accidental: 0 });
    must(r.licks.commands.save());
    expect(r.licks.getState().saved).toBe(true);
    expect(r.licks.commands.save().ok).toBe(false);
    r.licks.commands.setLick("walk-up");
    expect(r.licks.getState().saved).toBe(false);
    await r.session.flush();
    const again = await licksRig({ storage: r.storage });
    const [item] = again.session.library.getState().shelves.saved.all.filter((i) => i.title === "Bend and fall in D");
    must(await again.session.library.commands.openItem(item!.id));
    expect(again.licks.getState()).toMatchObject({ page: "one", title: "Bend and fall in D", saved: true });
  });

  it("is saved as a whole solo too", async () => {
    const r = await licksRig();
    r.licks.commands.setPage("solo");
    r.licks.commands.toPart(1);
    r.licks.commands.setLick("walk-up");
    must(r.licks.commands.save());
    r.licks.commands.leavePart();
    const [item] = r.session.library.getState().shelves.saved.all.filter((i) => i.title === "Solo in A");
    must(await r.session.library.commands.openItem(item!.id));
    expect(r.licks.getState().parts.map((p) => p.lick)).toEqual(["Bend and fall", "Walk up from the bottom", "Ask and answer", null, "Through the blue note", null]);
  });

  it("is played by the guitar of the band on the Jam page, in the same key, and the player answers", async () => {
    const r = await licksRig();
    r.licks.commands.setLick("through-the-blue-note");
    r.licks.commands.setLick("ask-and-answer");
    r.licks.commands.setKey({ letter: "C", accidental: 0 });
    r.licks.commands.jamWithIt();
    const { jam } = r.session;
    expect(jam.getState()).toMatchObject({ keyLabel: "C major", solos: true, lick: "Ask and answer", turn: { who: "band" } });
    await jam.commands.start();
    pass(r, 20 * (60 / 92));
    const midis = leads(r.bands.at(-1)!).map((p) => p.midi % 12);
    // C minor pentatonic: C, Eb, F, G, Bb.
    expect(midis.length).toBeGreaterThan(7);
    expect(midis.filter((m) => ![0, 3, 5, 7, 10].includes(m))).toEqual([]);
    jam.commands.pause();
    jam.commands.dropLick();
    expect(jam.getState().lick).toBeNull();
  });
});
