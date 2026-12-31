import type { BackingPlan, ChordSymbol, Groove, StrumPattern } from "@gt/contracts";
import { chordPcs, parseChord, pc } from "@gt/theory";
import { describe, expect, it } from "vitest";
import { GROOVES, backing } from "../../src/backing/index.js";

function chord(text: string): ChordSymbol {
  const r = parseChord(text);
  if (!r.ok) throw new Error(text);
  return r.value;
}

const silent = { frets: [], fingers: [], barres: [], baseFret: 1, toneRoles: [], omitted: [], source: "generated" as const, difficulty: 0 };
const beatsOf = ({ meter: [n, unit] }: Groove): number => (unit === 8 ? n / 3 : n);
const barOf = (g: Groove): number => (g.meter[1] === 8 ? 1440 : 960) * beatsOf(g);

/** One bar of each chord, as a band plays it. */
function play(g: Groove, names: readonly string[], firstBar = 0, seed = 0, beats = beatsOf(g)): BackingPlan {
  const strum: StrumPattern = { meter: g.meter, slotsPerBeat: 2, swing: 50, bars: [".".repeat(beatsOf(g) * 2)], tripletHand: "alternate" };
  const r = backing({ meter: g.meter, chords: names.map((n) => ({ chord: chord(n), beats })) }, g, { strum, voicings: names.map(() => silent), instrument: { tuning: [], capo: 0, frets: 22 }, seed, played: { firstBar } });
  if (!r.ok) throw new Error(r.reason);
  return r.value;
}

const groove = (id: string): Groove => {
  const g = GROOVES.find((x) => x.id === id);
  if (g === undefined) throw new Error(id);
  return g;
};
const TWELVE = ["A7", "D7", "A7", "A7", "D7", "D7", "A7", "A7", "E7", "D7", "A7", "E7"];
/** The hits of one bar, from its start. */
const bar = (p: BackingPlan, g: Groove, n: number) => p.drums.filter((h) => Math.floor(h.tick / barOf(g)) === n).map((h) => ({ ...h, tick: h.tick - n * barOf(g) }));

describe("a played backing", () => {
  it("keeps every hit and note in its bar, in order and at a strength from 0 to 1, with every groove and length", () => {
    for (const g of GROOVES)
      for (const bars of [1, 2, 4, 7, 8, 12, 16]) {
        const p = play(g, Array.from({ length: bars }, (_, i) => TWELVE[i % 12] as string));
        for (const list of [p.drums, p.bass]) {
          expect(list.map((x) => x.tick)).toEqual(list.map((x) => x.tick).sort((a, b) => a - b));
          for (const x of list) {
            expect(Number.isInteger(x.tick) && x.tick >= 0 && x.tick < bars * barOf(g), g.id).toBe(true);
            expect(x.velocity).toBeGreaterThan(0);
            expect(x.velocity).toBeLessThanOrEqual(1);
          }
        }
        p.bass.forEach((n, i) => {
          expect(n.midi >= 28 && n.midi <= 39, `${g.id}: ${String(n.midi)}`).toBe(true);
          expect(n.duration).toBeGreaterThan(0);
          expect(n.tick + n.duration, g.id).toBeLessThanOrEqual(p.bass[i + 1]?.tick ?? bars * barOf(g));
        });
      }
  });

  it("starts every bar on time, with the root of its chord", () => {
    for (const g of GROOVES) {
      const p = play(g, TWELVE);
      TWELVE.forEach((name, i) => {
        const at = p.bass.find((n) => n.tick === i * barOf(g));
        expect((at?.midi ?? 0) % 12, `${g.id}, bar ${String(i + 1)}`).toBe(pc(chord(name).root));
        expect(bar(p, g, i).some((h) => h.piece === "kick" && h.tick === 0)).toBe(true);
      });
    }
  });

  it("plays roots, tones of the chord, and a half step into the next chord", () => {
    const names = ["Am", "Bdim", "Caug", "F", "G", "G", "E7", "Am"];
    for (const g of GROOVES)
      for (const n of play(g, names).bass) {
        const at = Math.floor(n.tick / barOf(g));
        const { root, quality } = chord(names[at] as string);
        const next = pc(chord(names[(at + 1) % names.length] as string).root);
        const allowed = [...chordPcs({ root, quality }), (next + 11) % 12, (next + 1) % 12, next];
        expect(allowed, `${g.id}, bar ${String(at + 1)}`).toContain(n.midi % 12);
      }
  });

  it("follows two chords in a bar", () => {
    const p = play(groove("rock"), ["C", "G", "C", "G"], 0, 0, 2);
    for (const [i, root] of [0, 7, 0, 7].entries()) expect((p.bass.find((n) => n.tick >= i * 1920)?.midi ?? -1) % 12).toBe(root);
  });

  it("fills the end of the form: over the toms with a crash after it when it is long, on the snare when it is short, not at all in a loop of two bars", () => {
    const g = groove("rock");
    const keys = (bars: number) => play(g, TWELVE.slice(0, bars)).drums.map((h) => h.key);
    const long = play(g, TWELVE);
    expect(bar(long, g, 11).filter((h) => h.tick >= 2880 && h.piece !== "kick").map((h) => h.key)).toEqual([undefined, undefined, 48, 45]);
    expect(bar(long, g, 0).filter((h) => h.key === 49)).toHaveLength(1);
    expect(keys(12).filter((k) => k === 49)).toHaveLength(1);
    expect(keys(4)).not.toContain(48);
    expect(bar(play(g, TWELVE.slice(0, 4)), g, 3).filter((h) => h.piece === "snare" && h.tick >= 3300)).toHaveLength(2);
    expect(keys(2).every((k) => k === undefined)).toBe(true);
    // The quiet beat stays quiet.
    expect(play(groove("soft"), TWELVE).drums.every((h) => h.key === undefined && h.velocity < 0.8)).toBe(true);
  });

  it("plays each bar alike wherever the round is entered, and another way with another seed", () => {
    for (const g of GROOVES) {
      const whole = play(g, TWELVE);
      const later = play(g, [...TWELVE.slice(5), ...TWELVE.slice(0, 5)], 5);
      for (let i = 0; i < 12; i++) expect(bar(later, g, i).map(({ tick, piece, key }) => [tick, piece, key]), g.id).toEqual(bar(whole, g, (i + 5) % 12).map(({ tick, piece, key }) => [tick, piece, key]));
      expect(play(g, TWELVE)).toEqual(whole);
      expect(play(g, TWELVE, 0, 1)).not.toEqual(whole);
    }
  });
});
