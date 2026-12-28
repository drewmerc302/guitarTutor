import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlayScreen } from "../../src/screens/play";
import { barAtPlace, mapNumbers } from "../../src/screens/play/SongMap";
import { SessionProvider, usePlay, type LibraryRow, type PlayState, type ScreenSession } from "../../src/session";
import { all, parse, part, type Tag } from "../neck/support/markup";
import { fakeSession, type FakeOptions } from "../session/fake";
import { BLUES, importFixture, must, sessionRig, textFile, type SessionRig } from "../session/rig";
import { BASS, CHORDS, LONG_TITLE, ONE_BAR } from "./support/pieces";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A rig with a piece open in the player. */
async function playing(piece: string | { name: string; text: string } = BLUES): Promise<SessionRig> {
  const r = await sessionRig();
  let id: string;
  if (typeof piece === "string") id = await importFixture(r, piece);
  else {
    must(await r.session.library.commands.importFile(textFile(`${piece.name}.atex`, piece.text)));
    const added = await r.session.library.commands.acceptImport();
    must(added);
    id = added.id ?? "";
  }
  must(await r.session.play.commands.openItem(id));
  return r;
}

const draw = (session: ScreenSession): Tag => parse(renderToStaticMarkup(createElement(SessionProvider, { session }, createElement(PlayScreen))));

/** The same piece with some of the Play state set by hand. */
async function shown(rig: SessionRig, play: Partial<PlayState>, options: Omit<FakeOptions, "from" | "state"> = {}): Promise<Tag> {
  const fake = await fakeSession({ from: rig.session, state: { play }, ...options });
  return draw(fake.session);
}

const words = (tag: Tag): string => tag.text + tag.children.map(words).join("");
const buttons = (tag: Tag): string[] => all(tag, (t) => t.name === "button").map((b) => (b.attrs["aria-label"] ?? words(b)).trim());
const withName = (tag: Tag, name: string): Tag[] => all(tag, (t) => t.attrs["aria-label"] === name);
/** The toggles (UX-01a): a box with its name, and those that are on. */
const toggleLabels = (tag: Tag): Tag[] => all(tag, (t) => t.name === "label" && t.children.some((c) => c.name === "input" && c.attrs.type === "checkbox"));
/** The name a toggle is heard by: its words, then its state ("Loopoff"); the state is cut off here. */
const nameOf = (label: Tag): string => words(label).replace(/(on|off)$/, "").trim();
const toggles = (tag: Tag): string[] => toggleLabels(tag).map(nameOf);
const onToggles = (tag: Tag): string[] => toggleLabels(tag).filter((l) => l.children.some((c) => c.name === "input" && c.attrs.checked !== undefined)).map(nameOf);
/** The options of the choice with this legend. */
const optionsOf = (tag: Tag, legend: string): string[] =>
  all(tag, (t) => t.name === "fieldset" && t.children.some((c) => c.name === "legend" && words(c) === legend)).flatMap((f) =>
    all(f, (t) => t.name === "span" && t.attrs.class === undefined).map(words),
  );
const outputs = (tag: Tag): string[] => all(tag, (t) => t.name === "output").map(words);
const transportOf = (tag: Tag): Tag => all(tag, (t) => t.attrs.role === "group" && t.attrs["aria-label"] === "Transport")[0] as Tag;
/** What a screen reader is told about without being asked: the explicit live regions. */
const regions = (tag: Tag): Tag[] => all(tag, (t) => t.attrs.role === "status" || t.attrs.role === "alert" || t.attrs["aria-live"] !== undefined);

// ---------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------

describe("Play: when nothing is on the neck", () => {
  it("says how to add a song, with the file button there, when the Library is empty", async () => {
    const { session } = await sessionRig();
    const out = draw(session);
    expect(words(out)).toMatch(/A tab scrolls past while the neck shows where your fingers go/);
    expect(buttons(out)).toContain("Add a file");
    expect(buttons(out)).not.toContain("Open the Library");
    expect(all(out, (t) => t.name === "svg" && t.attrs["data-neck"] !== undefined)).toHaveLength(0);
  });

  /** A row of the Library as the session lists it, newest added first. */
  const row = (id: string, title: string, kind: "song" | "progression" | "exercise" | "lens", lastPlayed: string | null, artist: string | null = null): LibraryRow => ({
    id,
    kind,
    title,
    artist,
    source: kind === "song" ? "Guitar Pro" : "Progression",
    bestBpm: null,
    lastPlayed: lastPlayed as LibraryRow["lastPlayed"],
    warning: false,
  });
  const listed = async (rows: LibraryRow[], status: "loading" | "ready" = "ready"): Promise<Tag> => {
    const { session } = await sessionRig();
    const fake = await fakeSession({ from: session, state: { library: { status, rows, total: rows.length } } });
    return draw(fake.session);
  };
  const opens = (out: Tag): string[] => buttons(out).filter((b) => b.startsWith("Open "));

  it("lists the songs of the Library, the one played last first, then the newest added, each opened with one press", async () => {
    // The session gives them newest added first.
    const out = await listed([
      row("d", "Never played", "song", null),
      row("c", "Played today, added later", "song", "2026-12-20", "Band C"),
      row("b", "Long ago", "song", "2026-12-01"),
      row("a", "Played today, added first", "song", "2026-12-20"),
    ]);
    expect(opens(out)).toEqual(["Open Played today, added later, Band C", "Open Played today, added first", "Open Long ago", "Open Never played"]);
    expect(buttons(out)).toContain("Add a file");
    expect(words(out)).toMatch(/Played 2026-12-20/);
    expect(words(out)).toMatch(/Not played yet/);
  });

  it("lists progressions and exercises under their own heading, and leaves saved lenses to Explore", async () => {
    const out = await listed([row("p", "I IV V in A", "progression", null), row("l", "My lens", "lens", null), row("s", "A song", "song", null), row("e", "Pick and hammer", "exercise", "2026-12-02")]);
    const headings = all(out, (t) => t.name === "h2").map(words);
    expect(headings).toEqual(["Songs", "Progressions and exercises"]);
    expect(opens(out)).toEqual(["Open A song", "Open Pick and hammer", "Open I IV V in A"]);
  });

  it("shows no empty-Library line before the Library has been read", async () => {
    const out = await listed([], "loading");
    expect(words(out)).not.toMatch(/A tab scrolls past/);
    expect(opens(out)).toEqual([]);
  });

  it("has the screen and its status region while a piece loads, with Opening written a moment later (the browser spec watches that)", async () => {
    const { session } = await sessionRig();
    const fake = await fakeSession({ from: session, state: { play: { status: "loading" } } });
    const out = draw(fake.session);
    expect(words(out)).toMatch(/Play/);
    expect(regions(out).filter((t) => t.attrs.role === "status")).toHaveLength(1);
  });

  it("gives the reason in plain words when a piece could not be opened, and a way out", async () => {
    const { session } = await sessionRig();
    const fake = await fakeSession({ from: session, state: { play: { status: "failed", message: "That song is no longer in your Library." } } });
    const out = draw(fake.session);
    expect(words(out)).toContain("That song is no longer in your Library.");
    expect(buttons(out)).toContain("Add a file");
  });
});

describe("Play: a piece is open", () => {
  it("shows the title, the bar and the key in the header, and the neck options are behind More", async () => {
    const r = await playing();
    const out = draw(r.session);
    const title = all(out, (t) => t.name === "h1");
    expect(title.map(words)).toEqual(["Minor blues in B"]);
    const header = all(out, (t) => t.name === "header")[0] as Tag;
    expect(words(header)).toMatch(/Bar 1 of 12/);
    expect(words(header)).toContain(r.session.play.getState().keyLabel ?? "no key");
    expect(buttons(header)).not.toContain("Neck options");
    expect(buttons(transportOf(out))).toContain("More, count-in: off");
    expect(buttons(header)).not.toContain("Stand view");
  });

  it("puts Stage in the transport, where a hand that has pressed play can reach it", async () => {
    const r = await playing();
    const bar = transportOf(draw(r.session));
    expect(buttons(bar)).toContain("Stand view");
  });

  it("names the chord and shows the form grid when the piece has chords and 12 to 32 bars", async () => {
    const r = await playing(CHORDS);
    const out = draw(r.session);
    const header = all(out, (t) => t.name === "header")[0] as Tag;
    expect(words(header)).toMatch(/Chord\s*Bm/);
    const cells = all(out, (t) => t.attrs["data-part"] === "form-cell");
    expect(cells).toHaveLength(12);
    expect(cells.map((c) => c.attrs["aria-label"])).toEqual(
      ["Bm", "Bm", "Bm", "Bm", "Em", "Em", "Bm", "Bm", "F#m", "Em", "Bm", "F#m"].map((c, i) => `Bar ${i + 1}, ${c}`),
    );
    expect(cells.filter((c) => c.attrs["aria-current"] === "true")).toHaveLength(1);
  });

  it("leaves out the chord and the form grid for a piece without chords", async () => {
    const r = await playing();
    const out = draw(r.session);
    expect(part(out, "form-cell")).toHaveLength(0);
    expect(words(all(out, (t) => t.name === "header")[0] as Tag)).not.toMatch(/Chord/);
  });

  it("draws the tab ribbon over the whole piece, and the neck in Play mode", async () => {
    const r = await playing(CHORDS);
    const out = draw(r.session);
    const ribbon = all(out, (t) => t.attrs["data-form"] === "full");
    expect(ribbon).toHaveLength(1);
    const position = withName(out, "Position")[0] as Tag;
    expect(position.attrs["aria-valuetext"]).toBe("bar 1 of 12");
    const neck = all(out, (t) => t.name === "svg" && t.attrs["data-neck"] === "overprint");
    expect(neck).toHaveLength(1);
    expect(neck[0]?.attrs["data-mode"]).toBe("play");
  });

  it("names the pattern on the neck and offers to keep it, then to let it follow the music", async () => {
    const r = await playing();
    const out = draw(r.session);
    expect(words(out)).toContain("B minor pentatonic");
    expect(words(out)).toContain("Shape on the neck");
    expect(toggles(out)).toContain("Stay on this shape");
    expect(onToggles(out)).not.toContain("Stay on this shape");
    const pinned = await shown(r, { lens: { title: "B minor pentatonic, box 1 (E shape)", pinned: true } });
    expect(onToggles(pinned)).toContain("Stay on this shape");
  });

  it("has the transport in three groups, with the density's controls (DX-02, DX-09): Play and back, Speed, Loop, then More and Stand view", async () => {
    const r = await playing();
    const out = draw(r.session);
    const names = buttons(transportOf(out));
    // In this order: the yellow Play first, back second; the bar; the speed steps; Clear for the loop; More; Stand view.
    expect(names).toEqual(["Play", "Back to start", "Previous bar", "Bar 1 of 12", "Next bar", "\u2212 Decrease speed", "Speed 100%", "+ Increase speed", "50%", "75%", "100%", "Loop off", "Clear loop", "Bookmark", "More, count-in: off", "Stand view"]);
    // The loop is a field that opens its panel, no longer a toggle: nothing in the row is one.
    expect(toggles(transportOf(out))).toEqual([]);
    // No longer 56 px (DX-02, DX-09): every control of the transport is the density's; Stand view keeps its large ones.
    const big = all(transportOf(out), (t) => t.name === "button" && /op-button-large/.test(t.attrs.class ?? "")).map(words);
    expect(big).toEqual([]);
    // The speed says its new value when it is changed; the bar, which moves by itself while playing, says nothing.
    expect(outputs(out)).toEqual(["100%"]);
    expect(words(out)).toContain("Bar 1 of 12");
    expect(words(out)).toMatch(/120 bpm/);
    // What is behind More is not drawn until More is open.
    for (const legend of ["Count-in", "Play by"]) expect(optionsOf(out, legend)).toEqual([]);
    expect(buttons(out)).not.toContain("\u2212 Decrease bar");
    // Clear has nothing to clear: it keeps its place and does nothing.
    const clear = all(transportOf(out), (t) => t.name === "button" && t.attrs["aria-label"] === "Clear loop")[0] as Tag;
    expect(clear.attrs["aria-disabled"]).toBe("true");
  });

  it("says Pause while playing, names the loop's bars on the loop's field, and reads back to the loop's start", async () => {
    const r = await playing();
    const t = r.session.play.getState().transport;
    if (t === null) throw new Error("no transport");
    const out = await shown(r, { transport: { ...t, playing: true, loop: { fromBar: 2, toBar: 3, fromTick: 3840, toTick: 11520 } } });
    expect(buttons(out)).toContain("Pause");
    expect(buttons(out)).not.toContain("Play");
    expect(buttons(out)).toContain("Loop bars 2 to 3");
    expect(words(out)).toContain("bars 2 to 3");
    expect(buttons(out)).toContain("To loop start");
    expect(buttons(out)).not.toContain("Back to start");
    const clear = all(transportOf(out), (x) => x.name === "button" && x.attrs["aria-label"] === "Clear loop")[0] as Tag;
    expect(clear.attrs["aria-disabled"]).toBeUndefined();
  });

  it("shows the speed when it is not full: the preset that is chosen is checked, and any other speed stands alone between the steps", async () => {
    const r = await playing();
    const t = r.session.play.getState().transport;
    if (t === null) throw new Error("no transport");
    const checked = (tag: Tag): string[] => all(tag, (x) => x.name === "button" && x.attrs["aria-pressed"] === "true" && /^(50|75|100)%$/.test(words(x))).map(words);
    expect(checked(draw(r.session))).toEqual(["100%"]);
    const slow = await shown(r, { transport: { ...t, speed: 0.75 } });
    expect(checked(slow)).toEqual(["75%"]);
    expect(outputs(slow)).toEqual(["75%"]);
    const between = await shown(r, { transport: { ...t, speed: 0.6 } });
    expect(checked(between)).toEqual([]);
    expect(outputs(between)).toEqual(["60%"]);
  });

  it("keeps everything that moves the piece within reach while it plays, and the neck options with it: nothing in the transport is put away", async () => {
    const r = await playing();
    const t = r.session.play.getState().transport;
    if (t === null) throw new Error("no transport");
    const running = await shown(r, { transport: { ...t, playing: true } });
    expect(all(transportOf(running), (x) => x.attrs.inert !== undefined)).toEqual([]);
    expect(buttons(transportOf(running))).toEqual(["Pause", "Back to start", "Previous bar", "Bar 1 of 12", "Next bar", "\u2212 Decrease speed", "Speed 100%", "+ Increase speed", "50%", "75%", "100%", "Loop off", "Clear loop", "Bookmark", "More, count-in: off", "Stand view"]);
    expect(toggles(transportOf(running))).toEqual([]);
  });

  it("says the count-in on More's second line, so that it is never out of sight", async () => {
    const r = await playing();
    const t = r.session.play.getState().transport;
    if (t === null) throw new Error("no transport");
    const more = (tag: Tag): Tag => all(transportOf(tag), (x) => x.name === "button" && (x.attrs["aria-label"] ?? "").startsWith("More"))[0] as Tag;
    expect(words(more(draw(r.session)))).toMatch(/More\s*count-in: off/);
    expect(words(more(await shown(r, { transport: { ...t, countIn: 1 } })))).toMatch(/count-in: 1 bar/);
    expect(words(more(await shown(r, { transport: { ...t, countIn: 2 } })))).toMatch(/count-in: 2 bars/);
  });

  it("never writes an em-dash", async () => {
    const r = await playing(CHORDS);
    expect(renderToStaticMarkup(createElement(SessionProvider, { session: r.session }, createElement(PlayScreen)))).not.toContain("\u2014");
  });

  it("shows the long title in full", async () => {
    const r = await playing(LONG_TITLE);
    const title = words(all(draw(r.session), (t) => t.name === "h1")[0] as Tag);
    expect(title).toBe("Variations on a minor blues theme for solo guitar, second movement, slow and with feeling, revised edition");
  });

  it("copes with a piece of one bar", async () => {
    const r = await playing(ONE_BAR);
    const out = draw(r.session);
    expect(words(all(out, (t) => t.name === "header")[0] as Tag)).toMatch(/Bar 1 of 1/);
    expect(part(out, "form-cell")).toHaveLength(0);
    expect(withName(out, "Position")[0]?.attrs["aria-valuetext"]).toBe("bar 1 of 1");
  });

  it("draws as many tab lines as the track has strings: a bass, and a seven-string", async () => {
    const bass = draw((await playing(BASS)).session);
    expect(part(bass, "line")).toHaveLength(4);
    const seven = draw((await playing("seven-string")).session);
    expect(part(seven, "line")).toHaveLength(7);
    expect(all(seven, (t) => t.name === "svg" && t.attrs["data-neck"] !== undefined)).toHaveLength(1);
  });
});

const TWO = [
  { id: "0", name: "Lead guitar", label: "Lead guitar, 6 strings, 100 notes", strings: 6, noteCount: 100, isDefault: true, selected: true, choosable: true },
  { id: "1", name: "Rhythm guitar", label: "Rhythm guitar, 6 strings, 90 notes", strings: 6, noteCount: 90, isDefault: false, selected: false, choosable: true },
];

describe("Play: header actions", () => {
  it("offers the track picker only when the file has more than one track", async () => {
    const r = await playing();
    const none = draw(r.session);
    expect(buttons(none).some((b) => b.startsWith("Track"))).toBe(false);
    const two = await shown(r, { tracks: TWO });
    expect(buttons(two)).toContain("Track: Lead guitar");
  });

  it("names the track on its button by its name alone, not with its strings and notes (UX-13a)", async () => {
    const r = await playing();
    const two = await shown(r, { tracks: TWO });
    const button = all(two, (t) => t.name === "button" && t.attrs["aria-label"] === "Track: Lead guitar")[0] as Tag;
    expect(words(button)).toContain("Lead guitar");
    expect(words(button)).not.toMatch(/strings|notes/);
  });

  it("never makes the track button inert, while it plays or not; the import notes still wait (UX-13b)", async () => {
    const r = await playing();
    const transport = r.session.play.getState().transport;
    if (transport === null) throw new Error("no transport");
    for (const playing of [false, true]) {
      const out = await shown(r, { tracks: TWO, warningCount: 1, transport: { ...transport, playing } });
      const track = all(out, (t) => t.name === "button" && t.attrs["aria-label"] === "Track: Lead guitar")[0] as Tag;
      expect(track.attrs["aria-disabled"], ).toBeUndefined();
      expect(track.attrs["aria-describedby"]).toBeUndefined();
      const notes = all(out, (t) => t.name === "button" && words(t).startsWith("Import notes"))[0] as Tag;
      expect(notes.attrs["aria-disabled"] === "true", ).toBe(playing);
    }
  });

  it("shows the import report when the item has warnings, and only then", async () => {
    const r = await playing();
    expect(buttons(draw(r.session)).some((b) => b.startsWith("Import notes"))).toBe(false);
    const warned = await shown(r, { warningCount: 2 });
    expect(buttons(warned)).toContain("Import notes (2)");
  });
});

// ---------------------------------------------------------------------------
// Fingers
// ---------------------------------------------------------------------------

describe("Play: fingers", () => {
  it("shows the finger legend, with 'Fingering: suggested' when the app worked the fingers out", async () => {
    const r = await playing();
    const suggested = await shown(r, { fingering: "suggested", colorByInForce: "finger" });
    expect(words(suggested)).toContain("Fingering: suggested");
    expect(all(suggested, (t) => t.attrs["aria-label"] === "Fingers")).toHaveLength(1);
    const written = await shown(r, { fingering: "written", colorByInForce: "finger" });
    expect(words(written)).not.toContain("Fingering: suggested");
    expect(all(written, (t) => t.attrs["aria-label"] === "Fingers")).toHaveLength(1);
  });

  it("falls back to role colours without the legend, and says so", async () => {
    const r = await playing();
    const out = await shown(r, { fingering: "suggested", colorByInForce: "role", neck: { camera: "follow", colorBy: "finger", lookahead: "next", depiction: "across" } });
    expect(all(out, (t) => t.attrs["aria-label"] === "Fingers")).toHaveLength(0);
    expect(words(out)).toMatch(/not sure of the fingering/i);
  });

  it("shows no legend when no fingers are known", async () => {
    const r = await playing();
    const out = await shown(r, { fingering: "none", colorByInForce: "role" });
    expect(all(out, (t) => t.attrs["aria-label"] === "Fingers")).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Step mode
// ---------------------------------------------------------------------------

describe("Play: Time and Step", () => {
  it("offers both when the timing can be trusted, and the buttons to step, the density's controls (DX-02, DX-09), when Step is on", async () => {
    const r = await playing();
    const t = r.session.play.getState().transport;
    if (t === null) throw new Error("no transport");
    const timed = draw(r.session);
    expect(buttons(timed)).not.toContain("Next note");
    const stepping = await shown(r, { transport: { ...t, clockMode: "step", enabled: { ...t.enabled, speed: false, "count-in": false } } });
    expect(buttons(stepping)).toEqual(expect.arrayContaining(["Next note", "Back one note"]));
    const big = all(transportOf(stepping), (x) => x.name === "button" && /op-button-large/.test(x.attrs.class ?? "")).map(words);
    expect(big).toEqual([]);
    expect(buttons(stepping)).not.toContain("Increase speed");
  });

  it("offers only Step, with a short reason, when the timing cannot be trusted", async () => {
    const r = await playing();
    const t = r.session.play.getState().transport;
    if (t === null) throw new Error("no transport");
    const out = await shown(r, { transport: { ...t, clockMode: "step", enabled: { ...t.enabled, speed: false, "count-in": false, "clock-metric": false } } });
    expect(buttons(out)).toContain("Next note");
    expect(buttons(out)).not.toContain("Play");
  });
});

// ---------------------------------------------------------------------------
// Stage
// ---------------------------------------------------------------------------

describe("Play: Stage", () => {
  it("collapses the ribbon to one bar and shows the chords large, with the neck and the transport", async () => {
    const r = await playing(CHORDS);
    const out = await shown(r, { stage: true });
    expect(all(out, (t) => t.attrs["data-form"] === "compact")).toHaveLength(1);
    expect(all(out, (t) => t.attrs["data-form"] === "full")).toHaveLength(0);
    expect(withName(out, "Chord now")).toHaveLength(1);
    expect(withName(out, "Next chord")).toHaveLength(1);
    expect(all(out, (t) => t.name === "svg" && t.attrs["data-neck"] !== undefined)).toHaveLength(1);
    expect(buttons(transportOf(out))).toEqual(expect.arrayContaining(["Play", "Back to start", "Leave stand view"]));
    // Stage has its own few controls: no More there.
    expect(buttons(transportOf(out)).filter((b) => b.startsWith("More"))).toEqual([]);
  });

  it("keeps the title as a heading nobody sees, so that the screen has one, and the way out is the Stage button turned round", async () => {
    const r = await playing(CHORDS);
    const out = await shown(r, { stage: true });
    const heading = all(out, (t) => t.name === "h1");
    expect(heading.map(words)).toEqual(["Twelve bars with chords"]);
    expect(heading[0]?.attrs.class).toMatch(/\bplay-hidden\b/);
    expect(buttons(transportOf(out)).filter((b) => /stand view/i.test(b))).toEqual(["Leave stand view"]);
  });

  it("drops the header, the lens line, the form grid and the options", async () => {
    const r = await playing(CHORDS);
    const out = await shown(r, { stage: true });
    expect(all(out, (t) => t.name === "header")).toHaveLength(0);
    expect(part(out, "form-cell")).toHaveLength(0);
    expect(buttons(out)).not.toContain("Neck options");
    expect(buttons(out)).not.toContain("Stay on this shape");
    expect(buttons(out)).not.toContain("Stand view");
  });

  it("is still a neck, a bar and a transport for a piece without chords", async () => {
    const r = await playing();
    const out = await shown(r, { stage: true });
    expect(withName(out, "Chord now")).toHaveLength(0);
    expect(all(out, (t) => t.attrs["data-form"] === "compact")).toHaveLength(1);
    expect(buttons(out)).toContain("Play");
  });
});

// ---------------------------------------------------------------------------
// What a screen reader is told
// ---------------------------------------------------------------------------

describe("Play: announcements", () => {
  it("has one status region in every state, mounted before there is anything to say, and says nothing of its own about sound", async () => {
    const { session } = await sessionRig();
    const states: Partial<PlayState>[] = [{}, { status: "loading" }, { status: "failed", message: "That song is no longer in your Library." }];
    for (const play of states) {
      const fake = await fakeSession({ from: session, state: { play } });
      const out = draw(fake.session);
      expect(regions(out).filter((t) => t.attrs.role === "status"), JSON.stringify(play)).toHaveLength(1);
      expect(words(out)).not.toMatch(/sound/i);
    }
    const r = await playing(CHORDS);
    for (const stage of [false, true]) expect(regions(await shown(r, { stage })).filter((t) => t.attrs.role === "status")).toHaveLength(1);
  });

  it("has the status region empty when a piece starts to load: Opening goes into it a moment after it is there", async () => {
    const { session } = await sessionRig();
    const fake = await fakeSession({ from: session, state: { play: { status: "loading" } } });
    const status = regions(draw(fake.session)).find((t) => t.attrs.role === "status") as Tag;
    expect(words(status)).toBe("");
  });

  it("gives a failure as an alert, with the reason once, and the status region leaves it alone", async () => {
    const { session } = await sessionRig();
    const fake = await fakeSession({ from: session, state: { play: { status: "failed", message: "That song is no longer in your Library." } } });
    const out = draw(fake.session);
    const alerts = regions(out).filter((t) => t.attrs.role === "alert");
    expect(alerts.map(words)).toEqual(["That song is no longer in your Library."]);
    expect(words(regions(out).find((t) => t.attrs.role === "status") as Tag)).not.toContain("no longer");
  });

  it("puts what was refused into the status region, not into a second region", async () => {
    const r = await playing();
    const out = await shown(r, { message: "The timing in this file cannot be trusted, so it plays step by step only." });
    // The fields and toggles each keep an empty live region for an error of their own; none of them says anything here.
    const found = regions(out).filter((t) => words(t).trim() !== "" || t.attrs.role !== undefined);
    expect(found.map((t) => t.attrs.role)).toEqual(["status"]);
    expect(words(found[0] as Tag)).toContain("cannot be trusted");
  });
});

// ---------------------------------------------------------------------------
// Frames
// ---------------------------------------------------------------------------

const internals = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } }).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

interface Slot {
  value?: unknown;
  getSnapshot?: () => unknown;
  ref?: { current: unknown };
}

/** Runs the screen's own component without a DOM, as test/session/react.test.ts runs a hook, and counts how often it is rendered. */
function countRenders(session: ScreenSession, screen: () => unknown): { renders: () => number } {
  const slots: Slot[] = [];
  let cursor = 0;
  let renders = 0;
  const dispatcher = {
    useContext: () => session,
    useRef(initial: unknown) {
      const slot = (slots[cursor] ??= { ref: { current: initial } });
      cursor++;
      return slot.ref;
    },
    useSyncExternalStore(subscribe: (l: () => void) => () => void, getSnapshot: () => unknown) {
      const i = cursor++;
      const value = getSnapshot();
      let slot = slots[i];
      if (slot === undefined) {
        const created: Slot = { value };
        slot = created;
        slots[i] = created;
        subscribe(() => {
          if (!Object.is((created.getSnapshot ?? getSnapshot)(), created.value)) render();
        });
      }
      slot.value = value;
      slot.getSnapshot = getSnapshot;
      return value;
    },
  };
  function render(): void {
    const previous = internals.H;
    internals.H = dispatcher;
    cursor = 0;
    renders++;
    try {
      screen();
    } finally {
      internals.H = previous;
    }
  }
  render();
  return { renders: () => renders };
}

describe("Play: nothing per frame re-renders the screen", () => {
  it("renders the screen once for seconds of playing, bars going by and seconds counting, and again when the piece changes", async () => {
    const r = await playing(CHORDS);
    // Only context, refs and external stores: the minimal dispatcher is enough for the screen itself; its parts below it are not run.
    const screen = countRenders(r.session, () => (PlayScreen as (props: object) => unknown)({}));
    const watching = countRenders(r.session, () => usePlay((s) => s.nowPlaying?.bar ?? 0));
    r.session.play.commands.play();
    r.world.seconds(8);
    r.session.play.commands.pause();
    expect(r.session.play.getState().nowPlaying?.bar).toBeGreaterThan(2);
    expect(watching.renders(), "the bar counter did change, so the setup can see changes").toBeGreaterThan(2);
    expect(screen.renders()).toBe(1);
    r.session.play.commands.setCountIn(1);
    expect(screen.renders(), "a setting that is not the screen's own").toBe(1);
    r.session.play.commands.toggleStage();
    expect(screen.renders()).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Sizes
// ---------------------------------------------------------------------------

describe("Play on a desk", () => {
  const onDesk = async (rig: SessionRig, play: Partial<PlayState> = {}): Promise<Tag> => {
    const fake = await fakeSession({ from: rig.session, state: { play, shell: { layout: "desk", window: { width: 1470, height: 830 } } } });
    return draw(fake.session);
  };
  const inspector = (tag: Tag): Tag | undefined => all(tag, (t) => t.name === "aside" && t.attrs["aria-label"] === "Song details and fingering")[0];

  const infoRow = (tag: Tag): Tag | undefined => all(tag, (t) => (t.attrs.class ?? "").split(" ").includes("play-info"))[0];
  const below = (tag: Tag): Tag | undefined => all(tag, (t) => (t.attrs.class ?? "").split(" ").includes("play-below"))[0];

  it("has no column on a desk (DX-09): the pattern, the choice to keep it and what the colors mean are in the info row over the tab", async () => {
    const r = await playing(CHORDS);
    const out = await onDesk(r, { fingering: "suggested", colorByInForce: "finger" });
    expect(inspector(out)).toBeUndefined();
    const info = infoRow(out);
    expect(info).toBeDefined();
    expect(words(info as Tag)).toContain(r.session.play.getState().lens?.title ?? "no lens");
    expect(toggles(info as Tag)).toContain("Stay on this shape");
    expect(all(info as Tag, (t) => t.attrs["aria-label"] === "Fingers")).toHaveLength(1);
    // Not twice: the info row is the only place for them on a window this tall.
    expect(toggles(out).filter((b) => b === "Stay on this shape")).toHaveLength(1);
    expect(all(out, (t) => t.attrs["aria-label"] === "Fingers")).toHaveLength(1);
  });

  it("has the button to what the import found at the end of the info row, in the window, when there is something, and none when there is not (DX-09)", async () => {
    const r = await playing(CHORDS);
    const warned = await onDesk(r, { warningCount: 2 });
    expect(inspector(warned)).toBeUndefined();
    expect(buttons(infoRow(warned) as Tag)).toContain("Import notes (2)");
    expect(buttons(below(warned) as Tag)).not.toContain("Import notes (2)");
    expect(buttons(warned).filter((b) => b.startsWith("Import notes"))).toHaveLength(1);
    expect(buttons(await onDesk(r)).filter((b) => b.startsWith("Import notes"))).toEqual([]);
  });

  it("has no inspector on a stand, nor in Stage", async () => {
    const r = await playing(CHORDS);
    expect(inspector(draw(r.session))).toBeUndefined();
    const fake = await fakeSession({ from: r.session, state: { play: { stage: true }, shell: { layout: "desk" } } });
    expect(inspector(draw(fake.session))).toBeUndefined();
  });
});

describe("the song map", () => {
  it("finds the bar under a place along the strip, and the end off either end", () => {
    expect([0, 9.9, 10, 599].map((x) => barAtPlace(x, 600, 60))).toEqual([1, 1, 2, 60]);
    expect([barAtPlace(-40, 600, 60), barAtPlace(700, 600, 60)]).toEqual([1, 60]);
  });

  it("numbers 1 and every 10, fewer where they would crowd, and no number past the edge", () => {
    expect(mapNumbers(60, 1200, 8)).toEqual([1, 10, 20, 30, 40, 50, 60]);
    // 400 bars at 2 px each: every 10 is 20 px apart, under five figures, so every 20; 400 itself would pass the edge.
    expect(mapNumbers(400, 800, 8).slice(0, 3)).toEqual([1, 20, 40]);
    expect(mapNumbers(400, 800, 8).at(-1)).toBe(380);
    expect(mapNumbers(2000, 1000, 8).slice(0, 3)).toEqual([1, 100, 200]);
  });
});
