import type { Instrument, Key, NoteName } from "@gt/contracts";
import { noteAt } from "@gt/fretboard";
import { SCALES, pc } from "@gt/theory";
import { describe, expect, it } from "vitest";
import type { BandNote } from "../../src/audio/band";
import { BALLAD, balladRound, voicingOf } from "../../src/session/jamBallad";
import { FUNK, LEAN, funkRound, funkVoicing } from "../../src/session/jamFunk";
import { JAM_FRETS, jamBoxes, jamPicture, jamProgressions, jamSong, type JamLook, type JamSong } from "../../src/session/jamSong";
import { ROCK, rockRound } from "../../src/session/jamRock";
import { SECOND, SHUFFLE, shuffleRound, shuffleVoicing } from "../../src/session/jamShuffle";
import { rootRow } from "../../src/session/music";
import type { JamStyle } from "../../src/session/types";

const A: NoteName = { letter: "A", accidental: 0 };
const key = (tonic: NoteName, minor: boolean): Key => ({ tonic, mode: minor ? "aeolian" : "ionian" });
const A_MINOR = jamSong("ballad", key(A, true), "minor-rock-loop");
const A_BLUES = jamSong("shuffle", key(A, false), "twelve-bar-blues");
/** Every key the page has, with every progression a style has there. */
const songsOf = (style: JamStyle): { name: string; song: JamSong }[] =>
  [true, false].flatMap((minor) =>
    rootRow(A, minor).flatMap(({ note, label }) => jamProgressions(style, minor).map(({ value }) => ({ name: `${label} ${minor ? "minor" : "major"}, ${value}`, song: jamSong(style, key(note, minor), value) }))),
  );
const SONGS = songsOf("ballad");
const BLUES = songsOf("shuffle");
const VAMPS = songsOf("funk");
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

  it("have a blues of twelve bars in every key, of sevenths, with the minor pentatonic over it in major too", () => {
    expect(BLUES).toHaveLength(36);
    for (const { name, song } of BLUES) {
      expect(song.chords, name).toHaveLength(12);
      for (const c of song.chords) expect(c.tones.map((t) => t.step.replace("b", "")), `${name}: ${c.name}`).toEqual(["R", "3", "5", "7"]);
      expect(song.scale.id, name).toBe("minor-pentatonic");
    }
    expect(A_BLUES.chords.map((c) => c.name).join(" ")).toBe("A7 A7 A7 A7 D7 D7 A7 A7 E7 D7 A7 E7");
    expect(A_BLUES.scale.tones.map((t) => t.name)).toEqual(["A", "C", "D", "E", "G"]);
    expect(jamProgressions("shuffle", false).map((p) => p.label)).toEqual(["Twelve-bar blues", "Quick change"]);
    expect(jamSong("shuffle", key(A, true), "minor-blues").chords.map((c) => c.name).join(" ")).toBe("Am7 Am7 Am7 Am7 Dm7 Dm7 Am7 Am7 F7 E7 Am7 E7");
  });

  it("have a vamp of four bars for a funk in every key", () => {
    expect(VAMPS).toHaveLength(24);
    for (const { name, song } of VAMPS) expect(song.chords, name).toHaveLength(4);
    const names = (song: JamSong): string => `${song.scale.name}: ${song.chords.map((c) => c.name).join(" ")}`;
    expect(names(jamSong("funk", key(A, true), "dorian-vamp"))).toBe("A minor pentatonic: Am7 Am7 D7 D7");
    expect(names(jamSong("funk", key(A, false), "mixolydian-vamp"))).toBe("A major pentatonic: A G D D");
  });

  it("have five boxes that stay within the frets of the page", () => {
    for (const { name, song } of [...SONGS, ...BLUES, ...VAMPS]) {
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

  it("shows the major third of a blues beside the minor one of its scale, and the third of the next chord", () => {
    const { notes, goals } = picture(A_BLUES, 3, { land: "third" });
    expect(notes.filter((n) => n.is === "chord").map((n) => `${place(n)} ${String(n.label)}`)).toContain("3.6 C#");
    expect(notes.filter((n) => n.is === "scale").map((n) => `${place(n)} ${String(n.label)}`)).toContain("3.5 C");
    expect(goals.map((g) => g.label)).toContain("F#");
  });

  it("is right in every key: each note is of what it says it is, and no place is drawn twice", () => {
    for (const { name, song } of [...SONGS, ...BLUES, ...VAMPS]) {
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
  const midis = (n: BandNote): readonly number[] => (n.player === "drums" ? [] : "midis" in n ? n.midis : [n.midi]);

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

  it("plays pop rock in every key and over three chords as well: in the key, in range, in order and inside the round, and each bar begins on its root", () => {
    const ROCK_RANGES: Readonly<Record<string, readonly [number, number]>> = { ...RANGES, bass: [26, 51], jangle: [55, 80], organ: [60, 78] };
    for (const { name, song } of songsOf("rock")) {
      const chords = song.chords.map((c) => c.symbol);
      const inKey = new Set([...SCALES[song.key.mode].intervals.map((i) => (pc(song.key.tonic) + i) % 12), ...song.chords.flatMap((c) => c.tones.map((t) => t.pitch))]);
      ROCK.forEach((_, round) => {
        const notes = rockRound(chords, song.key, round);
        notes.forEach((n, i) => {
          const what = `${name}, round ${String(round)}, ${n.player} at ${String(n.at)}`;
          expect(n.at, what).toBeGreaterThanOrEqual(i === 0 ? 0 : notes[i - 1]!.at);
          expect(n.at, what).toBeLessThan(chords.length * 4);
          for (const midi of midis(n)) {
            const [low, high] = ROCK_RANGES[n.player]!;
            expect(midi >= low && midi <= high, `${what}: ${String(midi)}`).toBe(true);
            if (n.player !== "bass") expect(inKey.has(midi % 12), `${what}: ${String(midi)}`).toBe(true);
            else if (n.at % 4 === 0) expect(midi % 12, what).toBe(song.chords[n.at / 4]!.tones[0]!.pitch);
          }
        });
      });
    }
  });

  it("builds pop rock up: the loud guitars are muted until the lift, the band stops before each chorus, and the last choruses have a player more", () => {
    const chords = A_MINOR.chords.map((c) => c.symbol);
    const rounds = ROCK.map((_, i) => rockRound(chords, A_MINOR.key, i));
    rounds.forEach((notes, i) => {
      const { name } = ROCK[i]!;
      const loud = notes.flatMap((n) => (n.player === "crunch" ? [n] : []));
      expect(loud.length > 0, name).toBe(name !== "Break");
      expect(loud.every((n) => n.muted === true), name).toBe(name === "Intro" || name === "Verse" || name === "Break");
      if (name === "Lift") expect(notes.filter((n) => n.at > 15 || ("beats" in n && n.player !== "pad" && n.at + n.beats > 15.5)), name).toEqual([]);
    });
    const has = (i: number, player: BandNote["player"]): boolean => rounds[i]!.some((n) => n.player === player);
    expect([4, 5, 8, 9].map((i) => has(i, "picked"))).toEqual([false, false, true, true]);
    expect([1, 2].map((i) => has(i, "jangle"))).toEqual([false, true]);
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

  it("plays a blues in every key: what each player has is in the chord or the key, in its range, in order and inside the round", () => {
    const SHUFFLE_RANGES: Readonly<Record<string, readonly [number, number]>> = { bass: [27, 53], keys: [48, 80], organ: [52, 78], chop: [50, 80], boogie: [40, 63] };
    for (const { name, song } of BLUES) {
      const chords = song.chords.map((c) => c.symbol);
      const minor = song.key.mode === "aeolian";
      const inKey = SCALES[song.key.mode].intervals.map((i) => (pc(song.key.tonic) + i) % 12);
      SHUFFLE.forEach((_, round) => {
        const notes = shuffleRound(chords, song.key, round);
        notes.forEach((n, i) => {
          const what = `${name}, round ${String(round)}, ${n.player} at ${String(n.at)}`;
          expect(n.at, what).toBeGreaterThanOrEqual(i === 0 ? 0 : notes[i - 1]!.at);
          expect(n.at, what).toBeLessThan(48);
          if (n.player === "drums") return;
          const chord = song.chords[Math.floor(n.at / 4)]!.tones.map((t) => t.pitch);
          // Over a seventh chord of a major blues the ninth and the sixth belong; in a minor key they have to be in it.
          const fits = new Set([...chord, ...(minor ? inKey : [2, 9].map((i) => (chord[0]! + i) % 12))]);
          const [low, high] = SHUFFLE_RANGES[n.player]!;
          for (const midi of midis(n)) {
            expect(midi >= low && midi <= high, `${what}: ${String(midi)}`).toBe(true);
            // The bass steps into the next root from the fret beside it.
            if (n.player !== "bass") expect(fits.has(midi % 12), `${what}: ${String(midi)}`).toBe(true);
          }
        });
      });
    }
  });

  it("swings a blues: between the beats nothing falls on the half", () => {
    const places = new Set(SHUFFLE.flatMap((_, round) => shuffleRound(A_BLUES.chords.map((c) => c.symbol), A_BLUES.key, round).map((n) => (n.at % 1).toFixed(3))));
    expect([...places].sort()).toEqual(["0.000", "0.333", SECOND.toFixed(3), "0.667"]);
  });

  it("leads the bass of a blues into each new root by a half step, and starts each bar on a note of its chord", () => {
    for (const { name, song } of BLUES) {
      const chords = song.chords.map((c) => c.symbol);
      const roots = chords.map((c) => shuffleVoicing(c, song.key).bass);
      const bass = shuffleRound(chords, song.key, 2).flatMap((n) => (n.player === "bass" ? [n] : []));
      roots.forEach((root, bar) => {
        const next = roots[(bar + 1) % roots.length]!;
        const on = (beat: number) => bass.find((n) => n.at === bar * 4 + beat)!;
        expect(song.chords[bar]!.tones.map((t) => t.pitch), `${name}, bar ${String(bar + 1)}`).toContain(on(0).midi % 12);
        if (next !== root) expect(Math.abs(on(3).midi - next), `${name}, bar ${String(bar + 1)}`).toBe(1);
      });
    }
  });

  it("stops a blues after the first beat of four bars, and has the organ and the piano wait for their rounds", () => {
    const round = (i: number): BandNote[] => shuffleRound(A_BLUES.chords.map((c) => c.symbol), A_BLUES.key, i);
    const stops = round(SHUFFLE.findIndex((r) => r.name === "Stops"));
    expect(stops.filter((n) => n.at < 15 && n.at % 4 !== 0 && n.player !== "drums")).toEqual([]);
    expect(stops.some((n) => n.at > 16 && n.player === "boogie")).toBe(true);
    const players = SHUFFLE.map((_, i) => new Set(round(i).map((n) => n.player)));
    expect(players.map((p) => p.has("keys"))).toEqual([false, true, true, true, true]);
    expect(players.map((p) => p.has("organ"))).toEqual([false, false, true, true, true]);
    for (const p of players) expect(["drums", "bass", "boogie"].every((name) => p.has(name as BandNote["player"]))).toBe(true);
  });

  it("plays a funk in every key: what each player has is in the Dorian or the Mixolydian scale, in its range, in order and inside the round", () => {
    const FUNK_RANGES: Readonly<Record<string, readonly [number, number]>> = { bass: [26, 51], scratch: [49, 82], line: [55, 78], keys: [52, 78], clav: [43, 69], organ: [60, 80] };
    for (const { name, song } of VAMPS) {
      const chords = song.chords.map((c) => c.symbol);
      const fits = new Set(SCALES[song.key.mode === "aeolian" ? "dorian" : "mixolydian"].intervals.map((i) => (pc(song.key.tonic) + i) % 12));
      FUNK.forEach((_, round) => {
        const notes = funkRound(chords, song.key, round);
        notes.forEach((n, i) => {
          const what = `${name}, round ${String(round)}, ${n.player} at ${String(n.at)}`;
          expect(n.at, what).toBeGreaterThanOrEqual(i === 0 ? 0 : notes[i - 1]!.at);
          expect(n.at, what).toBeLessThan(16);
          if (n.player === "drums") return;
          const [low, high] = FUNK_RANGES[n.player]!;
          for (const midi of midis(n)) {
            expect(midi >= low && midi <= high, `${what}: ${String(midi)}`).toBe(true);
            // The bass walks into the next root by half steps.
            if (n.player !== "bass") expect(fits.has(midi % 12), `${what}: ${String(midi)}`).toBe(true);
          }
        });
      });
    }
  });

  it("starts each bar of a funk on the root, and leads the bass into each new one by a half step", () => {
    for (const { name, song } of VAMPS) {
      const chords = song.chords.map((c) => c.symbol);
      const roots = chords.map((c) => funkVoicing(c, song.key).bass);
      FUNK.forEach((_, round) => {
        const bass = funkRound(chords, song.key, round).flatMap((n) => (n.player === "bass" ? [n] : []));
        roots.forEach((root, bar) => {
          const next = roots[(bar + 1) % roots.length]!;
          const what = `${name}, round ${String(round)}, bar ${String(bar + 1)}`;
          expect(bass.find((n) => n.at === bar * 4)!.midi, what).toBe(root);
          expect(root % 12, what).toBe(pc(chords[bar]!.root));
          if (next !== root) expect(Math.abs(bass.filter((n) => n.at < (bar + 1) * 4).at(-1)!.midi - next), what).toBe(1);
        });
      });
    }
  });

  it("plays a funk in sixteenths, every second one a little late", () => {
    const { chords, key: at } = jamSong("funk", key(A, true), "dorian-vamp");
    const places = new Set(FUNK.flatMap((_, round) => funkRound(chords.map((c) => c.symbol), at, round).map((n) => (n.at % 1).toFixed(3))));
    expect([...places].sort()).toEqual(["0.000", (0.25 + LEAN).toFixed(3), "0.500", (0.75 + LEAN).toFixed(3)]);
  });

  it("builds a funk up: the drums and the bass alone, then a player more in each part, and a break with no chord on the scratch guitar", () => {
    const { chords, key: at } = jamSong("funk", key(A, true), "dorian-vamp");
    const rounds = FUNK.map((_, i) => funkRound(chords.map((c) => c.symbol), at, i));
    const players = rounds.map((r) => [...new Set(r.map((n) => n.player))].sort().join(" "));
    expect(players[0]).toBe("bass drums");
    expect(players[1]).toBe("bass drums scratch");
    expect(players[2]).toBe("bass drums line scratch");
    expect(players[3]).toBe("bass drums keys line scratch");
    expect(players[4]).toBe("bass clav drums keys line scratch");
    expect(players[9]).toBe("bass clav drums keys line organ scratch");
    const chordsOf = (i: number): number => rounds[i]!.filter((n) => n.player === "scratch" && n.how !== "dead").length;
    expect(chordsOf(FUNK.findIndex((r) => r.name === "Break"))).toBe(0);
    expect(chordsOf(4)).toBeGreaterThan(chordsOf(1));
    expect(rounds[5]).not.toEqual(rounds[4]);
  });

  it("gives the piano the color a chord has in the key", () => {
    const classes = A_MINOR.chords.map((c) => voicingOf(c.symbol, A_MINOR.key).right.map((m) => m % 12).sort((a, b) => a - b));
    // A minor seventh, F major seventh, C with its ninth, and a plain G.
    expect(classes[0]).toContain(7);
    expect(classes[3]).toEqual([2, 7, 11]);
  });
});
