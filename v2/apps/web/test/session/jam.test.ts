import type { NoteName } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import type { BandNote, BandPart, BandParts } from "../../src/audio/band";
import type { SessionDeps } from "../../src/session/deps";
import { BALLAD } from "../../src/session/jamBallad";
import { sessionRig, type SessionRig } from "./rig";

const note = (letter: NoteName["letter"], accidental: NoteName["accidental"] = 0): NoteName => ({ letter, accidental });
/** Seconds of a beat at the tempo the page opens on. */
const BEAT = 60 / 73;
const BAR = 4 * BEAT;

interface FakeBand {
  bpm: number;
  parts: Record<BandPart, boolean>;
  tempos: number[];
  /** Every note with its time on the clock. */
  played: { time: number; note: BandNote }[];
  ended: boolean;
}

/** A band that writes down what it is given. */
function bands(): { made: FakeBand[]; host: NonNullable<SessionDeps["band"]> } {
  const made: FakeBand[] = [];
  return {
    made,
    host: () =>
      Promise.resolve(({ bpm, parts }: { bpm: number; parts: BandParts }) => {
        const band: FakeBand = { bpm, parts: { ...parts }, tempos: [bpm], played: [], ended: false };
        made.push(band);
        return {
          play(notes, origin) {
            const beat = 60 / (band.tempos.at(-1) ?? bpm);
            for (const n of notes) band.played.push({ time: origin + n.at * beat, note: n });
          },
          setPart: (part, on) => void (band.parts[part] = on),
          setTempo: (next) => void band.tempos.push(next),
          end: () => void (band.ended = true),
        };
      }),
  };
}

async function jamRig(options: Parameters<typeof sessionRig>[0] = {}): Promise<SessionRig & { bands: FakeBand[]; jam: SessionRig["session"]["jam"] }> {
  const { made, host } = bands();
  const r = await sessionRig({ band: host, ...options });
  return { ...r, bands: made, jam: r.session.jam };
}
const kicks = (band: FakeBand): number[] => band.played.filter(({ note: n }) => n.player === "drums" && n.piece === "kick").map((p) => p.time);

describe("the Jam page's band", () => {
  it("opens on a ballad in A minor, silent, and shows where to land on the next chord", async () => {
    const { jam } = await jamRig();
    const s = jam.getState();
    expect(s).toMatchObject({ playing: "no", keyLabel: "A minor", tempo: 73, at: { round: 0, chord: 0, beat: 0 }, next: { chord: 1, beats: 4 }, box: 1, heading: "A minor pentatonic, box 1, frets 5 to 8" });
    expect(s.chords.map((c) => c.name)).toEqual(["Am", "F", "C", "G"]);
    expect(s.neck?.words).toBe("Am: A, C, E. Land on F at string 5, fret 8; string 2, fret 6.");
  });

  it("plays every note once and in time, however the ticks fall, and says where it is by what is heard", async () => {
    const { jam, world, bands: made, awake } = await jamRig();
    await jam.commands.start();
    expect(jam.getState().playing).toBe("yes");
    expect(awake).toEqual([true]);
    const began = world.now();
    // Two rounds: the second has the drums' first beat.
    for (let i = 0; i < 40; i++) world.advance((2 * 4 * BAR * 1000) / 40);
    const band = made[0]!;
    expect(new Set(band.played.map((p) => `${p.time.toFixed(4)} ${JSON.stringify(p.note)}`)).size).toBe(band.played.length);
    const verse = kicks(band).filter((t) => t > began + 4 * BAR);
    expect(verse[0]! - band.played[0]!.time).toBeCloseTo(4 * BAR, 6);
    expect(verse[1]! - verse[0]!).toBeCloseTo(1.5 * BEAT, 6);
    // What is heard is behind the clock by the device's latency and the lead it started with.
    expect(jam.getState().at).toMatchObject({ round: 1, chord: 3 });
    expect(jam.now().left).toBeLessThan(0.5);
    expect(jam.now().round).toBeGreaterThan(15.5);
  });

  it("goes round without the intro", async () => {
    const { jam, world } = await jamRig();
    jam.commands.toRound(BALLAD.length - 1);
    await jam.commands.start();
    world.advance(4 * BAR * 1000 + 400);
    expect(jam.getState().at.round).toBe(1);
  });

  it("stands where it was paused, and starts again from there or from the top", async () => {
    const { jam, world, bands: made, awake } = await jamRig();
    await jam.commands.start();
    world.advance(1.5 * BAR * 1000);
    jam.commands.pause();
    expect(made[0]!.ended).toBe(true);
    expect(awake).toEqual([true, false]);
    const { at } = jam.getState();
    expect(at.chord).toBe(1);
    world.advance(5000);
    expect(jam.getState().at).toEqual(at);
    expect(world.pending().intervals).toBe(0);
    await jam.commands.start();
    world.advance(BAR * 1000);
    expect(jam.getState().at.chord).toBe(2);
    jam.commands.backToStart();
    expect(jam.getState()).toMatchObject({ playing: "yes", at: { round: 0, chord: 0, beat: 0 } });
  });

  it("takes a new tempo while it plays, with no note lost or played twice", async () => {
    const { jam, world, bands: made } = await jamRig();
    jam.commands.toRound(1);
    await jam.commands.start();
    world.advance(BAR * 1000);
    jam.commands.setTempo(146);
    world.advance(BAR * 1000);
    const band = made[0]!;
    expect(band.tempos).toEqual([73, 146]);
    const beats = kicks(band);
    const gaps = beats.slice(1).map((t, i) => t - beats[i]!);
    expect(Math.min(...gaps)).toBeGreaterThan(0.4 * (BEAT / 2));
    expect(Math.max(...gaps)).toBeLessThanOrEqual(2 * BEAT + 1e-6);
    // A bar of the slow tempo, then two of the fast one.
    expect(jam.getState().at.chord).toBeGreaterThanOrEqual(2);
    jam.commands.setTempo(900);
    expect(jam.getState().tempo).toBe(200);
  });

  it("goes to a chord or a round, and to another key at the same bar", async () => {
    const { jam, world, bands: made } = await jamRig();
    await jam.commands.start();
    jam.commands.toRound(4);
    jam.commands.toChord(2);
    expect(jam.getState().at).toMatchObject({ round: 4, chord: 2 });
    jam.commands.setKey(note("E"), true);
    expect(jam.getState()).toMatchObject({ playing: "yes", keyLabel: "E minor", at: { round: 4, chord: 2 } });
    world.advance(300);
    expect(made.at(-1)!.played.find((p) => p.note.player === "bass")?.note).toMatchObject({ midi: 31 });
    // Only the last band sounds.
    expect(made.map((b) => b.ended)).toEqual([...made.slice(1).map(() => true), false]);
    jam.commands.setKey(note("E"), false);
    expect(jam.getState().chords.map((c) => c.name)).toEqual(["E", "B", "C#m", "A"]);
  });

  it("changes to a blues shuffle from its top, at its own tempo and in the same key, while it plays, and keeps it", async () => {
    const { jam, world, bands: made, subjects, session } = await jamRig();
    jam.commands.setKey(note("A"), false);
    jam.commands.toRound(6);
    await jam.commands.start();
    jam.commands.setStyle("shuffle");
    expect(jam.getState()).toMatchObject({ playing: "yes", style: "shuffle", title: "Blues shuffle in A major", tempo: 92, progression: "twelve-bar-blues", at: { round: 0, chord: 0, beat: 0 }, heading: "A minor pentatonic, box 1, frets 5 to 8" });
    expect(jam.getState().chords).toHaveLength(12);
    expect(jam.getState().form.map((r) => r.name)).toEqual(["Groove", "Piano", "Full band", "Bridge", "Stops", "Full band"]);
    expect(made.map((b) => b.ended)).toEqual([true, false]);
    expect(made[1]!.bpm).toBe(92);
    // Four bars of one chord are one change, and where to land is shown in the last of them.
    expect(jam.getState()).toMatchObject({ next: { chord: 4, beats: 16 }, neck: { goals: [] } });
    world.advance(((3 * 4 * 60) / 92) * 1000 + 300);
    expect(made[1]!.played.some((p) => p.note.player === "boogie")).toBe(true);
    expect(jam.getState().neck?.goals.map((g) => g.label)).toContain("D");
    // After the last round it begins again.
    jam.commands.toRound(5);
    world.advance(((48 * 60) / 92) * 1000 + 400);
    expect(jam.getState().at.round).toBe(0);
    jam.commands.pause();
    jam.commands.setShow("triads");
    jam.commands.toChord(0);
    expect(jam.getState().heading).toBe("A7: A C# E, strings 1 to 3");
    jam.commands.setKey(note("A"), true);
    expect(jam.getState()).toMatchObject({ progression: "minor-blues", title: "Blues shuffle in A minor" });
    await session.flush();
    const again = await jamRig({ subjects });
    expect(again.jam.getState()).toMatchObject({ style: "shuffle", progression: "minor-blues", tempo: 92 });
    again.jam.commands.setStyle("ballad");
    expect(again.jam.getState()).toMatchObject({ style: "ballad", tempo: 73, progression: "minor-rock-loop" });
  });

  it("has pop rock over the chords of the ballad, and after the last chorus it goes on from the first verse", async () => {
    const { jam, world } = await jamRig();
    jam.commands.setKey(note("E"), false);
    jam.commands.setProgression("three-chord");
    jam.commands.setStyle("rock");
    expect(jam.getState()).toMatchObject({ title: "Pop rock in E major", tempo: 112, progression: "four-chord-pop" });
    expect(jam.getState().styles.map((s) => s.label)).toEqual(["Ballad", "Pop rock", "Blues shuffle", "Funk"]);
    jam.commands.toRound(11);
    await jam.commands.start();
    world.advance(((16 * 60) / 112) * 1000 + 400);
    expect(jam.getState().at.round).toBe(1);
  });

  it("has a funk, of a vamp that comes round every four bars, and the triad of a seventh chord over it", async () => {
    const { jam, world, bands: made } = await jamRig();
    jam.commands.setKey(note("A"), true);
    jam.commands.setStyle("funk");
    expect(jam.getState()).toMatchObject({ title: "Funk in A minor", tempo: 98, progression: "dorian-vamp", heading: "A minor pentatonic, box 1, frets 5 to 8", next: { chord: 2, beats: 8 } });
    expect(jam.getState().form).toHaveLength(12);
    jam.commands.toRound(11);
    await jam.commands.start();
    world.advance(((16 * 60) / 98) * 1000 + 400);
    expect(made[0]!.played.some((p) => p.note.player === "clav")).toBe(true);
    expect(jam.getState().at.round).toBe(0);
    jam.commands.pause();
    jam.commands.setShow("triads");
    jam.commands.toChord(2);
    expect(jam.getState().heading).toBe("D7: D F# A, strings 1 to 3");
    jam.commands.setKey(note("A"), false);
    expect(jam.getState().chords.map((c) => c.name)).toEqual(["A", "G", "D", "D"]);
  });

  it("has a bridge with its own chords and scale, which the hand stays in the same place for", async () => {
    const { jam, world } = await jamRig();
    jam.commands.toRound(5);
    expect(jam.getState()).toMatchObject({ soon: null, next: { chord: 1, name: "F" } });
    jam.commands.toChord(3);
    expect(jam.getState()).toMatchObject({ box: 1, soon: "D minor pentatonic", next: { chord: null, name: "Bb", beats: 4 } });
    expect(jam.getState().neck?.goals.map((g) => g.label)).toContain("Bb");
    await jam.commands.start();
    world.advance(BAR * 1000 + 300);
    expect(jam.getState()).toMatchObject({ at: { round: 6, chord: 0 }, title: "Ballad in A minor", heading: "D minor pentatonic, box 4, frets 5 to 8" });
    expect(jam.getState().chords.map((c) => `${c.name} ${c.numeral}`)).toEqual(["Bb bVI", "F bIII", "Dm i", "C bVII"]);
    // Another box chosen there is the nearest one back in the song.
    jam.commands.setBox(5);
    expect(jam.getState().heading).toBe("D minor pentatonic, box 5, frets 7 to 10");
    jam.commands.toRound(7);
    jam.commands.toChord(3);
    expect(jam.getState()).toMatchObject({ box: 5, soon: "A minor pentatonic", next: { chord: null, name: "Am" } });
    jam.commands.toRound(8);
    expect(jam.getState()).toMatchObject({ box: 2, soon: null });
  });

  it("keeps its place where the rounds are not of the same length", async () => {
    const { jam, world, bands: made } = await jamRig();
    jam.commands.setKey(note("E"), false);
    jam.commands.setProgression("three-chord");
    jam.commands.toRound(5);
    await jam.commands.start();
    const began = world.now();
    world.advance(3 * BAR * 1000 + 300);
    expect(jam.getState()).toMatchObject({ at: { round: 6, chord: 0 }, heading: expect.stringContaining("E minor pentatonic") as string });
    expect(jam.getState().chords.map((c) => c.name)).toEqual(["C", "G", "Em", "D"]);
    world.advance(4 * BAR * 1000);
    expect(jam.getState().at).toMatchObject({ round: 7, chord: 0 });
    world.advance((4 + 3 + 3) * BAR * 1000);
    expect(jam.getState().at).toMatchObject({ round: 1, chord: 0 });
    // Three, four and four, three and three bars, and round again: each begins with its bass, or with the piano.
    const firsts = [0, 3, 7, 11, 14, 17].map((bar) => began + bar * BAR);
    for (const at of firsts) expect(made[0]!.played.some((p) => Math.abs(p.time - at) < 0.12 && p.note.player === "bass"), String(at)).toBe(true);
    expect(new Set(made[0]!.played.map((p) => `${p.time.toFixed(4)} ${JSON.stringify(p.note)}`)).size).toBe(made[0]!.played.length);
    jam.commands.setKey(note("A"), true);
    expect(jam.getState().at.round).toBe(1);
  });

  it("trades solos: the guitar plays a turn and leaves the next one to the player, also with the other guitars off", async () => {
    const { jam, world, bands: made, subjects, session } = await jamRig();
    jam.commands.toRound(3);
    jam.commands.setSolos(true);
    expect(jam.getState()).toMatchObject({ solos: true, at: { round: 0, chord: 0, beat: 0 }, turn: { who: "band", beats: 16 } });
    expect(jam.getState().form.map((r) => r.name)).toEqual(["Listen", "You", "Listen", "You", "Listen", "You", "Listen", "You"]);
    jam.commands.setPart("guitars", false);
    await jam.commands.start();
    const began = world.now();
    const places = jam.getState().neck!.solo;
    const seen = new Set<number>();
    for (let i = 0; i < 160; i++) {
      world.advance((4 * BAR * 1000) / 160);
      const { solo } = jam.now();
      if (solo !== null && jam.getState().at.round === 0) seen.add(solo);
    }
    // Every place of the phrase had its turn to be shown.
    expect([...seen].sort((a, b) => a - b)).toEqual(places.map((_, i) => i));
    world.advance(400);
    expect(jam.getState()).toMatchObject({ at: { round: 1 }, turn: { who: "you" }, neck: { solo: [] } });
    expect(jam.now().solo).toBeNull();
    world.advance(8 * BAR * 1000);
    const lead = made[0]!.played.filter((p) => p.note.player === "lead").map((p) => Math.floor((p.time - began) / (4 * BAR) + 1e-3));
    expect([...new Set(lead)]).toEqual([0, 2]);
    // The bridge is a pair of its own, and after the last turn it begins again.
    jam.commands.toRound(4);
    expect(jam.getState()).toMatchObject({ turn: { who: "band" }, heading: "D minor pentatonic, box 4, frets 5 to 8" });
    jam.commands.toRound(7);
    world.advance(4 * BAR * 1000 + 300);
    expect(jam.getState()).toMatchObject({ at: { round: 0 }, turn: { who: "band" } });
    await session.flush();
    expect((await jamRig({ subjects })).jam.getState().solos).toBe(true);
    jam.commands.setSolos(false);
    expect(jam.getState()).toMatchObject({ solos: false, turn: null, at: { round: 0 } });
  });

  it("trades fours in a blues, so that each has all twelve bars in two rounds", async () => {
    const { jam } = await jamRig();
    jam.commands.setKey(note("A"), false);
    jam.commands.setStyle("shuffle");
    jam.commands.setSolos(true);
    const who = [0, 1, 2].map((round) => {
      jam.commands.toRound(round);
      return jam.getState().chords.map((_, bar) => {
        jam.commands.toChord(bar);
        return jam.getState().turn!.who[0];
      }).join("");
    });
    expect(who).toEqual(["bbbbyyyybbbb", "yyyybbbbyyyy", "bbbbyyyy"]);
    expect(jam.getState().chords.map((c) => c.name).join(" ")).toBe("D7 D7 A7 A7 D7 D7 B7 E7");
    expect(jam.getState()).toMatchObject({ heading: "A minor pentatonic, box 1, frets 5 to 8", turn: { beats: 4 } });
  });

  it("shows its solo on the strings of a bass, and is heard as high as a guitar", async () => {
    const { jam, world, bands: made, session } = await jamRig();
    session.shell.commands.setTuning("bass-four-standard");
    jam.commands.setSolos(true);
    expect(jam.getState().neck!.solo.every((s) => s.string <= 4)).toBe(true);
    await jam.commands.start();
    world.advance(2 * BAR * 1000);
    const heard = made[0]!.played.flatMap((p) => (p.note.player === "lead" ? [p.note.midi] : []));
    expect(Math.min(...heard)).toBeGreaterThanOrEqual(45);
    expect(Math.max(...heard)).toBeLessThanOrEqual(84);
  });

  it("takes what was kept before there were styles as a ballad", async () => {
    const probe = await jamRig();
    probe.jam.commands.setTempo(80);
    const [name] = [...probe.subjects.keys()].filter((k) => k.includes("jam"));
    const text = '{"key":{"tonic":{"letter":"E","accidental":0},"mode":"ionian"},"progression":"fifties","tempo":66}';
    expect((await jamRig({ subjects: new Map([[name!, text]]) })).jam.getState()).toMatchObject({ style: "ballad", title: "Ballad in E major", progression: "fifties", tempo: 66 });
  });

  it("moves to the next box with every round when asked to, and stays on one that is chosen", async () => {
    const { jam } = await jamRig();
    jam.commands.setBoxMoves(true);
    expect(jam.getState().box).toBe(1);
    jam.commands.toRound(2);
    expect(jam.getState()).toMatchObject({ box: 3, boxMoves: true });
    jam.commands.setBox(5);
    jam.commands.toRound(3);
    expect(jam.getState()).toMatchObject({ box: 5, boxMoves: false });
  });

  it("turns a player off and on, and keeps what was chosen for the next visit", async () => {
    const subjects = new Map<string, string>();
    const first = await jamRig({ subjects });
    await first.jam.commands.start();
    first.jam.commands.setPart("drums", false);
    expect(first.bands[0]!.parts.drums).toBe(false);
    first.jam.commands.setKey(note("E", -1), false);
    first.jam.commands.setTempo(60);
    first.jam.commands.setLand("closest");
    const again = await jamRig({ subjects });
    expect(again.jam.getState()).toMatchObject({ playing: "no", keyLabel: "Eb major", tempo: 60, land: "closest", parts: { drums: false, bass: true, keys: true, guitars: true } });
  });

  it("takes a kept choice that makes no sense as a first visit", async () => {
    for (const text of ["", "nonsense", "[]", '{"key":{"tonic":{"letter":"H"}},"tempo":"fast","box":9,"parts":3,"progression":7}']) {
      const probe = await jamRig();
      probe.jam.commands.setTempo(80);
      const [name] = [...probe.subjects.keys()].filter((k) => k.includes("jam"));
      expect(name).toBeDefined();
      const { jam } = await jamRig({ subjects: new Map([[name!, text]]) });
      expect(jam.getState(), text).toMatchObject({ keyLabel: "A minor", tempo: 73, box: 1, progression: "minor-rock-loop" });
    }
  });

  it("says so when its sounds cannot be had, and tries again at the next press", async () => {
    const { host, made } = bands();
    let fails = true;
    const { jam } = await jamRig({ band: () => (fails ? Promise.reject(new Error("offline")) : host()) });
    await jam.commands.start();
    expect(jam.getState()).toMatchObject({ playing: "no", problem: "The band's sounds could not be loaded. Check the connection and press Start again." });
    fails = false;
    await jam.commands.start();
    expect(jam.getState()).toMatchObject({ playing: "yes", problem: null });
    expect(made).toHaveLength(1);
  });

  it("stays silent when it is paused while the sounds load", async () => {
    const { host, made } = bands();
    let ready = (): void => undefined;
    const { jam } = await jamRig({ band: () => new Promise((done) => (ready = () => done(host()))) });
    const starting = jam.commands.start();
    expect(jam.getState().playing).toBe("loading");
    jam.commands.pause();
    ready();
    await starting;
    expect(jam.getState().playing).toBe("no");
    expect(made).toHaveLength(0);
  });

  it("is the only thing that sounds: it stops a drill, and a drill stops it", async () => {
    const { jam, session, world } = await jamRig();
    session.practice.commands.openTopic("metronome");
    session.practice.commands.start("click");
    expect(session.practice.getState().playing).toBe("click");
    await jam.commands.start();
    expect(session.practice.getState().playing).toBeNull();
    world.advance(500);
    session.practice.commands.start("click");
    expect(jam.getState().playing).toBe("no");
  });

  it("counts its minutes into what was practiced", async () => {
    const { jam, session, world } = await jamRig();
    await jam.commands.start();
    world.advance(150_000);
    jam.commands.pause();
    expect(session.practice.getState().log.todayMinutes).toBe(2);
  });
});
