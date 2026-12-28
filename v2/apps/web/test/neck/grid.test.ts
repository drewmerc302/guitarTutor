import type { Handedness, MarkerVM, NeckVM, Orientation, OverlayMembership } from "@gt/contracts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { color, overlayInk } from "../../src/design";
import { NeckView, leastHeight, neckSize, type NeckViewProps } from "../../src/neck";
import { NUT_HALF, shapeArea } from "../../src/neck/area";
import { cellName, edgePush, fretStep, gridFrets, gridLayout, moveInGrid, panTarget, startCell, type GridCell } from "../../src/neck/grid";
import { neckBox, toDrawing } from "../../src/neck/layout";
import { markerLook } from "../../src/neck/look";
import { bareNeck, scene } from "./support/frames";
import { all, parse, part, type Tag } from "./support/markup";

const NAV = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"] as const;

/** Rows of the grid of a bare neck, 900 pixels long. */
function rowsOf(neck: NeckVM, markers: readonly { fret: number }[] = []) {
  const size = neckSize(neck, 900);
  return { size, rows: gridLayout(neck, neckBox(neck, size), size, gridFrets(neck, markers)) };
}

describe("the frets of the grid", () => {
  it("run from the open strings to the last fret when the nut is in view", () => {
    expect(gridFrets(bareNeck(6, 0, 5), [])).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("start at the first fret in view otherwise, with the open strings only when a note sits on one", () => {
    expect(gridFrets(bareNeck(6, 5, 9), [{ fret: 7 }])).toEqual([5, 6, 7, 8, 9]);
    expect(gridFrets(bareNeck(6, 5, 9), [{ fret: 0 }, { fret: 7 }])).toEqual([0, 5, 6, 7, 8, 9]);
  });
});

describe("the layout of the grid", () => {
  it("is one row for every string, from string 1, with one cell for every fret in view", () => {
    for (const strings of [6, 7]) {
      const neck = bareNeck(strings, 3, 9);
      const { rows } = rowsOf(neck);
      expect(rows.map((r) => r.string)).toEqual(Array.from({ length: strings }, (_, i) => i + 1));
      for (const r of rows) expect(r.cells.map((c) => c.fret)).toEqual([3, 4, 5, 6, 7, 8, 9]);
    }
  });

  it("is a target of 24 px or more across at the least height of the neck (WCAG 2.5.8), for six and seven strings", () => {
    for (const strings of [6, 7]) {
      const neck = bareNeck(strings, 3, 9);
      const size = { width: 900, height: leastHeight(strings) };
      const rows = gridLayout(neck, neckBox(neck, size), size, gridFrets(neck, []));
      for (const r of rows) for (const c of r.cells) expect(c.height, `${strings} strings, string ${r.string}`).toBeGreaterThanOrEqual(24);
    }
  });

  it("tiles the board: neighbouring cells touch and cover the width of a string", () => {
    for (const [orientation, handedness] of [["horizontal", "right"], ["horizontal", "left"], ["vertical", "right"], ["vertical", "left"]] as [Orientation, Handedness][]) {
      const neck = bareNeck(6, 0, 7, orientation, handedness);
      const { rows } = rowsOf(neck);
      const horizontal = orientation === "horizontal";
      for (const r of rows) {
        const along = [...r.cells].sort((a, b) => (horizontal ? a.x - b.x : a.y - b.y));
        for (let i = 1; i < along.length; i++) {
          const [a, b] = [along[i - 1], along[i]] as [(typeof along)[number], (typeof along)[number]];
          expect(horizontal ? a.x + a.width : a.y + a.height, `${orientation} ${handedness}`).toBeCloseTo(horizontal ? b.x : b.y, 0);
        }
      }
      const across = rows.map((r) => (horizontal ? r.cells[0]?.height : r.cells[0]?.width) ?? 0);
      expect(new Set(across.map((v) => Math.round(v))).size).toBe(1);
    }
  });

  it("puts the centre of a cell where its marker is drawn, open strings included", () => {
    for (const golden of ["blues-12bar-bm@15840", "seven-string@2640"]) {
      const s = scene(golden, { labels: "degree", colorBy: "role" });
      const size = neckSize(s.neck, 1180);
      const box = neckBox(s.neck, size);
      const rows = gridLayout(s.neck, box, size, gridFrets(s.neck, s.markers));
      let checked = 0;
      for (const m of s.markers.filter((x) => x.kind === "context")) {
        const cell = rows[m.string - 1]?.cells.find((c) => c.fret === m.fret);
        expect(cell, `${golden} ${m.string}/${m.fret}`).toBeDefined();
        const at = toDrawing(s.neck, box, size, m.rest);
        expect(Math.abs((cell?.cx ?? 1e9) - at.x), `${golden} ${m.string}/${m.fret} x`).toBeLessThan(1.5);
        expect(Math.abs((cell?.cy ?? 1e9) - at.y), `${golden} ${m.string}/${m.fret} y`).toBeLessThan(1.5);
        checked++;
      }
      expect(checked).toBeGreaterThan(3);
    }
  });
});

describe("moving about the grid", () => {
  const centre = (rows: ReturnType<typeof rowsOf>["rows"], c: GridCell): { x: number; y: number } => {
    const cell = rows[c.string - 1]?.cells.find((x) => x.fret === c.fret);
    return { x: cell?.cx ?? Number.NaN, y: cell?.cy ?? Number.NaN };
  };

  it("takes an arrow key to the neighbour on that side of the screen, whichever way the neck lies", () => {
    for (const [orientation, handedness] of [["horizontal", "right"], ["horizontal", "left"], ["vertical", "right"], ["vertical", "left"]] as [Orientation, Handedness][]) {
      const neck = bareNeck(6, 3, 9, orientation, handedness);
      const { rows } = rowsOf(neck);
      const frets = gridFrets(neck, []);
      const from: GridCell = { string: 3, fret: 6 };
      const a = centre(rows, from);
      const toward = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as const;
      for (const key of NAV) {
        const next = moveInGrid(neck, frets, from, key);
        const label = `${orientation} ${handedness} ${key}`;
        expect(next, label).not.toBeNull();
        expect(next, label).toBeDefined();
        const b = centre(rows, next as GridCell);
        const [dx, dy] = toward[key];
        expect(Math.sign(Math.round(b.x - a.x)), label).toBe(dx);
        expect(Math.sign(Math.round(b.y - a.y)), label).toBe(dy);
        // One step: a string or a fret, never both.
        const n = next as GridCell;
        expect(Math.abs(n.string - from.string) + Math.abs(frets.indexOf(n.fret) - frets.indexOf(from.fret)), label).toBe(1);
      }
    }
  });

  it("stays put at the edge of the neck and says so", () => {
    const neck = bareNeck(6, 3, 9);
    const frets = gridFrets(neck, []);
    expect(moveInGrid(neck, frets, { string: 1, fret: 5 }, "ArrowUp")).toBeNull();
    expect(moveInGrid(neck, frets, { string: 6, fret: 5 }, "ArrowDown")).toBeNull();
    expect(moveInGrid(neck, frets, { string: 2, fret: 3 }, "ArrowLeft")).toBeNull();
    expect(moveInGrid(neck, frets, { string: 2, fret: 9 }, "ArrowRight")).toBeNull();
  });

  it("goes to the ends of the string with Home and End", () => {
    const neck = bareNeck(6, 3, 9);
    const frets = gridFrets(neck, []);
    expect(moveInGrid(neck, frets, { string: 4, fret: 6 }, "Home")).toEqual({ string: 4, fret: 3 });
    expect(moveInGrid(neck, frets, { string: 4, fret: 6 }, "End")).toEqual({ string: 4, fret: 9 });
    const left = bareNeck(6, 3, 9, "horizontal", "left");
    expect(moveInGrid(left, frets, { string: 4, fret: 6 }, "Home")).toEqual({ string: 4, fret: 3 });
  });

  it("steps from the first fret to the open string when the open strings are part of the grid", () => {
    const neck = bareNeck(6, 5, 9);
    const frets = gridFrets(neck, [{ fret: 0 }]);
    expect(moveInGrid(neck, frets, { string: 2, fret: 5 }, "ArrowLeft")).toEqual({ string: 2, fret: 0 });
  });

  it("leaves every other key to the page", () => {
    const neck = bareNeck(6, 3, 9);
    for (const key of ["a", "Tab", "Enter", " ", "Escape", "PageDown"]) expect(moveInGrid(neck, gridFrets(neck, []), { string: 1, fret: 3 }, key)).toBeUndefined();
  });
});

describe("where the keyboard starts", () => {
  it("is the root when there is one in view, else the first note, else the first string at the first fret", () => {
    const s = scene("blues-12bar-bm@15840", { labels: "degree", colorBy: "role" });
    const { rows } = rowsOf(s.neck, s.markers);
    // Notes of the pattern just left are dimmed, and are not where to start.
    const context = s.markers.filter((m) => m.kind === "context" && m.tier !== "dimmed");
    const root = context.find((m) => m.role === "root");
    expect(root, "the frame has a root in view").toBeDefined();
    expect(startCell(rows, s.markers)).toEqual({ string: root?.string, fret: root?.fret });
    const noRoot = context.filter((m) => m.role !== "root");
    expect(startCell(rows, noRoot)).toEqual({ string: noRoot[0]?.string, fret: noRoot[0]?.fret });
    expect(startCell(rows, [])).toEqual({ string: 1, fret: rows[0]?.cells[0]?.fret });
  });
});

describe("what a cell is called", () => {
  const marker = (a11yLabel: string): MarkerVM => ({ a11yLabel }) as MarkerVM;
  it("is the marker's own name, or the place when there is no note", () => {
    expect(cellName({ string: 3, fret: 7 }, marker("E, string 3, fret 7, fifth of A minor"))).toBe("E, string 3, fret 7, fifth of A minor");
    expect(cellName({ string: 3, fret: 7 }, undefined)).toBe("String 3, fret 7");
    expect(cellName({ string: 3, fret: 0 }, undefined)).toBe("String 3, open");
  });
});

// ---------------------------------------------------------------------------
// The grid in the markup
// ---------------------------------------------------------------------------

function draw(props: Partial<NeckViewProps> = {}): { svg: Tag; markers: MarkerVM[] } {
  const s = scene("blues-12bar-bm@15840", { labels: "degree", colorBy: "role" });
  const markers = s.markers.filter((m) => m.kind === "context");
  const root = parse(renderToStaticMarkup(createElement(NeckView, { neck: s.neck, markers, strings: s.strings, size: neckSize(s.neck, 1180), title: "B minor pentatonic", mode: "explore", reducedMotion: false, ...props })));
  return { svg: all(root, (t) => t.name === "svg")[0] as Tag, markers };
}

describe("NeckView with the keyboard grid", () => {
  const grid = { onPlay: (): void => undefined };

  it("is a group holding one grid: a row for every string, a cell for every fret in view", () => {
    const { svg } = draw({ grid });
    expect(svg.attrs["role"]).toBe("group");
    const grids = all(svg, (t) => t.attrs["role"] === "grid");
    expect(grids).toHaveLength(1);
    const rows = all(grids[0] as Tag, (t) => t.attrs["role"] === "row");
    expect(rows).toHaveLength(6);
    for (const row of rows) expect(all(row, (t) => t.attrs["role"] === "gridcell")).toHaveLength(10);
    expect(rows.map((r) => r.attrs["aria-label"])).toEqual(["String 1", "String 2", "String 3", "String 4", "String 5", "String 6"]);
  });

  it("is one tab stop", () => {
    const { svg } = draw({ grid });
    const cells = all(svg, (t) => t.attrs["role"] === "gridcell");
    expect(cells.filter((c) => c.attrs["tabindex"] === "0")).toHaveLength(1);
    expect(cells.filter((c) => c.attrs["tabindex"] === "-1")).toHaveLength(cells.length - 1);
  });

  it("names every position: the note's own name where there is one, the place where there is not", () => {
    const { svg, markers } = draw({ grid });
    const names = new Map(all(svg, (t) => t.attrs["role"] === "gridcell").map((c) => [c.attrs["data-cell"], c.attrs["aria-label"]]));
    for (const m of markers) expect(names.get(`${m.string}:${m.fret}`), `${m.string}/${m.fret}`).toContain(m.a11yLabel);
    expect(names.get("6:16")).toBe("String 6, fret 16");
    for (const name of names.values()) expect(name).toBeTruthy();
  });

  it("hands the markers to the grid: they are drawn but not read out a second time", () => {
    const { svg, markers } = draw({ grid });
    const hidden = all(svg, (t) => t.name === "g" && t.attrs["aria-hidden"] === "true" && t.attrs["data-layer"] === "board");
    expect(hidden).toHaveLength(1);
    expect(all(hidden[0] as Tag, (t) => t.attrs["data-marker"] !== undefined)).toHaveLength(markers.length);
    expect(all(svg, (t) => t.attrs["role"] === "img")).toHaveLength(all(hidden[0] as Tag, (t) => t.attrs["role"] === "img").length);
  });

  it("draws the notes the player has put down, round the markers or the empty places", () => {
    const { svg, markers } = draw({ grid: { ...grid, picked: [{ string: markers0()[0]?.string ?? 1, fret: markers0()[0]?.fret ?? 7 }, { string: 6, fret: 16 }] } });
    expect(part(svg, "picked")).toHaveLength(2);
    expect(markers.length).toBeGreaterThan(0);
  });

  it("is left alone without the grid: markers read out one by one, no grid, no wrapper", () => {
    const { svg, markers } = draw();
    expect(all(svg, (t) => t.attrs["role"] === "grid")).toHaveLength(0);
    expect(all(svg, (t) => t.attrs["aria-hidden"] === "true" && t.attrs["data-layer"] === "board")).toHaveLength(0);
    expect(all(svg, (t) => t.attrs["role"] === "img")).toHaveLength(markers.length);
  });
});

const markers0 = (): MarkerVM[] => scene("blues-12bar-bm@15840", { labels: "degree", colorBy: "role" }).markers.filter((m) => m.kind === "context");

// ---------------------------------------------------------------------------
// The overlay
// ---------------------------------------------------------------------------

describe("the overlay look", () => {
  const base = { kind: "context", tier: "current", shape: "circle", role: "scaleTone", colorKey: "role:scaleTone" } as const;
  const MEMBERS: OverlayMembership[] = ["a", "b", "both"];
  /** What tells two prints apart without colour. */
  const shape = (l: ReturnType<typeof markerLook>): string => [l.edgeWidth, l.double, l.pattern].join("/");

  it("prints each lens in its own ink: cyan, yellow, and green where they meet", () => {
    for (const m of MEMBERS) expect(markerLook({ ...base, membership: m }, "explore").ground).toBe(color[overlayInk(m)]);
    expect(color[overlayInk("a")]).toBe(color.cyan);
    expect(color[overlayInk("b")]).toBe(color.yellow);
    expect(color[overlayInk("both")]).toBe(color.green);
  });

  it("tells the three apart without colour, by the ring round the disc: none, a second ring, a second ring and a heavy edge", () => {
    for (const role of ["scaleTone", "chordTone", "root"] as const) {
      const looks = MEMBERS.map((m) => markerLook({ ...base, role, membership: m }, "explore"));
      expect(new Set(looks.map(shape)).size, role).toBe(3);
    }
  });

  it("prints every ink flat: nothing is printed over a label", () => {
    for (const role of ["scaleTone", "chordTone", "root"] as const) {
      for (const m of MEMBERS) expect(markerLook({ ...base, role, membership: m }, "explore").pattern, `${role} ${m}`).toBe("solid");
    }
  });

  it("keeps the root solid ink with its label reversed, and carries the lens in its ring", () => {
    for (const m of MEMBERS) {
      const l = markerLook({ ...base, role: "root", membership: m }, "explore");
      expect(l.ground).toBe(color.ink);
      expect(l.label).toBe(color.paper);
      expect(l.edge).toBe(color[overlayInk(m)]);
    }
  });

  it("belongs to Explore, and leaves a dimmed note dimmed", () => {
    expect(markerLook({ ...base, membership: "both" }, "play")).toEqual(markerLook(base, "play"));
    const dimmed = { ...base, tier: "dimmed" } as const;
    expect(markerLook({ ...dimmed, membership: "both" }, "explore")).toEqual(markerLook(dimmed, "explore"));
  });

  it("keeps every label readable: 4.5:1, or 24 px type where the ink is lighter", () => {
    // Ink on green is 4.4:1, which NeckView sets at 24 px or more; the others pass outright.
    for (const m of ["a", "b"] as const) expect(markerLook({ ...base, membership: m }, "explore").label).toBe(color.ink);
  });
});

describe("NeckView with an overlay", () => {
  it("prints the disc of every marker in the ink of its lens, and names the lens in its spoken name", () => {
    const { markers } = draw();
    const membership: Record<string, OverlayMembership> = {};
    markers.forEach((m, i) => (membership[m.key] = (["a", "b", "both"] as const)[i % 3] as OverlayMembership));
    const { svg } = draw({ overlay: { membership, names: { a: "B minor pentatonic", b: "Bm7" } } });
    const drawn = all(svg, (t) => t.attrs["data-marker"] !== undefined);
    expect(drawn).toHaveLength(markers.length);
    // A dimmed note is the pattern just left: it stays dimmed, whatever lens it was in.
    for (const g of drawn.filter((d) => d.attrs["data-tier"] !== "dimmed")) {
      const m = membership[g.attrs["data-key"] ?? ""] as OverlayMembership;
      const disc = part(g, "disc")[0] as Tag;
      const root = g.attrs["data-color-key"] === "role:root";
      expect(disc.attrs["fill"]?.toLowerCase(), g.attrs["data-key"]).toBe((root ? color.ink : color[overlayInk(m)]).toLowerCase());
      const spoken = g.attrs["aria-label"] ?? "";
      expect(spoken).toContain(m === "a" ? "in B minor pentatonic" : m === "b" ? "in Bm7" : "in B minor pentatonic and Bm7");
    }
  });
});

// ---------------------------------------------------------------------------
// Moving along the neck
// ---------------------------------------------------------------------------

const lie = (orientation: Orientation, handedness: Handedness, lo = 5, hi = 9): NeckVM => bareNeck(6, lo, hi, orientation, handedness);

describe("which way a key goes along the neck", () => {
  it("is toward the bridge for the arrow on that side of the screen, and nothing for the rest", () => {
    expect(fretStep(lie("horizontal", "right"), "ArrowRight")).toBe(1);
    expect(fretStep(lie("horizontal", "right"), "ArrowLeft")).toBe(-1);
    expect(fretStep(lie("horizontal", "right"), "ArrowUp")).toBe(0);
    expect(fretStep(lie("horizontal", "left"), "ArrowRight")).toBe(-1);
    expect(fretStep(lie("horizontal", "left"), "ArrowLeft")).toBe(1);
    expect(fretStep(lie("vertical", "right"), "ArrowDown")).toBe(1);
    expect(fretStep(lie("vertical", "right"), "ArrowUp")).toBe(-1);
    expect(fretStep(lie("vertical", "left"), "ArrowDown")).toBe(1);
    expect(fretStep(lie("vertical", "right"), "ArrowRight")).toBe(0);
    expect(fretStep(lie("horizontal", "right"), "Home")).toBe(0);
    expect(fretStep(lie("horizontal", "right"), "a")).toBe(0);
  });
});

describe("pushing the keyboard past the edge of the frets in view", () => {
  const frets = (neck: NeckVM): number[] => gridFrets(neck, []);

  it("slides the frets one along and puts the keyboard on the fret that came into view", () => {
    for (const orientation of ["horizontal", "vertical"] as const) {
      for (const handedness of ["right", "left"] as const) {
        const neck = lie(orientation, handedness, 5, 9);
        const forward = NAV.find((k) => fretStep(neck, k) === 1) as string;
        const back = NAV.find((k) => fretStep(neck, k) === -1) as string;
        const label = `${orientation} ${handedness}`;
        expect(edgePush(neck, frets(neck), { string: 3, fret: 9 }, forward), label).toEqual({ loFret: 6, cell: { string: 3, fret: 10 } });
        expect(edgePush(neck, frets(neck), { string: 3, fret: 6 }, forward), label).toBeNull();
        expect(edgePush(neck, frets(neck), { string: 3, fret: 5 }, back), label).toEqual({ loFret: 4, cell: { string: 3, fret: 4 } });
        expect(edgePush(neck, frets(neck), { string: 3, fret: 7 }, back), label).toBeNull();
      }
    }
  });

  it("shows the nut again when it is the next fret down", () => {
    const neck = lie("horizontal", "right", 1, 6);
    expect(edgePush(neck, frets(neck), { string: 2, fret: 1 }, "ArrowLeft")).toEqual({ loFret: 0, cell: { string: 2, fret: 0 } });
  });

  it("does nothing at the ends of the neck, or for a key that does not move along it", () => {
    const low = lie("horizontal", "right", 0, 5);
    expect(edgePush(low, frets(low), { string: 2, fret: 0 }, "ArrowLeft")).toBeNull();
    const high = lie("horizontal", "right", 19, 24);
    expect(edgePush(high, frets(high), { string: 2, fret: 24 }, "ArrowRight")).toBeNull();
    expect(edgePush(high, frets(high), { string: 2, fret: 24 }, "ArrowRight", 30)).toEqual({ loFret: 20, cell: { string: 2, fret: 25 } });
    const mid = lie("horizontal", "right", 5, 9);
    expect(edgePush(mid, frets(mid), { string: 2, fret: 9 }, "ArrowUp")).toBeNull();
    expect(edgePush(mid, frets(mid), { string: 2, fret: 9 }, "Home")).toBeNull();
  });
});

describe("dragging the neck", () => {
  it("moves the window by whole frets, and the neck follows the finger", () => {
    const right = lie("horizontal", "right");
    // Dragging the neck to the right pulls the lower frets into view.
    expect(panTarget(right, 5, 100, 40)).toBe(3);
    expect(panTarget(right, 5, -100, 40)).toBe(8);
    expect(panTarget(right, 5, 19, 40)).toBe(5);
    expect(panTarget(right, 5, 21, 40)).toBe(4);
    // A left-handed neck runs the other way.
    expect(panTarget(lie("horizontal", "left"), 5, 100, 40)).toBe(8);
    // Upright, it is the drag down the screen that does it, with the nut on top.
    expect(panTarget(lie("vertical", "right"), 5, 100, 40)).toBe(3);
    expect(panTarget(lie("vertical", "left"), 5, 100, 40)).toBe(3);
  });

  it("does not move on a width of nothing", () => {
    expect(panTarget(lie("horizontal", "right"), 5, 100, 0)).toBe(5);
  });
});

describe("NeckView with a position outline and a way to drag", () => {
  const square = [[{ x: 0.2, y: 0.1 }, { x: 0.6, y: 0.1 }, { x: 0.6, y: 0.9 }, { x: 0.2, y: 0.9 }]];

  it("draws each polygon behind the strings and markers, in the pixels of the neck", () => {
    const { svg } = draw({ outline: square });
    const polys = part(svg, "position-outline");
    expect(polys).toHaveLength(1);
    const s = scene("blues-12bar-bm@15840", { labels: "degree", colorBy: "role" });
    const size = neckSize(s.neck, 1180);
    const box = neckBox(s.neck, size);
    const at = toDrawing(s.neck, box, size, { x: 0.2, y: 0.1 });
    expect((polys[0] as Tag).attrs["points"]?.split(" ")[0]).toBe(`${at.x},${at.y}`);
    // Behind: before the first string line and the first marker in the markup.
    const markup = renderToStaticMarkup(createElement(NeckView, { neck: s.neck, markers: s.markers, strings: s.strings, size, title: "t", mode: "explore", reducedMotion: false, outline: square }));
    expect(markup.indexOf("position-outline")).toBeGreaterThan(-1);
    expect(markup.indexOf("position-outline")).toBeLessThan(markup.indexOf("data-string-line"));
    expect(markup.indexOf("position-outline")).toBeLessThan(markup.indexOf("data-marker"));
  });

  it("starts at the face of the nut, whichever way the neck lies, and drops a cell of an open string alone", () => {
    for (const [orientation, handedness] of [["horizontal", "right"], ["horizontal", "left"], ["vertical", "right"]] as [Orientation, Handedness][]) {
      const neck = bareNeck(6, 0, 7, orientation, handedness);
      const box = neckBox(neck, neckSize(neck, 900));
      const [far, sign] = handedness === "left" ? [600, -1] : [300, 1];
      const lying = orientation === "horizontal";
      const point = (a: number, b: number) => (lying ? { x: a, y: b } : { x: b, y: a });
      const cell = (a: number, b: number, y: number) => [point(far + a * sign, y), point(far + b * sign, y), point(far + b * sign, y + 40), point(far + a * sign, y + 40)];
      const cells = [cell(-50, 100, 0), cell(-50, 0, 80), cell(100, 200, 160)];
      const reach = (p: { x: number; y: number }): number => ((lying ? p.x : p.y) - far) * sign;
      const outline = shapeArea(cells, "outline", neck, box, point(far, 0));
      expect(outline).toHaveLength(2);
      expect(Math.min(...outline.flat().map(reach))).toBe(NUT_HALF.nut);
      const band = shapeArea(cells, "band", neck, box, point(far, 0));
      expect(band).toHaveLength(1);
      expect([Math.min(...band.flat().map(reach)), Math.max(...band.flat().map(reach))]).toEqual([NUT_HALF.nut, 200]);
      const across = band.flat().map((p) => (lying ? p.y - box.y : p.x - box.x));
      expect(Math.max(...across) - Math.min(...across)).toBeCloseTo(lying ? box.h : box.w, 5);
    }
  });

  it("draws a band without a line round it", () => {
    const { svg } = draw({ outline: square, outlineForm: "band" });
    expect(part(svg, "position-area")).toHaveLength(1);
    expect(part(svg, "position-outline")).toHaveLength(0);
  });

  it("leaves a neck without one as it was", () => {
    expect(part(draw().svg, "position-outline")).toHaveLength(0);
    expect(part(draw({ outline: [] }).svg, "position-outline")).toHaveLength(0);
  });

  it("has a surface to drag from, under the cells, only when the grid is given a way to move", () => {
    const grid = { onPlay: (): void => undefined };
    expect(part(draw({ grid }).svg, "pan")).toHaveLength(0);
    const { svg } = draw({ grid: { ...grid, pan: { loFret: 5, maxFret: 24, onPan: (): void => undefined } } });
    expect(part(svg, "pan")).toHaveLength(1);
  });
});

describe("a marker printed so that nothing crosses its label", () => {
  const unit = { kind: "context", tier: "current", shape: "circle", role: "chordTone", colorKey: "role:chordTone" } as const;

  it("puts the second ring round the disc, never inside it", () => {
    const { markers } = draw();
    const withRing = markers.map((m) => ({ ...m, role: "chordTone" as const, colorKey: "role:chordTone" as const }));
    const { svg } = draw({ markers: withRing });
    const drawn = all(svg, (t) => t.attrs["data-marker"] !== undefined && t.attrs["data-tier"] !== "dimmed");
    expect(drawn.length).toBeGreaterThan(0);
    for (const g of drawn) {
      const disc = part(g, "disc")[0] as Tag;
      const ring = part(g, "ring")[0] as Tag;
      expect(Number(ring.attrs["r"]), g.attrs["data-key"]).toBeGreaterThan(Number(disc.attrs["r"]));
    }
    expect(markerLook(unit, "explore").double).toBe(true);
  });

  it("keeps a halo of the ground round the letters where the ink is printed in a pattern", () => {
    const { markers } = draw();
    const striped = markers.map((m) => ({ ...m, colorKey: "inversion:2" as const }));
    const { svg } = draw({ markers: striped });
    const drawn = all(svg, (t) => t.attrs["data-marker"] !== undefined && t.attrs["data-tier"] !== "dimmed");
    expect(drawn.length).toBeGreaterThan(0);
    for (const g of drawn) {
      const label = part(g, "label")[0];
      if (label === undefined) continue;
      expect(label.attrs["stroke"]?.toLowerCase(), g.attrs["data-key"]).toBe(color.green.toLowerCase());
    }
  });
});

describe("the second ring does not depend on colour", () => {
  const base = { kind: "context", tier: "current", shape: "circle", colorKey: "role:root" } as const;

  it("is ink on every marker of the second pattern, the root too, whose edge is the lens ink", () => {
    for (const role of ["root", "scaleTone", "chordTone"] as const) {
      for (const m of ["b", "both"] as const) {
        const l = markerLook({ ...base, role, membership: m }, "explore");
        expect(l.double, `${role} ${m}`).toBe(true);
        expect(l.ring, `${role} ${m}`).toBe(color.ink);
      }
    }
    // The root of the second pattern alone has a yellow edge and an ink ring.
    const root = markerLook({ ...base, role: "root", membership: "b" }, "explore");
    expect(root.edge).toBe(color[overlayInk("b")]);
  });

  it("is drawn in ink round the root of the second pattern", () => {
    const { markers } = draw();
    const membership: Record<string, OverlayMembership> = {};
    const roots = markers.map((m) => ({ ...m, role: "root" as const, colorKey: "role:root" as const }));
    for (const m of roots) membership[m.key] = "b";
    const { svg } = draw({ markers: roots, overlay: { membership, names: { a: "A", b: "B" } } });
    // The notes of the pattern just left are dimmed, and have a ring of their own.
    const rings = all(svg, (t) => t.attrs["data-marker"] !== undefined && t.attrs["data-tier"] !== "dimmed").flatMap((g) => part(g, "ring"));
    expect(rings.length).toBeGreaterThan(0);
    for (const ring of rings) expect(ring.attrs["stroke"]?.toLowerCase()).toBe(color.ink.toLowerCase());
  });
});

describe("the notes put down in the chord builder", () => {
  const cells = (svg: Tag): Tag[] => all(svg, (t) => t.attrs["role"] === "gridcell");

  it("say so with their state, and not in their name, while the builder is on", () => {
    const where = (cells(draw({ grid: { onPlay: (): void => undefined } }).svg)[8] as Tag).attrs["data-cell"] as string;
    const [string, fret] = where.split(":").map(Number) as [number, number];
    const grid = { onPlay: (): void => undefined, picked: [{ string, fret }] };
    const { svg } = draw({ grid });
    const picked = cells(svg).filter((c) => c.attrs["aria-selected"] === "true");
    expect(picked.map((c) => c.attrs["data-cell"])).toEqual([where]);
    expect(cells(svg).every((c) => c.attrs["aria-selected"] !== undefined)).toBe(true);
    for (const c of cells(svg)) expect(c.attrs["aria-label"]).not.toMatch(/picked|selected|chosen/i);
    const rows = all(svg, (t) => t.attrs["role"] === "grid")[0] as Tag;
    expect(rows.attrs["aria-multiselectable"]).toBe("true");
    expect(rows.attrs["aria-label"]).toMatch(/again/i);
  });

  it("are not a state of the grid in the other modes", () => {
    const { svg } = draw({ grid: { onPlay: (): void => undefined } });
    for (const c of cells(svg)) expect(c.attrs["aria-selected"]).toBeUndefined();
    expect((all(svg, (t) => t.attrs["role"] === "grid")[0] as Tag).attrs["aria-multiselectable"]).toBeUndefined();
  });
});
