import type { Instrument, Key, NoteName } from "@gt/contracts";
import { noteAt } from "@gt/fretboard";
import { SCALES, pc } from "@gt/theory";
import { describe, expect, it } from "vitest";
import type { BandNote } from "../../src/audio/band";
import { BALLAD, balladRound, voicingOf } from "../../src/session/jamBallad";
import { JAM_FRETS, jamBoxes, jamPicture, jamProgressions, jamSong, type JamLook, type JamSong } from "../../src/session/jamSong";
import { rootRow } from "../../src/session/music";

const A: NoteName = { letter: "A", accidental: 0 };
const key = (tonic: NoteName, minor: boolean): Key => ({ tonic, mode: minor ? "aeolian" : "ionian" });
const A_MINOR = jamSong(key(A, true), "minor-rock-loop");
/** Every key the page has, with every progression it has there. */
const SONGS: { name: string; song: JamSong }[] = [true, false].flatMap((minor) =>
  rootRow(A, minor).flatMap(({ note, label }) => jamProgressions(minor).map(({ value }) => ({ name: `${label} ${minor ? "minor" : "major"}, ${value}`, song: jamSong(key(note, minor), value) }))),
);
const guitar = (tuning: readonly number[] = [64, 59, 55, 50, 45, 40], capo = 0): Instrument => ({ id: "test", name: "Test", tuning, capo, frets: 24 }) as unknown as Instrument;
const STANDARD = guitar();
const LOOK: JamLook = { show: "scale", land: "root", names: "notes" };
const picture = (song: JamSong, now: number, look: Partial<JamLook> = {}, box = 0) =>
  jamPicture(STANDARD, song, jamBoxes(STANDARD, song)[box]!, song.chords[now]!, song.chords[(now + 1) % song.chords.length]!, { ...LOOK, ...look });
const place = ({ string, fret }: { string: number; fret: number }): string => `${String(string)}.${String(fret)}`;
const pitchOf = ({ string, fret }: { string: number; fret: number }): number => {
  const r = noteAt(STANDARD, string, fret);
  if (!r.ok) throw new Error("off the neck");
  return r.value % 12;
};

describe("the songs of the Jam page", () => {
  it("are there in all twelve keys, minor and major, of three or four chords with three notes each", () => {
    expect(SONGS).toHaveLength(72);
    for (const { name, song } of SONGS) {
      expect([3, 4], name).toContain(song.chords.length);
      for (const c of song.chords) expect(c.tones.map((t) => t.step.replace("b", "")), `${name}: ${c.name}`).toEqual(["R", "3", "5"]);
      expect(song.scale.tones, name).toHaveLength(5);
    }
  });

  it("write a loop in A minor as a player does", () => {
    expect(A_MINOR.chords.map((c) => `${c.numeral} ${c.name}: ${c.tones.map((t) => t.name).join(" ")}`)).toEqual(["i Am: A C E", "bVI F: F A C", "bIII C: C E G", "bVII G: G B D"]);
    expect(A_MINOR.scale.name).toBe("A minor pentatonic");
  });

  it("have five boxes that stay within the frets of the page", () => {
    for (const { name, song } of SONGS) {
      const boxes = jamBoxes(STANDARD, song);
      expect(boxes, name).toHaveLength(5);
      for (const b of boxes) expect(b.from >= 0 && b.to <= JAM_FRETS, `${name}: ${String(b.from)} to ${String(b.to)}`).toBe(true);
    }
  });
});

describe("the neck that follows the chords", () => {
  it("shows the chord of now, with its root as the root, and where the next one's root is", () => {
    const { notes, goals, moves } = picture(A_MINOR, 0);
    const of = (is: string) => notes.filter((n) => n.is === is).map((n) => `${place(n)} ${String(n.label)}`).sort();
    expect(of("root")).toEqual(["1.5 A", "4.7 A", "6.5 A"]);
    expect(of("chord")).toEqual(["1.8 C", "2.5 E", "3.5 C", "5.7 E", "6.8 C"]);
    expect(of("scale")).toEqual(["2.8 G", "3.7 D", "4.5 G", "5.5 D"]);
    expect(goals.map((g) => `${place(g)} ${g.label}`).sort()).toEqual(["2.6 F", "5.8 F"]);
    expect(moves).toEqual([]);
  });

  it("is right in every key: each note is of what it says it is, and no place is drawn twice", () => {
    for (const { name, song } of SONGS) {
      const scale = song.scale.tones.map((t) => t.pitch);
      for (const [now, chord] of song.chords.entries()) {
        for (let box = 0; box < 5; box++) {
          for (const show of ["scale", "triads"] as const) {
            const next = song.chords[(now + 1) % song.chords.length]!;
            const { notes, goals, elsewhere } = picture(song, now, { show }, box);
            const what = `${name}, ${chord.name}, box ${String(box + 1)}, ${show}`;
            for (const n of notes) {
              const pitch = pitchOf(n);
              if (n.is === "root") expect(pitch, what).toBe(chord.tones[0]!.pitch);
              else if (n.is === "chord") expect(chord.tones.slice(1).map((t) => t.pitch), what).toContain(pitch);
              else if (n.is === "coming") expect(next.tones.map((t) => t.pitch), what).toContain(pitch);
              else expect(scale, what).toContain(pitch);
            }
            expect(goals.length, what).toBeGreaterThan(0);
            for (const g of goals) {
              expect(pitchOf(g), what).toBe(next.tones[0]!.pitch);
              expect(g.held, what).toBe(notes.some((n) => place(n) === place(g)));
            }
            const drawn = [...notes, ...elsewhere, ...goals.filter((g) => !g.held)].map(place);
            expect(new Set(drawn).size, what).toBe(drawn.length);
          }
        }
      }
    }
  });

  it("lands on the third when asked to, by its name or its number", () => {
    expect(picture(A_MINOR, 2, { land: "third" }).goals.map((g) => g.label)).toEqual(["B", "B"]);
    expect(picture(A_MINOR, 2, { land: "third", names: "steps" }).goals.map((g) => g.label)).toEqual(["3", "3"]);
  });

  it("lands on the closest note: one or two frets from a note of now on the same string", () => {
    for (const { name, song } of SONGS) {
      for (const now of song.chords.keys()) {
        const { notes, goals, moves } = picture(song, now, { land: "closest" });
        for (const { from, to } of moves) {
          expect(from.string, name).toBe(to.string);
          expect([1, 2], name).toContain(Math.abs(from.fret - to.fret));
          expect(notes.some((n) => place(n) === place(from) && n.is !== "scale"), name).toBe(true);
          expect(goals.map(place), name).toContain(place(to));
        }
      }
    }
  });

  it("shows nothing to land on while the next chord is not near", () => {
    const box = jamBoxes(STANDARD, A_MINOR)[0]!;
    expect(jamPicture(STANDARD, A_MINOR, box, A_MINOR.chords[0]!, null, LOOK).goals).toEqual([]);
  });

  it("has the triads on the three thin strings, near each other from chord to chord", () => {
    const middle = (fs: number[]): number => fs.reduce((a, b) => a + b, 0) / fs.length;
    for (const now of [0, 1, 2, 3]) {
      const { notes } = picture(A_MINOR, now, { show: "triads" });
      const here = notes.filter((n) => n.is !== "coming");
      expect(here.map((n) => n.string).sort()).toEqual([1, 2, 3]);
      expect(middle(here.map((n) => n.fret))).toBeGreaterThan(3);
      expect(middle(here.map((n) => n.fret))).toBeLessThan(10);
    }
  });

  it("goes by the tuning: in drop D the lowest string is two frets up", () => {
    const dropped = guitar([64, 59, 55, 50, 45, 38]);
    const box = jamBoxes(dropped, A_MINOR)[0]!;
    const { notes } = jamPicture(dropped, A_MINOR, box, A_MINOR.chords[0]!, null, LOOK);
    expect(notes.filter((n) => n.is === "root").map(place)).toContain("6.7");
  });
});

describe("what the band plays", () => {
  const RANGES: Readonly<Record<string, readonly [number, number]>> = { bass: [26, 43], keys: [36, 84], picked: [36, 76], pad: [48, 84], crunch: [36, 64] };
  const midis = (n: BandNote): readonly number[] => (n.player === "drums" ? [] : n.player === "crunch" ? n.midis : [n.midi]);

  it("is in the key, in the range of each instrument, in order and inside its round, in every key", () => {
    for (const { name, song } of SONGS) {
      const chords = song.chords.map((c) => c.symbol);
      const inKey = new Set([...SCALES[song.key.mode].intervals.map((i) => (pc(song.key.tonic) + i) % 12), ...song.chords.flatMap((c) => c.tones.map((t) => t.pitch))]);
      BALLAD.forEach((_, round) => {
        const notes = balladRound(chords, song.key, round);
        expect(notes.length, name).toBeGreaterThan(0);
        notes.forEach((n, i) => {
          const what = `${name}, round ${String(round)}, ${n.player} at ${String(n.at)}`;
          expect(n.at, what).toBeGreaterThanOrEqual(i === 0 ? 0 : notes[i - 1]!.at);
          expect(n.at, what).toBeLessThan(chords.length * 4);
          for (const midi of midis(n)) {
            const [low, high] = RANGES[n.player]!;
            expect(midi >= low && midi <= high, `${what}: ${String(midi)}`).toBe(true);
            // The bass steps up to the next chord from the fret beside it.
            if (n.player !== "bass") expect(inKey.has(midi % 12), `${what}: ${String(midi)}`).toBe(true);
          }
        });
      });
    }
  });

  it("starts each bar of the bass on the root of its chord", () => {
    const chords = A_MINOR.chords.map((c) => c.symbol);
    const firsts = balladRound(chords, A_MINOR.key, 4).filter((n) => n.player === "bass" && n.at % 4 === 0);
    expect(firsts.map((n) => midis(n)[0]! % 12)).toEqual([9, 5, 0, 7]);
  });

  it("builds up: the loud guitars play in the choruses alone, and the intro has the piano first", () => {
    const chords = A_MINOR.chords.map((c) => c.symbol);
    const players = BALLAD.map((_, round) => new Set(balladRound(chords, A_MINOR.key, round).map((n) => n.player)));
    expect(players.map((p) => p.has("crunch"))).toEqual(BALLAD.map((r) => r.name === "Chorus"));
    expect(balladRound(chords, A_MINOR.key, 0)[0]!.player).toBe("keys");
  });

  it("gives the piano the color a chord has in the key", () => {
    const classes = A_MINOR.chords.map((c) => voicingOf(c.symbol, A_MINOR.key).right.map((m) => m % 12).sort((a, b) => a - b));
    // A minor seventh, F major seventh, C with its ninth, and a plain G.
    expect(classes[0]).toContain(7);
    expect(classes[3]).toEqual([2, 7, 11]);
  });
});
