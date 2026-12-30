import type { MarkerKind, MarkerRole, MarkerShape, MarkerTier } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import { color, contrastRatio, type Color } from "../../src/design";
import { markerLook, type LookInput, type MarkerLook } from "../../src/neck/look";
import { EVERY_KEY } from "../design/keys";

const look = (kind: MarkerKind, rest: Partial<LookInput> = {}, mode: "play" | "explore" = "play"): MarkerLook =>
  markerLook({ kind, tier: undefined, shape: "circle", role: "scaleTone", colorKey: "role:scaleTone", ...rest }, mode);

const QUIET: [string, MarkerKind, { tier?: MarkerTier; shape?: MarkerShape }][] = [
  ["context", "context", { tier: "current" }],
  ["dimmed", "context", { tier: "dimmed" }],
  ["visiting", "visiting", { tier: "current" }],
  ["about to come", "visiting", { tier: "dimmed" }],
  ["upcoming next", "upcoming", { shape: "ring" }],
  ["upcoming later", "upcoming", { shape: "dot" }],
  ["bend origin", "bend-origin", { shape: "ring" }],
  ["bend target", "bend-ghost", {}],
];
const ROLES: MarkerRole[] = ["root", "chordTone", "scaleTone", "outside"];

/** Everything about a look but its colours. */
const withoutColour = (l: MarkerLook): string =>
  [l.ground === color.ink ? "reversed" : "open", l.pattern, l.edgeWidth, l.dash, l.double, l.landing, l.plate !== null, l.size, l.numeral !== null].join("/");

describe("markerLook in Play", () => {
  it("prints everything that is not sounding in ink on paper, whatever its colour key, but for the inks that tell shapes and keys apart", () => {
    const mono: Color[] = [color.ink, color.paper, color.faded, color.quiet];
    for (const [name, kind, rest] of QUIET) {
      for (const colorKey of EVERY_KEY) {
        for (const role of ROLES) {
          const l = look(kind, { ...rest, colorKey, role });
          if (!colorKey.startsWith("inversion:")) for (const c of [l.ground, l.edge, l.label]) expect(mono, `${name} ${colorKey}`).toContain(c);
          expect(l.plate, name).toBeNull();
        }
      }
    }
  });

  it("recolours the sounding note in its finger ink, larger, with a heavy ink edge and the second print", () => {
    const fills = [1, 2, 3, 4].map((f) => look("active", { colorKey: `finger:${f as 1 | 2 | 3 | 4}` }));
    expect(fills.map((l) => l.ground)).toEqual([color.finger1, color.finger2, color.finger3, color.finger4]);
    for (const l of fills) {
      expect(l.size).toBe("active");
      expect(l.edge).toBe(color.ink);
      expect(l.edgeWidth).toBeGreaterThan(look("context", { tier: "current" }).edgeWidth);
      expect(l.plate).not.toBeNull();
    }
    expect(fills.map((l) => l.numeral)).toEqual(["1", "2", "3", "4"]);
  });

  it("gives a sounding note a second print whatever its key, so it is never mistaken for the context", () => {
    for (const colorKey of EVERY_KEY) expect(look("active", { colorKey }).plate, colorKey).not.toBeNull();
  });

  it("tells every kind and tier apart without colour", () => {
    const marks = QUIET.map(([, kind, rest]) => withoutColour(look(kind, rest)));
    marks.push(withoutColour(look("active", { colorKey: "finger:1" })));
    expect(new Set(marks).size, marks.join("\n")).toBe(marks.length);
  });

  it("shows the root in the context, current and dimmed, by more than its label", () => {
    for (const tier of ["current", "dimmed"] as const) {
      expect(withoutColour(look("context", { tier, role: "root" }))).not.toBe(withoutColour(look("context", { tier })));
    }
  });

  it("keeps an edge of at least 3:1 on newsprint and a readable label on every look", () => {
    for (const mode of ["play", "explore"] as const) {
      for (const [name, kind, rest] of [...QUIET, ["active", "active", {}] as (typeof QUIET)[number]]) {
        for (const colorKey of EVERY_KEY) {
          for (const role of ROLES) {
            const l = look(kind, { ...rest, colorKey, role }, mode);
            expect(contrastRatio(l.edge, color.paper), `${name} edge`).toBeGreaterThanOrEqual(3);
            expect(contrastRatio(l.label, l.ground), `${name} ${colorKey} label`).toBeGreaterThanOrEqual(3);
          }
        }
      }
    }
  });
});

describe("markerLook in Explore", () => {
  it("prints the lens in colour: root ink, chord tone yellow, scale tone cyan", () => {
    const at = (role: MarkerRole): MarkerLook => look("context", { tier: "current", role, colorKey: `role:${role}` }, "explore");
    expect(at("root")).toMatchObject({ ground: color.ink, label: color.paper });
    expect(at("chordTone").ground).toBe(color.yellow);
    expect(at("scaleTone").ground).toBe(color.cyan);
    expect(at("outside").ground).toBe(color.paper);
  });
});
