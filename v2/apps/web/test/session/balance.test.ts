import { describe, expect, it } from "vitest";
import { balanceFrom, balanceGains, balanceWords } from "../../src/session/balance";
import { storedPieceOf } from "../../src/session/storage/validate";
import { MIXED_TRACKS, ONE_AND_EMPTY } from "../play/support/tracks";
import { sessionRig, textFile, type SessionRig } from "./rig";

describe("the balance of my part and the band", () => {
  it("leaves both as they are in the middle, and takes one side down to nothing towards an end", () => {
    expect([0, 25, 50, 75, 100].map(balanceGains)).toEqual([
      { mine: 1, others: 0 },
      { mine: 1, others: 0.25 },
      { mine: 1, others: 1 },
      { mine: 0.25, others: 1 },
      { mine: 0, others: 1 },
    ]);
  });

  it("reads a kept value, and is even for one that makes no sense", () => {
    expect([balanceFrom("0"), balanceFrom("35"), balanceFrom("100")]).toEqual([0, 35, 100]);
    for (const bad of [null, "", "-5", "101", "37", "both"]) expect(balanceFrom(bad)).toBe(50);
  });

  it("is said in words", () => {
    expect([0, 25, 50, 75, 100].map(balanceWords)).toEqual(["Only my part", "Band at 50%", "Even", "My part at 50%", "Only the band"]);
  });
});

async function opened(rig: SessionRig, piece: { name: string; text: string }): Promise<string> {
  const { commands } = rig.session.library;
  expect(await commands.importFile(textFile(`${piece.name}.atex`, piece.text))).toMatchObject({ ok: true });
  const added = await commands.acceptImport();
  if (!added.ok || added.id === undefined) throw new Error("not added");
  expect(await rig.session.play.commands.openItem(added.id)).toEqual({ ok: true });
  return added.id;
}

describe("a song with other tracks", () => {
  it("plays them with the chosen one, through the balance; a song without any has none", async () => {
    const rig = await sessionRig();
    await opened(rig, MIXED_TRACKS);
    expect(rig.session.play.getState().band).toBe(true);
    rig.session.play.commands.play();
    rig.world.advance(1500);
    const calls = rig.sink.schedules().filter((c) => c.events.some((e) => e.voice === "guitar"));
    expect(calls.every((c) => c.balance)).toBe(true);
    const tracks = new Set(calls.flatMap((c) => c.events.map((e) => (e.voice === "guitar" ? (e.band?.track ?? "mine") : e.voice))));
    // The vocal line, the bass and the second guitar; the click track is empty.
    expect([...tracks].map(String).sort()).toEqual(["0", "1", "2", "mine"]);

    const alone = await sessionRig();
    await opened(alone, ONE_AND_EMPTY);
    expect(alone.session.play.getState().band).toBe(false);
    alone.session.play.commands.play();
    alone.world.advance(1500);
    expect(alone.sink.schedules().some((c) => c.balance)).toBe(false);
  });

  it("that was made ready before there was a band is made ready again, and one with a single track is not", () => {
    const old = { version: 1, trackId: "t0s0", piece: {} };
    expect(storedPieceOf(old, "t0s0")).toBeUndefined();
    const piece = { timeline: { ppq: 960, trackId: "t0s0", endTick: 1, confidence: {}, tempo: { points: [] }, bars: [], events: [], groups: [], chords: [], hands: [], instrument: { capo: 0, frets: 24, tuning: [64] } }, track: [], resolved: [], key: { tonic: { letter: "C", accidental: 0 }, mode: "ionian" } };
    expect(storedPieceOf({ ...old, piece }, "t0s0")).toBeUndefined();
    expect(storedPieceOf({ ...old, piece }, "t0s0", true)).toEqual(piece);
    // A band that makes no sense is left out, not the piece.
    expect(storedPieceOf({ ...old, version: 2, piece: { ...piece, others: { tracks: "all" } } }, "t0s0")).toEqual(piece);
    // One without a timing is made again for its pace, once.
    expect(storedPieceOf({ ...old, version: 2, piece }, "t0s0", true, false)).toBeUndefined();
    expect(storedPieceOf({ ...old, version: 3, piece }, "t0s0", true, false)).toEqual(piece);
  });
});
