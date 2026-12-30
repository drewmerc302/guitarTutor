import type { ImportIssue } from "@gt/contracts";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { LibraryScreen } from "../../src/screens/library";
import { ImportPanel, type ImportPanelProps } from "../../src/screens/library/ImportPanel";
import { all, parse } from "../neck/support/markup";
import { BLUES, fixtureFile, must, sessionRig } from "../session/rig";
import { buttons, byName, byRole, draw, importing, listed, nameOf, row, tagText } from "./support/draw";

const screen = createElement(LibraryScreen);
const savedPage = createElement(LibraryScreen, { shelf: "saved" });
const noop = (): void => undefined;
const panelProps: ImportPanelProps = { place: null, size: null, waiting: 0, onCancelRest: noop, onFiles: noop };
const panel = createElement(ImportPanel, panelProps);

describe("an empty library", () => {
  it("says what to do in one line, with the button to do it", async () => {
    const { text, tag } = await draw(screen, { state: { library: listed([]) } });
    expect(text).toContain("No songs yet.");
    expect(text).toContain("Drop a Guitar Pro, MusicXML, alphaTex or PDF file here, or choose one.");
    // The demo piece is offered back, since the Library is empty only when it was deleted (UX-06a).
    expect([...buttons(tag)].sort()).toEqual(["Add a file", "Bring back the demo songs"]);
    const input = all(tag, (t) => t.name === "input" && t.attrs.type === "file");
    expect(input).toHaveLength(1);
    expect(input[0]?.attrs.multiple).toBeDefined();
  });

  it("has no search, no kinds and no list to look at", async () => {
    const { tag } = await draw(screen, { state: { library: listed([]) } });
    expect(all(tag, (t) => t.attrs.type === "search")).toHaveLength(0);
    expect(byRole(tag, "tablist")).toHaveLength(0);
    expect(byName(tag, "ul").filter((u) => u.attrs["aria-label"] === "Your songs")).toHaveLength(0);
  });

  it("shows nothing but the heading while the saved library is still being read", async () => {
    const { text, tag } = await draw(screen, { state: { library: { status: "loading", rows: [], total: 0 } } });
    expect(text).not.toContain("No songs yet");
    expect(byName(tag, "h1").map((h) => h.text || h.children.map((c) => c.text).join(""))).toEqual(["Songs"]);
  });
});

describe("the list", () => {
  const rows = [
    row(1, { title: "Minor blues in B", artist: "The Fixtures", source: "alphaTex", bestBpm: 95, lastPlayed: "2026-12-20" }),
    row(2, { kind: "progression", title: "Am F C G", artist: null, source: "Progression" }),
    row(3, { kind: "lens", title: "Morning box", artist: null, source: "Saved view", warning: false }),
    row(4, { title: "Bends and trouble", warning: true }),
  ];

  it("has one row per item, with a verb for where it goes", async () => {
    const { tag } = await draw(screen, { state: { library: listed(rows) } });
    const list = byName(tag, "ul").find((u) => u.attrs["aria-label"] === "Your songs");
    expect(list).toBeDefined();
    const items = list === undefined ? [] : byName(list, "li");
    expect(items.map((li) => byName(li, "button").map(nameOf)[0])).toEqual(["Play Minor blues in B by The Fixtures", "Play Bends and trouble by Artist 4"]);
    // What was saved while practicing is on a page of its own, and is not a song.
    const saved = await draw(savedPage, { state: { library: listed(rows) } });
    expect(buttons(saved.tag).filter((n) => /^(Play|Open|Practice) /.test(n))).toEqual(["Practice Am F C G", "Open Morning box"]);
  });

  it("gives title, artist, last played and best tempo of each item", async () => {
    const { text } = await draw(screen, { state: { library: listed(rows) } });
    for (const part of ["Minor blues in B", "The Fixtures", "alphaTex", "95", "bpm", "2026-12-20"]) expect(text, part).toContain(part);
    expect(text).toContain("Not played yet");
  });

  it("marks an import that had warnings, in words as well as a sign", async () => {
    const { tag, text } = await draw(screen, { state: { library: listed(rows) } });
    const marked = all(tag, (t) => t.attrs["data-warning"] !== undefined);
    expect(marked).toHaveLength(1);
    expect(text).toContain("Import had warnings");
  });

  it("puts rename, export and delete one step away", async () => {
    const { tag } = await draw(screen, { state: { library: listed(rows) } });
    const names = buttons(tag);
    expect(names.filter((n) => n.startsWith("More for"))).toHaveLength(2);
    expect(names.filter((n) => /^(Rename|Export|Delete)/.test(n))).toHaveLength(0);
    const more = byName(tag, "button").find((b) => nameOf(b) === "More for Minor blues in B");
    expect(more?.attrs["aria-expanded"]).toBe("false");
  });

  it("offers what was saved a kind at a time, with a search", async () => {
    const { tag } = await draw(savedPage, { state: { library: listed(rows) } });
    const tabs = byName(tag, "button").filter((b) => b.attrs.role === "tab");
    expect(tabs.map((t) => t.text)).toEqual(["All", "Progressions", "Exercises", "Saved views"]);
    expect(tabs.map((t) => t.attrs["aria-selected"])).toEqual(["true", "false", "false", "false"]);
    expect(all(tag, (t) => t.attrs.type === "search")).toHaveLength(1);
    const chosen = await draw(savedPage, { state: { library: listed(rows, { kind: "lens" }) } });
    expect(byName(chosen.tag, "button").filter((b) => b.attrs["aria-selected"] === "true").map((t) => t.text)).toEqual(["Saved views"]);
  });

  it("adds a file from the top of the songs, and builds a progression from the top of what was saved", async () => {
    const songs = buttons((await draw(screen, { state: { library: listed(rows) } })).tag);
    expect(songs).toContain("Add a file");
    expect(songs).not.toContain("Build a progression");
    const { tag } = await draw(savedPage, { state: { library: listed(rows) } });
    expect(byName(tag, "a").find((l) => nameOf(l) === "Build a progression")?.attrs.href).toBe("#/practice/progressions/own");
    expect(buttons(tag)).not.toContain("Add a file");
  });
});

describe("a search that finds nothing", () => {
  it("says so, and offers to clear it", async () => {
    const { text, tag } = await draw(screen, { state: { library: listed([], { total: 3, search: "zzz" }) } });
    expect(text).toContain("Nothing matches “zzz”.");
    // The search box has its own button that empties it; the line adds the one that says so in words (UX-06a).
    expect(buttons(tag).filter((n) => n === "Clear search")).toHaveLength(1);
    expect(buttons(tag)).toContain("Clear the search");
  });

  it("says what to do when a kind has no items", async () => {
    const lens = await draw(savedPage, { state: { library: listed([], { total: 3, kind: "lens" }) } });
    expect(lens.text).toContain("No saved views yet. An interval you save in Practice appears here.");
    expect(buttons(lens.tag)).toContain("Go to Practice");
    const exercise = await draw(savedPage, { state: { library: listed([], { total: 3, kind: "exercise" }) } });
    expect(exercise.text).toContain("No exercises yet. Press Save beside the title of a practice page.");
    expect(buttons(exercise.tag)).toContain("Go to Practice");
    const progression = await draw(savedPage, { state: { library: listed([], { total: 3, kind: "progression" }) } });
    expect(progression.text).toContain("No progressions yet.");
  });
});

describe("what is wrong, said where it matters", () => {
  it("shows why the last action was refused", async () => {
    const { tag } = await draw(screen, { state: { library: listed([row(1)], { message: "That is no longer here." }) } });
    const alert = byRole(tag, "alert");
    expect(alert).toHaveLength(1);
    expect(alert[0] === undefined ? "" : tagText(alert[0])).toContain("That is no longer here.");
  });

  it("says when nothing can be saved, before anything is added", async () => {
    const note = "This browser is not letting Guitar Tutor save. Everything works, but what you add is gone when you close the page.";
    const { text, tag } = await draw(screen, { state: { library: listed([]), shell: { storageNotice: note } } });
    expect(text).toContain(note);
    const notice = all(tag, (t) => t.attrs.role === "status" && tagText(t).includes(note));
    expect(notice).toHaveLength(1);
    const fine = await draw(screen, { state: { library: listed([]) } });
    expect(fine.text).not.toContain("not letting");
  });
});

describe("text from files is only ever text", () => {
  const evil = `<script>alert(1)</script><img src=x onerror=alert(2)> \u202Eevil.gp5\u2066 ${"w".repeat(10_000)}`;
  const hostile = [row(1, { title: evil, artist: `${evil}\u0000`, source: evil })];

  it("renders no markup and no address from a title, an artist or a source", async () => {
    const { markup } = await draw(screen, { state: { library: listed(hostile) } });
    expect(markup).not.toMatch(/<script|<img/i);
    expect(markup).not.toContain("javascript:");
    expect(all(parse(markup), (t) => t.attrs.href !== undefined)).toHaveLength(0);
    expect(markup).not.toContain("dangerouslySetInnerHTML");
  });

  it("takes out the control and direction characters and cuts the length", async () => {
    const { markup, text } = await draw(screen, { state: { library: listed(hostile) } });
    expect(markup).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/);
    expect([...markup].filter((c) => c.charCodeAt(0) < 9)).toEqual([]);
    expect(text.length).toBeLessThan(2000);
  });

  it("isolates the direction of what a file says from the page around it", async () => {
    const { tag } = await draw(screen, { state: { library: listed([row(1, { title: "\u05E9\u05DC\u05D5\u05DD blues" })]) } });
    expect(byName(tag, "bdi").length).toBeGreaterThan(0);
  });

  it("keeps the buttons of a hostile row, named by the cleaned title", async () => {
    const { tag } = await draw(screen, { state: { library: listed(hostile) } });
    const names = buttons(tag);
    expect(names.some((n) => n.startsWith("Play <script>"))).toBe(true);
    expect(names.every((n) => [...n].length < 400)).toBe(true);
    expect(names.some((n) => n.startsWith("More for"))).toBe(true);
  });
});

describe("a file being added", () => {
  it("says it is reading, with the size when the page knows it, and offers Cancel", async () => {
    const { text, tag } = await draw(
      createElement(ImportPanel, { ...panelProps, size: 12_400_000 }),
      { state: { library: { importing: importing({ status: "reading" }, { fileName: "huge.gp" }) } } },
    );
    expect(text).toContain("huge.gp");
    expect(text).toContain("Reading the file, 12.4 MB");
    expect(byName(tag, "progress")).toHaveLength(1);
    expect(buttons(tag)).toEqual(["Cancel"]);
  });

  it("says where it is in a run of files and offers to drop the rest", async () => {
    const { text, tag } = await draw(
      createElement(ImportPanel, { ...panelProps, place: "File 2 of 5", waiting: 3 }),
      { state: { library: { importing: importing({ status: "reading" }) } } },
    );
    expect(text).toContain("File 2 of 5");
    expect(buttons(tag)).toEqual(["Cancel", "Cancel the other 3"]);
  });

  it("shows the format, the tracks, how far to trust it, and Add or Cancel", async () => {
    const rig = await sessionRig();
    must(await rig.session.library.commands.importFile(fixtureFile(BLUES, "My blues.atex")));
    const { text, tag } = await draw(panel, { from: rig.session });
    expect(text).toContain("My blues.atex");
    expect(text).toContain("alphaTex");
    expect(text).toMatch(/Guitar\W+6 strings, E A D G B E/);
    expect(text).toMatch(/Notes\W+Reliable/);
    expect(text).toMatch(/Timing\W+Reliable/);
    expect(text).toMatch(/Techniques\W+Reliable/);
    expect(buttons(tag)).toEqual(["Add and play", "Cancel"]);
    const add = byName(tag, "button").find((b) => nameOf(b) === "Add and play");
    expect(add?.attrs.disabled).toBeUndefined();
  });

  it("does not offer Add while the file is being saved", async () => {
    const rig = await sessionRig();
    must(await rig.session.library.commands.importFile(fixtureFile(BLUES)));
    const done = rig.session.library.getState().importing;
    const { tag } = await draw(panel, { from: rig.session, state: { library: { importing: { ...done, canAccept: false, saving: true } } } });
    const add = byName(tag, "button").find((b) => nameOf(b) === "Adding");
    // Not `disabled`: it keeps the focus, and says why it does nothing.
    expect(add?.attrs.disabled).toBeUndefined();
    expect(add?.attrs["aria-disabled"]).toBe("true");
    const reason = byName(tag, "p").find((p) => p.attrs.id !== undefined && p.attrs.id === add?.attrs["aria-describedby"]);
    expect(reason === undefined ? "" : tagText(reason)).toMatch(/adding/i);
  });

  it("says why Add cannot be used when no track can be chosen", async () => {
    const rig = await sessionRig();
    must(await rig.session.library.commands.importFile(fixtureFile(BLUES)));
    const done = rig.session.library.getState().importing;
    const { tag } = await draw(panel, { from: rig.session, state: { library: { importing: { ...done, canAccept: false, saving: false } } } });
    const add = byName(tag, "button").find((b) => nameOf(b) === "Add and play");
    expect(add?.attrs.disabled).toBeUndefined();
    expect(add?.attrs["aria-disabled"]).toBe("true");
    expect(byName(tag, "p").some((p) => p.attrs.id !== undefined && p.attrs.id === add?.attrs["aria-describedby"] && tagText(p).length > 10)).toBe(true);
  });

  it("has a heading the focus can be put on when the report arrives", async () => {
    const rig = await sessionRig();
    must(await rig.session.library.commands.importFile(fixtureFile(BLUES, "My blues.atex")));
    const { tag } = await draw(panel, { from: rig.session });
    const heading = byName(tag, "h2").find((h) => tagText(h).includes("My blues.atex"));
    expect(heading?.attrs.tabindex).toBe("-1");
  });

  it("lists many tracks, with the chosen one marked, and none of the drums", async () => {
    const rig = await sessionRig();
    must(await rig.session.library.commands.importFile(fixtureFile(BLUES)));
    const done = rig.session.library.getState().importing;
    const report = done.vm.report;
    if (report === null) throw new Error("no report");
    const track = report.tracks[0];
    if (track === undefined) throw new Error("no track");
    const tracks = [track, { ...track, id: "t2", name: "Rhythm" }, { ...track, id: "t3", name: "Bass", strings: 4, tuning: [43, 38, 33, 28] }];
    const vm = {
      ...done.vm,
      report: { ...report, tracks },
      tracks: tracks.map((t, i) => ({ id: t.id, label: `${t.name}, ${String(t.strings)} strings`, isDefault: i === 0, selected: i === 1 })),
    };
    const { tag, text } = await draw(panel, { from: rig.session, state: { library: { importing: { ...done, vm } } } });
    const radios = all(tag, (t) => t.attrs.type === "radio");
    expect(radios).toHaveLength(3);
    expect(radios.map((r) => r.attrs.checked !== undefined)).toEqual([false, true, false]);
    expect(text).toMatch(/Bass\W+4 strings, E A D G/);
  });

  it("groups hundreds of the same issue into one entry with its bars", async () => {
    const rig = await sessionRig();
    must(await rig.session.library.commands.importFile(fixtureFile(BLUES)));
    const done = rig.session.library.getState().importing;
    const report = done.vm.report;
    const trackId = report?.tracks[0]?.id;
    if (report === null || trackId === undefined) throw new Error("no report");
    const issues: ImportIssue[] = Array.from({ length: 400 }, (_, i) => ({
      severity: "warn",
      code: "bend-on-open-string",
      where: { track: trackId, bar: i },
      message: "bend on an open string",
    }));
    const vm = { ...done.vm, report: { ...report, issues }, message: "400 issues found" };
    const { text, tag } = await draw(panel, { from: rig.session, state: { library: { importing: { ...done, vm } } } });
    expect(all(tag, (t) => t.attrs["data-issue"] !== undefined)).toHaveLength(1);
    expect(text).toContain("Warning");
    expect(text).toContain("400 places");
    expect(text).toContain("bars 1, 2, 3, 4 and 396 more");
  });

  it("says that nothing needs attention, in one line, when the file is clean", async () => {
    const rig = await sessionRig();
    must(await rig.session.library.commands.importFile(fixtureFile(BLUES)));
    const { text, tag } = await draw(panel, { from: rig.session });
    expect(text).toContain("Nothing to warn about.");
    expect(all(tag, (t) => t.attrs["data-issue"] !== undefined)).toHaveLength(0);
  });

  it("says what is wrong with a file that cannot be read, and that nothing was added", async () => {
    const { text, tag } = await draw(panel, {
      state: { library: { importing: importing({ status: "failed", failure: "unrecognised-format", message: "This file is not a score format we can read." }, { fileName: "holiday.jpg", canAccept: false }) } },
    });
    expect(text).toContain("holiday.jpg");
    expect(text).toContain("This is not a guitar score file.");
    expect(text).toContain("Nothing was added to your songs.");
    expect(buttons(tag)).toEqual(["Choose another file", "Close"]);
    // The status line of the screen says it once, and the focus goes to the heading: the block is not a second alert.
    expect(byRole(tag, "alert")).toHaveLength(0);
  });

  it("says a file has no guitar track in those words", async () => {
    const { text } = await draw(panel, {
      state: { library: { importing: importing({ status: "failed", failure: "no-tracks", message: "The file has no tracks." }, { fileName: "drums.gp5", canAccept: false }) } },
    });
    expect(text).toMatch(/no guitar track/i);
  });

  it("shows nothing when no file is being added", async () => {
    const { markup } = await draw(panel, { state: { library: { importing: importing({ status: "idle" }, { fileName: null, canAccept: false }) } } });
    expect(markup).toBe("");
  });
});

describe("what is told while a file is added", () => {
  const statusOf = (tag: ReturnType<typeof parse>): string[] => byRole(tag, "status").map(tagText);

  it("has the one status region mounted before anything is added, empty", async () => {
    const { tag } = await draw(screen, { state: { library: listed([]) } });
    const regions = byRole(tag, "status").filter((r) => r.attrs["data-import-status"] !== undefined);
    expect(regions).toHaveLength(1);
    expect(tagText(regions[0] ?? tag)).toBe("");
  });

  it("says what is being read", async () => {
    const { tag } = await draw(screen, { state: { library: listed([row(1)], { importing: importing({ status: "reading" }, { fileName: "huge.gp" }) }) } });
    expect(statusOf(tag).join(" ")).toContain("Reading huge.gp");
  });

  it("says that it was read, with the format, the tracks and the number of problems and warnings", async () => {
    const rig = await sessionRig();
    must(await rig.session.library.commands.importFile(fixtureFile(BLUES, "My blues.atex")));
    const { tag } = await draw(screen, { from: rig.session });
    expect(statusOf(tag).join(" ")).toMatch(/Read My blues\.atex: alphaTex, 1 track, no problems or warnings\./);
  });
});

describe("a deleted item", () => {
  const gone = [row(7, { title: "Slow blues", artist: "Nobody" }), row(8, { title: "Old song", artist: null })];

  it("has its own Undo, named for it, close to the list; the last deleted first", async () => {
    const { tag } = await draw(screen, { state: { library: listed([row(1)], { total: 3, removed: gone }) } });
    const undo = buttons(tag).filter((n) => n.startsWith("Undo"));
    expect(undo).toEqual(["Undo deleting Slow blues", "Undo deleting Old song"]);
    const list = byName(tag, "ul").find((u) => u.attrs["aria-label"] === "Deleted items");
    expect(list === undefined ? 0 : byName(list, "li").length).toBe(2);
  });

  it("has no Undo when nothing was deleted, and no timer-driven message", async () => {
    const { tag, text } = await draw(screen, { state: { library: listed([row(1)]) } });
    expect(buttons(tag).filter((n) => n.startsWith("Undo"))).toEqual([]);
    expect(text).not.toContain("Deleted");
  });

  it("says in the list that it holds ten, once it holds ten, and not before", async () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => row(20 + i, { title: `Gone ${String(i)}` }));
    const full = await draw(screen, { state: { library: listed([row(1)], { total: 11, removed: many(10) }) } });
    expect(full.text).toContain("The last 10 deleted items can be put back.");
    // Visible to everyone, and not an announcement of its own.
    const line = all(full.tag, (t) => t.name === "p" && tagText(t).includes("can be put back"));
    expect(line).toHaveLength(1);
    expect(line[0]?.attrs.role).toBeUndefined();
    const few = await draw(screen, { state: { library: listed([row(1)], { total: 10, removed: many(9) }) } });
    expect(few.text).not.toContain("can be put back");
  });

  it("tells deleted items with one title apart in the names of their Undo buttons", async () => {
    const same = [row(30, { title: "Same", artist: null }), row(31, { title: "Same", artist: null }), row(32, { title: "Same", artist: null })];
    const { tag } = await draw(screen, { state: { library: listed([row(1)], { total: 4, removed: same }) } });
    const undo = buttons(tag).filter((n) => n.startsWith("Undo"));
    expect(undo).toHaveLength(3);
    expect(new Set(undo).size).toBe(3);
  });

  it("keeps the Undo of the last item deleted from an empty library", async () => {
    const { tag, text } = await draw(screen, { state: { library: listed([], { total: 0, removed: gone }) } });
    expect(buttons(tag)).toContain("Undo deleting Slow blues");
    expect(text).toContain("No songs yet");
  });
});

describe("items that share a title", () => {
  it("carry the artist in the names of their buttons, and others do not", async () => {
    const rows = [row(1, { title: "Blues", artist: "A" }), row(2, { title: "Blues", artist: "B" }), row(3, { title: "Other", artist: "C" })];
    const { tag } = await draw(screen, { state: { library: listed(rows) } });
    const names = buttons(tag);
    expect(names).toEqual(expect.arrayContaining(["More for Blues by A", "More for Blues by B", "More for Other", "Play Blues by A", "Play Other by C"]));
  });
});

describe("a file name that is hostile", () => {
  it("is shown as text, cut short, and does not push the buttons away", async () => {
    const name = `<b>x</b>\u202E${"n".repeat(5000)}.gp5`;
    const { markup, text, tag } = await draw(panel, { state: { library: { importing: importing({ status: "failed", failure: "corrupt-file" }, { fileName: name, canAccept: false }) } } });
    expect(markup).not.toContain("<b>x");
    expect(markup).not.toContain("\u202E");
    expect(text.length).toBeLessThan(1500);
    expect(buttons(tag)).toEqual(["Choose another file", "Close"]);
  });
});
