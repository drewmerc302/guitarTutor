import { describe, expect, test } from "vitest";
import type { AudioSources, SongBand, Timeline } from "@gt/contracts";
import { importScore } from "@gt/importers";
import { compile, songBand } from "@gt/timeline";
import { bandEvents, planWindow } from "../src/index.js";

/** Two bars, the first repeated: a guitar, a bass that slides, a rhythm guitar that strums, drums, and an empty track. */
const TEX = `\\title "Row Them Home"
\\tempo 120
\\track "Guitar"
\\staff {tabs}
\\tuning (E4 B3 G3 D3 A2 E2)
\\ro 5.3.4 7.3.4 5.2.4 7.2.4
| \\rc 2 5.1.1
\\track "Bass"
\\staff {tabs}
\\tuning (G2 D2 A1 E1)
0.4{ss}.2 5.4.2
| 3.4.1
\\track "Rhythm"
\\staff {tabs}
\\tuning (E4 B3 G3 D3 A2 E2)
(0.1 0.2 0.3 2.4 2.5 0.6).1{bd}
| r.1
\\track "Drums"
\\staff {score}
\\instrument percussion
\\articulation defaults
KickHit.4 SnareHit.4 KickHit.4 (SnareHit HiHatOpen).4
| CrashHighHit.1
\\track "Click"
\\staff {tabs}
\\tuning (E4 B3 G3 D3 A2 E2)
r.1
| r.1
`;

function made(name = "Guitar"): { timeline: Timeline; band: SongBand | undefined } {
  const read = importScore(new TextEncoder().encode(TEX), { filename: "x.atex" });
  if (!read.ok) throw new Error(read.reason);
  const { score } = read.value;
  const id = score.tracks.find((t) => t.name.startsWith(name))?.id ?? "";
  const before = JSON.stringify(score);
  const timeline = compile(score, id);
  if (!timeline.ok) throw new Error(timeline.reason);
  const band = songBand(score, id);
  expect(JSON.stringify(score)).toBe(before);
  return { timeline: timeline.value, band };
}

const Q = 960;

describe("the other tracks of a song", () => {
  test("are all there but the chosen one and an empty one, each on its instrument, with the repeat played out", () => {
    const { band } = made();
    expect(band?.tracks.map((t) => [t.voice, t.notes.length])).toEqual([["bass", 6], ["guitar", 12]]);
    // Bars 1 and 2, then both again.
    expect(band?.drums.map((h) => [h.tick / Q, h.key])).toEqual([0, 8].flatMap((bar) => [[bar, 35], [bar + 1, 38], [bar + 2, 35], [bar + 3, 38], [bar + 3, 46], [bar + 4, 49]]));
  });

  test("are those of the track that is chosen: with the bass chosen the guitar plays along", () => {
    expect(made("Bass").band?.tracks.map((t) => t.voice)).toEqual(["guitar", "guitar"]);
  });

  test("join from window to window, wrap in a loop and slow down as the chosen track does", () => {
    const { timeline, band } = made();
    if (band === undefined) throw new Error("no band");
    const bar = 4 * Q;
    const sources: AudioSources = { timeline, band, speed: 0.5, loop: { a: 0, b: bar } };
    const whole = bandEvents(sources, { t0: 0, t1: 8 });
    const parts = Array.from({ length: 80 }, (_, i) => bandEvents(sources, { t0: i / 10, t1: (i + 1) / 10 })).flat();
    expect(parts).toEqual(whole);
    // A bar of 2 s at 120 takes 4 at half speed: two passes, and nothing sounds past the loop's end.
    const kicks = whole.filter((e) => e.voice === "drum" && e.key === 35).map((e) => e.time);
    expect(kicks).toEqual([0, 2, 4, 6]);
    for (const e of whole) if (e.voice === "guitar") expect((e.time % 4) + e.duration).toBeLessThanOrEqual(4 + 1e-9);
  });

  test("say whose they are, bend and slide, and bring their own stroke", () => {
    const { timeline, band } = made();
    if (band === undefined) throw new Error("no band");
    const events = planWindow({ timeline, band, speed: 1 }, 0, 2);
    const bass = events.filter((e) => e.voice === "guitar" && e.band?.voice === "bass");
    expect(bass).toHaveLength(2);
    expect(bass[0]).toMatchObject({ midi: 28, band: { track: 0 }, pitchAutomation: {} });
    const strum = events.flatMap((e) => (e.voice === "guitar" && e.band?.track === 1 ? [e.band.strum?.index] : []));
    expect([...strum].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(events.filter((e) => e.voice === "guitar" && e.band === undefined)).toHaveLength(4);
  });
});
