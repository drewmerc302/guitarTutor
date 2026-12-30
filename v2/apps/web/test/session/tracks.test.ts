import { describe, expect, it } from "vitest";
import { createMemoryStorage } from "../../src/session/storage/memory";
import type { SongItem } from "../../src/session/storage/types";
import { LEAD_AND_BASS, MIXED_TRACKS, ONE_AND_EMPTY } from "../play/support/tracks";
import { must, sessionRig, textFile, type SessionRig } from "./rig";

type Piece = { name: string; text: string };

/** The id of a track of the file being added, by its name. */
const importedId = (r: SessionRig, name: string): string => r.session.library.getState().importing.vm.report?.tracks.find((t) => t.name === name)?.id ?? "";

/** Adds a file the way the Library does, and says how: alone (it opens), or one of several (quiet). */
async function add(r: SessionRig, piece: Piece, how: "open" | "quiet" | "plain" = "quiet", touch?: string): Promise<string> {
  const { commands } = r.session.library;
  must(await commands.importFile(textFile(`${piece.name}.atex`, piece.text)));
  if (touch !== undefined) commands.chooseTrack(importedId(r, touch));
  const added = await commands.acceptImport(how === "plain" ? undefined : how);
  must(added);
  if (added.id === undefined) throw new Error("no id");
  return added.id;
}

const state = (r: SessionRig) => r.session.play.getState();
const chosen = (r: SessionRig): string | undefined => state(r).tracks.find((t) => t.selected)?.name;
const idOf = (r: SessionRig, name: string): string => state(r).tracks.find((t) => t.name === name)?.id ?? "";

describe("which track a file is added on (UX-13a)", () => {
  it("is the web session's own pick, not the importer's: the first track with notes that reads as a guitar", async () => {
    const r = await sessionRig();
    const id = await add(r, MIXED_TRACKS, "plain");
    must(await r.session.play.commands.openItem(id));
    expect(chosen(r)).toBe("Guitar");
  });

  it("shows the list of the importer's tracks with notes first and the empty one last", async () => {
    const r = await sessionRig();
    must(await r.session.play.commands.openItem(await add(r, MIXED_TRACKS, "plain")));
    expect(state(r).tracks.map((t) => t.name)).toEqual(["Lead Vocal", "Bass", "Guitar", "Rhythm", "Click"]);
    expect(state(r).tracks.at(-1)).toMatchObject({ name: "Click", choosable: false });
  });
});

describe("the list on the first play of a file added with others (UX-13a)", () => {
  it("opens the first time and never again once it has been seen", async () => {
    const r = await sessionRig();
    const id = await add(r, MIXED_TRACKS);
    must(await r.session.play.commands.openItem(id));
    expect(state(r).trackPickerOpen).toBe(true);
    expect(chosen(r)).toBe("Guitar");
    r.session.play.commands.closeTrackPicker();
    must(await r.session.play.commands.openItem(id));
    expect(state(r).trackPickerOpen).toBe(false);
  });

  it("is remembered with the item: a later visit goes straight to the track", async () => {
    const storage = createMemoryStorage();
    const first = await sessionRig({ storage });
    const id = await add(first, MIXED_TRACKS);
    expect(((await storage.loadItems())[0] as SongItem).trackPending).toBe(true);
    must(await first.session.play.commands.openItem(id));
    await first.session.flush();
    expect(((await storage.loadItems())[0] as SongItem).trackPending).toBeUndefined();
    const later = await sessionRig({ storage });
    must(await later.session.play.commands.openItem(id));
    expect(state(later).trackPickerOpen).toBe(false);
  });

  it("does not open for a file added on its own, whose list was the confirm panel's", async () => {
    const r = await sessionRig();
    const id = await add(r, MIXED_TRACKS, "open");
    expect(state(r).itemId).toBe(id);
    expect(state(r).trackPickerOpen).toBe(false);
  });

  it("does not open for a file whose track was chosen before it was added", async () => {
    const r = await sessionRig();
    const id = await add(r, MIXED_TRACKS, "quiet", "Rhythm");
    must(await r.session.play.commands.openItem(id));
    expect(state(r).trackPickerOpen).toBe(false);
    expect(chosen(r)).toBe("Rhythm");
  });

  it("does not open for a file with one track to play", async () => {
    const r = await sessionRig();
    must(await r.session.play.commands.openItem(await add(r, ONE_AND_EMPTY)));
    expect(state(r).trackPickerOpen).toBe(false);
    expect(chosen(r)).toBe("Guitar");
  });

  it("does not open for an item stored before this change: it counts as chosen", async () => {
    const storage = createMemoryStorage();
    const first = await sessionRig({ storage });
    const id = await add(first, MIXED_TRACKS, "plain");
    const item = (await storage.loadItems())[0] as SongItem;
    expect(item.trackPending).toBeUndefined();
    const later = await sessionRig({ storage });
    must(await later.session.play.commands.openItem(id));
    expect(state(later).trackPickerOpen).toBe(false);
  });

  it("keeps the track that was chosen in Play for the next time", async () => {
    const storage = createMemoryStorage();
    const first = await sessionRig({ storage });
    const id = await add(first, MIXED_TRACKS);
    must(await first.session.play.commands.openItem(id));
    must(await first.session.play.commands.chooseTrack(idOf(first, "Rhythm")));
    await first.session.flush();
    const later = await sessionRig({ storage });
    must(await later.session.play.commands.openItem(id));
    expect(chosen(later)).toBe("Rhythm");
    expect(state(later).trackPickerOpen).toBe(false);
  });

  it("does not keep a track that was given up for the one that plays", async () => {
    const storage = createMemoryStorage();
    const first = await sessionRig({ storage });
    const id = await add(first, MIXED_TRACKS);
    must(await first.session.play.commands.openItem(id));
    const [was, other] = [idOf(first, "Guitar"), idOf(first, "Rhythm")];
    const given = first.session.play.commands.chooseTrack(other);
    must(await first.session.play.commands.chooseTrack(was));
    expect(await given).toMatchObject({ ok: false });
    await first.session.flush();
    const later = await sessionRig({ storage });
    must(await later.session.play.commands.openItem(id));
    expect(chosen(later)).toBe("Guitar");
  });

  it("cannot choose a track with no notes while another has them", async () => {
    const r = await sessionRig();
    const id = await add(r, MIXED_TRACKS, "plain");
    must(await r.session.play.commands.openItem(id));
    expect(await r.session.play.commands.chooseTrack(idOf(r, "Click"))).toMatchObject({ ok: false });
    expect(chosen(r)).toBe("Guitar");
    r.session.library.commands.cancelImport();
    must(await r.session.library.commands.importFile(textFile("m.atex", MIXED_TRACKS.text)));
    r.session.library.commands.chooseTrack(importedId(r, "Click"));
    expect(r.session.library.getState().importing.vm.tracks.find((t) => t.selected)?.label).toMatch(/^Guitar,/);
  });
});

describe("changing the track while a piece plays (UX-13b)", () => {
  async function playingLead(): Promise<SessionRig & { id: string }> {
    const r = await sessionRig();
    const id = await add(r, LEAD_AND_BASS, "open");
    return { ...r, id };
  }

  it("opens the list without stopping the piece, which goes on under it", async () => {
    const r = await playingLead();
    const { commands } = r.session.play;
    commands.play();
    r.world.seconds(1);
    commands.openTrackPicker();
    expect(state(r).trackPickerOpen).toBe(true);
    expect(state(r).transport?.playing).toBe(true);
    const bar = state(r).transport?.bar ?? 0;
    r.world.seconds(1);
    expect(state(r).transport?.playing).toBe(true);
    expect(state(r).transport?.bar).toBeGreaterThanOrEqual(bar);
  });

  it("keeps playing at the same point, with the same speed and loop", async () => {
    const r = await playingLead();
    const { commands } = r.session.play;
    commands.setSpeed(0.5);
    commands.setLoopBars(3, 5);
    commands.seekBar(4);
    commands.play();
    r.world.seconds(1);
    const before = state(r).transport;
    expect(before?.playing).toBe(true);
    must(await commands.chooseTrack(idOf(r, "Bass")));
    const after = state(r);
    expect(chosen(r)).toBe("Bass");
    expect(after.trackPickerOpen).toBe(false);
    expect(after.transport).toMatchObject({ playing: true, speed: 0.5, loop: { fromBar: 3, toBar: 5 } });
    expect(after.transport?.bar).toBeGreaterThanOrEqual(3);
    expect(after.transport?.bar).toBeLessThanOrEqual(5);
    r.world.seconds(1);
    expect(state(r).transport?.playing).toBe(true);
    expect(r.session.play.frame.get()?.tick ?? 0).toBeGreaterThan(0);
  });

  it("goes on from the bar it was in, not from the start, and without a count-in", async () => {
    const r = await playingLead();
    const { commands } = r.session.play;
    r.session.shell.commands.dismissToast();
    commands.seekBar(6);
    commands.play();
    r.world.seconds(0.5);
    must(await commands.chooseTrack(idOf(r, "Bass")));
    expect(state(r).transport?.bar).toBe(6);
    expect(state(r).transport?.playing).toBe(true);
    expect(r.session.play.frame.get()?.tick ?? -1).toBeGreaterThanOrEqual(0);
  });

  it("keeps a paused piece paused at the same point", async () => {
    const r = await playingLead();
    const { commands } = r.session.play;
    commands.seekBar(4);
    must(await commands.chooseTrack(idOf(r, "Bass")));
    expect(state(r).transport).toMatchObject({ playing: false, bar: 4 });
    expect(chosen(r)).toBe("Bass");
  });

  it("does not reload for the track that is already playing", async () => {
    const r = await playingLead();
    const { commands } = r.session.play;
    commands.seekBar(5);
    commands.play();
    r.world.seconds(1);
    commands.openTrackPicker();
    must(await commands.chooseTrack(idOf(r, "Lead guitar")));
    expect(state(r)).toMatchObject({ trackPickerOpen: false });
    expect(state(r).transport?.playing).toBe(true);
    expect(state(r).transport?.bar).toBeGreaterThanOrEqual(5);
  });
});
