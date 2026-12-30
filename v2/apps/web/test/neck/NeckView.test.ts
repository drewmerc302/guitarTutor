import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { color, contrastRatio, minimumTextContrast, type Color } from "../../src/design";
import { NeckView, neckSize, type NeckViewProps } from "../../src/neck";
import { goldenNames, scene, type SceneOptions } from "./support/frames";
import { all, parse, part, type Tag } from "./support/markup";

interface Drawn {
  root: Tag;
  svg: Tag;
  markers: Tag[];
}

function draw(name: string, props: Partial<NeckViewProps> = {}, options: SceneOptions = {}): Drawn {
  const s = scene(name, options);
  const root = parse(
    renderToStaticMarkup(createElement(NeckView, { ...s, size: neckSize(s.neck, options.orientation === "vertical" ? 900 : 1180), mode: "play", reducedMotion: false, ...props })),
  );
  const svg = all(root, (t) => t.name === "svg")[0] as Tag;
  return { root, svg, markers: all(svg, (t) => t.attrs["data-marker"] !== undefined) };
}

const ofKind = (d: Drawn, kind: string): Tag[] => d.markers.filter((m) => m.attrs["data-kind"] === kind);
const one = (tags: Tag[]): Tag => {
  expect(tags).toHaveLength(1);
  return tags[0] as Tag;
};
const disc = (marker: Tag): Tag => one(part(marker, "disc"));
const num = (tag: Tag, attr: string): number => Number(tag.attrs[attr]);
const at = (m: Tag): { x: number; y: number } => ({ x: num(m, "data-cx"), y: num(m, "data-cy") });
const stringLine = (d: Drawn, string: number): string => one(all(d.svg, (t) => t.attrs["data-string-line"] === String(string))).attrs["points"] ?? "";

describe("NeckView", () => {
  it("is a named group with one named image per marker, in drawing order", () => {
    for (const name of ["bend-full@3360", "blues-12bar-bm@15840", "seven-string@4000"]) {
      const { markers: vms } = scene(name);
      const d = draw(name);
      expect(d.svg.attrs["role"]).toBe("group");
      expect(d.markers.map((m) => m.attrs["aria-label"]).sort()).toEqual(vms.map((m) => m.a11yLabel).sort());
      for (const m of d.markers) expect(m.attrs["role"]).toBe("img");
      const z = new Map(vms.map((m) => [m.key, m.z]));
      const order = d.markers.map((m) => z.get(m.attrs["data-key"] ?? "") ?? Number.NaN);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    }
  });

  it("is named after the pattern and the frets in view, whatever is sounding", () => {
    const name = (golden: string): string | undefined => draw(golden).svg.attrs["aria-label"];
    expect(name("bend-full@3360")).toBe(`${scene("bend-full@3360").title}, frets 4 to 13`);
    for (const tick of [1440, 2400]) expect(name(`bend-full@${tick}`)).toBe(name("bend-full@3360"));
    expect(name("blues-12bar-bm@15840")).toBe(`${scene("blues-12bar-bm@15840").title}, frets 7 to 16`);
    expect(name("seven-string@2640")).toBe(`${scene("seven-string@2640").title}, open strings and frets 1 to 9`);
    expect(draw("bend-full@3360", { title: "" }).svg.attrs["aria-label"]).toBe("Frets 4 to 13");
  });

  it("keeps the fret numbers from being read out one by one", () => {
    const numbers = part(draw("bend-full@3360").svg, "fret-number");
    expect(numbers).toHaveLength(10);
    for (const n of numbers) expect(n.attrs["aria-hidden"]).toBe("true");
  });

  it("sets every label of every golden frame on an opaque disc it is readable on", () => {
    for (const name of goldenNames) {
      for (const colorBy of ["finger", "role"] as const) {
        for (const mode of ["play", "explore"] as const) {
          const d = draw(name, { mode }, { colorBy });
          const byKey = new Map(scene(name, { colorBy }).markers.map((m) => [m.key, m.label]));
          for (const m of d.markers) {
            const label = part(m, "label")[0];
            expect(label?.text ?? null, `${name} ${m.attrs["data-key"]}`).toBe(byKey.get(m.attrs["data-key"] ?? "") ?? null);
            if (label === undefined) continue;
            const ground = disc(m).attrs["fill"] as Color;
            expect(ground).toMatch(/^var\(--op-[a-z]+[1-4]?\)$/);
            expect(disc(m).attrs["fill-opacity"]).toBeUndefined();
            const px = num(label, "font-size");
            expect(contrastRatio(label.attrs["fill"] as Color, ground), `${name} ${mode} ${m.attrs["data-key"]} at ${px} px`).toBeGreaterThanOrEqual(
              minimumTextContrast(px),
            );
          }
        }
      }
    }
  });

  it("in Play uses spot ink only for what is sounding", () => {
    const spots = [color.finger1, color.finger2, color.finger3, color.finger4] as string[];
    for (const name of goldenNames) {
      const d = draw(name);
      for (const m of d.markers.filter((x) => x.attrs["data-kind"] !== "active")) {
        const used = all(m, () => true).flatMap((t) => [t.attrs["fill"], t.attrs["stroke"]]);
        for (const c of used) expect(spots, `${name} ${m.attrs["data-key"]}`).not.toContain(c);
      }
    }
    // the third finger bends
    expect(disc(one(ofKind(draw("bend-full@3360"), "active"))).attrs["fill"]).toBe(color.finger3);
  });

  it("draws the sounding note at least 36 px across, the context at least 28 px", () => {
    const d = draw("bend-full@3360");
    expect(2 * num(disc(one(ofKind(d, "active"))), "r")).toBeGreaterThanOrEqual(36);
    for (const m of ofKind(d, "context")) expect(2 * num(disc(m), "r")).toBeGreaterThanOrEqual(28);
  });

  it("shows the finger as a numeral beside the colour", () => {
    expect(one(part(one(ofKind(draw("bend-full@3360"), "active")), "finger")).children.map((c) => c.text).join("")).toBe("3");
    expect(part(one(ofKind(draw("bend-full@3360", {}, { colorBy: "role" }), "active")), "finger")).toHaveLength(0);
  });

  it("draws the board: a line per fret and string, the nut or capo, the open column, every fret number", () => {
    const seven = draw("seven-string@2640");
    const { neck } = scene("seven-string@2640");
    expect(all(seven.svg, (t) => t.attrs["data-fret-wire"] !== undefined)).toHaveLength(neck.fretWires.length);
    expect(all(seven.svg, (t) => t.attrs["data-string-line"] !== undefined)).toHaveLength(7);
    expect(part(seven.svg, "nut")).toHaveLength(1);
    expect(part(seven.svg, "open-column")).toHaveLength(1);
    expect(part(seven.svg, "fret-number").map((t) => t.text)).toEqual(neck.fretNumbers.map((n) => n.label));
    expect(part(seven.svg, "open-end")).toHaveLength(0);
    // Higher up the open strings keep a ground and a nut of their own, with a break before the first fret.
    const up = draw("bend-full@3360").svg;
    for (const name of ["open-end", "nut", "open-column", "open-break", "open-label"]) expect(part(up, name), name).toHaveLength(1);
  });

  describe("bends", () => {
    it("move the marker and its string together; origin, stem and target stay", () => {
      const rest = draw("prebend-release@2400");
      const rising = draw("bend-full@2400");
      const held = draw("bend-full@3360");
      expect(rest.markers.length).toBeGreaterThan(0);
      const [a, b] = [at(one(ofKind(rising, "active"))), at(one(ofKind(held, "active")))];
      expect(b.y).toBeGreaterThan(a.y + 10);
      for (const [d, p] of [
        [rising, a],
        [held, b],
      ] as const) {
        expect(stringLine(d, 3)).toContain(`${p.x},${p.y}`);
        expect(part(d.svg, "bend-stem")).toHaveLength(1);
      }
      expect(at(one(ofKind(held, "bend-origin")))).toEqual(at(one(ofKind(rising, "bend-origin"))));
      expect(at(one(ofKind(held, "bend-ghost")))).toEqual(at(one(ofKind(rising, "bend-ghost"))));
    });

    it("set the amount in capitals when the gauges are given, and leave it out when not", () => {
      expect(part(draw("bend-full@3360").svg, "bend-amount").map((t) => t.text)).toEqual(["FULL"]);
      expect(part(draw("bend-half@1680").svg, "bend-amount").map((t) => t.text)).toEqual(["1/2"]);
      expect(part(draw("double-stop-bend@2400").svg, "bend-amount")).toHaveLength(2);
      expect(part(draw("bend-full@3360", { bends: undefined }).svg, "bend-amount")).toHaveLength(0);
    });
  });

  it("names a bend's amount in words", () => {
    const names = (golden: string, props: Partial<NeckViewProps> = {}): (string | undefined)[] =>
      part(draw(golden, props).svg, "bend-amount").map((t) => (t.attrs["role"] === "img" ? t.attrs["aria-label"] : undefined));
    expect(names("bend-full@3360")).toEqual(["full bend"]);
    expect(names("bend-half@1680")).toEqual(["half-step bend"]);
    const [gauge] = scene("bend-full@3360").bends;
    for (const [label, spoken] of [
      ["1/4", "quarter-step bend"],
      ["3/4", "three-quarter-step bend"],
      ["1 1/2", "bend of 1 and a half steps"],
      ["2", "bend of 2 steps"],
    ] as const) {
      expect(names("bend-full@3360", { bends: [{ ...(gauge as NonNullable<typeof gauge>), label }] })).toEqual([spoken]);
    }
  });

  it("shows how much of the note is left as an arc, and none when it is over", () => {
    const arc = (name: string): string | undefined => part(draw(name).svg, "duration")[0]?.attrs["stroke-dasharray"];
    expect(arc("bend-full@2400")).toMatch(/^0\.75 /);
    expect(arc("bend-full@3360")).toMatch(/^0\.25 /);
  });

  it("marks a trill", () => {
    const s = scene("bend-full@1440");
    const markers = s.markers.map((m) => (m.kind === "active" ? { ...m, badge: "tr" as const } : m));
    expect(part(one(ofKind(draw("bend-full@1440", { markers }), "active")), "trill").flatMap((b) => b.children.map((c) => c.text)).join("")).toBe("tr");
  });

  it("draws one decorative link cue per linked note", () => {
    for (const [name, via] of [
      ["hammer-pull@720", "hammer"],
      ["hammer-pull@1680", "pull"],
      ["slide-legato@720", "slide"],
    ] as const) {
      const cue = one(all(draw(name).svg, (t) => t.attrs["data-via"] !== undefined));
      expect(cue.attrs["data-via"]).toBe(via);
      expect(cue.attrs["aria-hidden"]).toBe("true");
    }
  });

  it("pulses a new note while a clock runs, and only then", () => {
    const body = (props: Partial<NeckViewProps>): string | undefined => one(part(draw("bend-full@1440", props).svg, "pulse")).attrs["transform"];
    expect(body({ nowMs: 5000 })).toBe("scale(1.15)");
    expect(body({})).toBeUndefined();
    expect(body({ nowMs: 5000, reducedMotion: true })).toBeUndefined();
  });

  describe("with reduced motion", () => {
    it("keeps a bent note on its origin, string straight, target and amount shown", () => {
      const still = draw("bend-full@3360", { reducedMotion: true });
      expect(at(one(ofKind(still, "active")))).toEqual(at(one(ofKind(still, "bend-origin"))));
      expect(stringLine(still, 3)).toBe(stringLine(draw("bend-full@1440"), 3));
      expect(ofKind(still, "bend-ghost")).toHaveLength(1);
      expect(part(still.svg, "bend-amount").map((t) => t.text)).toEqual(["FULL"]);
    });

    it("keeps the duration ring full, whatever is left of the note", () => {
      for (const golden of ["bend-full@2400", "bend-full@3360"]) {
        const ring = one(part(draw(golden, { reducedMotion: true }).svg, "duration"));
        expect(ring.attrs["stroke-dasharray"]).toBeUndefined();
      }
    });

    it("keeps a sliding note where it was fretted", () => {
      const still = one(ofKind(draw("slide-legato@420", { reducedMotion: true }), "active"));
      const moving = one(ofKind(draw("slide-legato@420"), "active"));
      expect(at(moving).x).toBeGreaterThan(at(still).x + 20);
    });

    it("shows a slide as a badge too, in the same style, where there is no sliding to see", () => {
      const badge = (reducedMotion: boolean): (string | undefined)[] => part(draw("slide-legato@720", { reducedMotion }).svg, "technique").map((t) => t.attrs["data-technique"]);
      expect(badge(true)).toEqual(["slide"]);
      expect(badge(false)).toEqual([]);
    });

    it("shows vibrato, hammer-on and pull-off as badges instead", () => {
      const badge = (name: string, reducedMotion: boolean): (string | undefined)[] =>
        part(draw(name, { reducedMotion }).svg, "technique").map((t) => t.attrs["data-technique"]);
      expect(badge("vibrato@2400", true)).toEqual(["vibrato"]);
      expect(badge("hammer-pull@720", true)).toEqual(["hammer"]);
      expect(badge("hammer-pull@1680", true)).toEqual(["pull"]);
      for (const name of ["vibrato@2400", "hammer-pull@720"]) expect(badge(name, false)).toEqual([]);
      expect(all(draw("hammer-pull@720", { reducedMotion: true }).svg, (t) => t.attrs["data-via"] !== undefined)).toHaveLength(0);
    });
  });

  it("draws every orientation and handedness inside the drawing", () => {
    for (const orientation of ["horizontal", "vertical"] as const) {
      for (const handedness of ["right", "left"] as const) {
        const d = draw("bend-full@3360", {}, { orientation, handedness });
        const [w, h] = [num(d.svg, "width"), num(d.svg, "height")];
        for (const m of d.markers) {
          const r = num(disc(m), "r");
          const p = at(m);
          expect(Math.min(p.x, p.y, w - p.x, h - p.y), `${orientation} ${handedness} ${m.attrs["data-key"]}`).toBeGreaterThanOrEqual(r);
        }
      }
    }
  });
});
