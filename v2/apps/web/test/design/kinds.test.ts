import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  Button,
  Choice,
  ChoiceButton,
  Disclosure,
  FieldButton,
  FilePicker,
  Go,
  LinkButton,
  ListRow,
  ListRows,
  Rail,
  Range,
  Readout,
  ROW_MAX,
  SearchField,
  Select,
  Stepper,
  Tabs,
  TextField,
  TextLink,
  Toggle,
} from "../../src/design";
import { stepInGroup } from "../../src/design/kinds";
import { all, parse, type Tag } from "../neck/support/markup";

/**
 * The seven kinds of control (UX-01a, ledger J74): each is drawn one way and
 * says which it is in `data-control`, which the stylesheet and the browser
 * checks of e2e/controls.spec.ts go by.
 */
const noop = (): void => undefined;
const draw = (node: ReactElement): Tag => parse(renderToStaticMarkup(node));
const kindOf = (tag: Tag): string[] => all(tag, (t) => t.attrs["data-control"] !== undefined).map((t) => t.attrs["data-control"] ?? "");
const first = (tag: Tag, test: (t: Tag) => boolean): Tag => {
  const found = all(tag, test)[0];
  if (found === undefined) throw new Error("not found");
  return found;
};
const textOf = (tag: Tag): string => [tag.text, ...tag.children.map(textOf)].join("");
const options = (n: number): { value: string; label: string }[] => Array.from({ length: n }, (_, i) => ({ value: `v${String(i)}`, label: `Option ${String(i + 1)}` }));

describe("Command", () => {
  it("is a button of the kind command, never anything else", () => {
    const out = draw(createElement(Button, { onClick: noop }, "Save"));
    expect(kindOf(out)).toEqual(["command"]);
    expect(first(out, (t) => t.name === "button").attrs.class).toContain("op-command");
  });
});

describe("Go", () => {
  it("is the command that makes sound: of the kind go, with a play glyph that is not read out", () => {
    const out = draw(createElement(Go, { onClick: noop }, "Play"));
    const button = first(out, (t) => t.name === "button");
    expect(kindOf(out)).toEqual(["go"]);
    const glyph = first(button, (t) => t.name === "svg");
    expect(glyph.attrs["aria-hidden"]).toBe("true");
    expect(glyph.attrs["data-glyph"]).toBe("play");
    expect(textOf(button)).toBe("Play");
  });

  it("shows pause or stop while it sounds", () => {
    for (const glyph of ["pause", "stop"] as const) {
      const out = draw(createElement(Go, { glyph, onClick: noop }, glyph === "pause" ? "Pause" : "Stop"));
      expect(first(out, (t) => t.name === "svg").attrs["data-glyph"]).toBe(glyph);
    }
  });
});

describe("Choice", () => {
  it("is a row of labels of the kind choice, each with a check that shows on the chosen one", () => {
    const out = draw(createElement(Choice, { legend: "Count-in", options: options(3), value: "v1", onChange: noop }));
    expect(kindOf(out)).toEqual(["choice", "choice", "choice"]);
    const labels = all(out, (t) => t.name === "label");
    for (const label of labels) expect(all(label, (t) => (t.attrs.class ?? "").includes("op-tick"))).toHaveLength(1);
    expect(all(out, (t) => t.name === "input").map((i) => i.attrs.checked !== undefined)).toEqual([false, true, false]);
  });

  it(`is a row for up to ${String(ROW_MAX)} options and a list for more, whichever of the two a screen asks for`, () => {
    expect(ROW_MAX).toBe(5);
    for (const make of [
      (n: number) => createElement(Choice, { legend: "Rhythm", options: options(n), value: "v0", onChange: noop }),
      (n: number) => createElement(Select, { label: "Rhythm", options: options(n), value: "v0", onChange: noop }),
    ]) {
      const row = draw(make(ROW_MAX));
      expect(all(row, (t) => t.name === "select")).toHaveLength(0);
      expect(all(row, (t) => t.attrs.type === "radio")).toHaveLength(ROW_MAX);
      const list = draw(make(ROW_MAX + 1));
      expect(all(list, (t) => t.attrs.type === "radio")).toHaveLength(0);
      expect(kindOf(list)).toEqual(["field"]);
      expect(all(list, (t) => t.name === "option")).toHaveLength(ROW_MAX + 1);
    }
  });

  it("as a button keeps its pressed state, for a set where more than one can be chosen", () => {
    const on = draw(createElement(ChoiceButton, { pressed: true, onClick: noop }, "b3"));
    const button = first(on, (t) => t.name === "button");
    expect(kindOf(on)).toEqual(["choice"]);
    expect(button.attrs["aria-pressed"]).toBe("true");
    expect(all(button, (t) => (t.attrs.class ?? "").includes("op-tick"))).toHaveLength(1);
    expect(first(draw(createElement(ChoiceButton, { pressed: false, onClick: noop }, "b3")), (t) => t.name === "button").attrs["aria-pressed"]).toBe("false");
  });

  it("as a key chip is the same choice, compact and square (DX-02)", () => {
    const chip = first(draw(createElement(ChoiceButton, { pressed: true, chip: true, onClick: noop }, "A")), (t) => t.name === "button");
    expect(chip.attrs["data-control"]).toBe("choice");
    expect(chip.attrs.class?.split(" ")).toEqual(expect.arrayContaining(["op-pick", "op-chip"]));
    expect(chip.attrs["aria-pressed"]).toBe("true");
    expect(first(draw(createElement(ChoiceButton, { pressed: false, onClick: noop }, "A")), (t) => t.name === "button").attrs.class).not.toContain("op-chip");
  });
});

describe("List rows (DX-02, DX-05)", () => {
  it("are one choice in a list box (a11y finding 8): a radio group, each a full-width radio row, the chosen one checked, its check after the name", () => {
    const out = draw(
      createElement(
        ListRows,
        { label: "Scale" },
        createElement(ListRow, { pressed: false, onClick: noop }, "Major"),
        createElement(ListRow, { pressed: true, onClick: noop }, "Minor pentatonic"),
      ),
    );
    const box = first(out, (t) => (t.attrs.class ?? "").split(" ").includes("op-list"));
    expect(box.attrs.role).toBe("radiogroup");
    expect(box.attrs["aria-label"]).toBe("Scale");
    const rows = all(out, (t) => t.name === "button");
    expect(rows.map((r) => r.attrs["data-control"])).toEqual(["choice", "choice"]);
    expect(rows.map((r) => r.attrs["data-row"])).toEqual(["", ""]);
    expect(rows.map((r) => r.attrs.role)).toEqual(["radio", "radio"]);
    expect(rows.map((r) => r.attrs["aria-checked"])).toEqual(["false", "true"]);
    expect(rows.map((r) => r.attrs["aria-pressed"])).toEqual([undefined, undefined]);
    // One stop for Tab: the chosen row; the arrows move between the rows.
    expect(rows.map((r) => r.attrs.tabindex)).toEqual(["-1", "0"]);
    expect(rows.map(textOf)).toEqual(["Major", "Minor pentatonic"]);
    // The check comes after the words.
    const chosen = rows[1] as Tag;
    const last = chosen.children[chosen.children.length - 1];
    expect(last?.attrs.class).toContain("op-tick");
  });

  it("are pressed toggles in a group where more than one can be chosen", () => {
    const out = draw(
      createElement(
        ListRows,
        { label: "Degrees", multiple: true },
        createElement(ListRow, { pressed: true, onClick: noop }, "b3"),
        createElement(ListRow, { pressed: true, onClick: noop }, "5"),
      ),
    );
    expect(first(out, (t) => (t.attrs.class ?? "").split(" ").includes("op-list")).attrs.role).toBe("group");
    const rows = all(out, (t) => t.name === "button");
    expect(rows.map((r) => r.attrs.role)).toEqual([undefined, undefined]);
    expect(rows.map((r) => r.attrs["aria-pressed"])).toEqual(["true", "true"]);
    expect(rows.map((r) => r.attrs.tabindex)).toEqual([undefined, undefined]);
  });

  it("is a pressed toggle on its own, out of a list", () => {
    const row = first(draw(createElement(ListRow, { pressed: false, onClick: noop }, "Major")), (t) => t.name === "button");
    expect(row.attrs.role).toBeUndefined();
    expect(row.attrs["aria-pressed"]).toBe("false");
  });

  it("step with the arrow keys, round from the last to the first, and Home and End go to the ends", () => {
    expect(stepInGroup("ArrowDown", 0, 3)).toBe(1);
    expect(stepInGroup("ArrowRight", 2, 3)).toBe(0);
    expect(stepInGroup("ArrowUp", 0, 3)).toBe(2);
    expect(stepInGroup("ArrowLeft", 1, 3)).toBe(0);
    expect(stepInGroup("Home", 2, 3)).toBe(0);
    expect(stepInGroup("End", 0, 3)).toBe(2);
    // From no row (focus on none of them), the arrows start at an end.
    expect(stepInGroup("ArrowDown", -1, 3)).toBe(0);
    expect(stepInGroup("ArrowUp", -1, 3)).toBe(2);
    expect(stepInGroup("Enter", 0, 3)).toBeNull();
    expect(stepInGroup("ArrowDown", 0, 0)).toBeNull();
  });
});

describe("the rail (DX-03)", () => {
  it("is a landmark of its own that sets the rail's surface for what is in it", () => {
    const out = draw(createElement(Rail, { label: "What to show" }, createElement(Button, { onClick: noop }, "Save")));
    const rail = first(out, (t) => t.name === "aside");
    expect(rail.attrs.class?.split(" ")).toContain("op-rail");
    expect(rail.attrs["aria-label"]).toBe("What to show");
    expect(kindOf(rail)).toEqual(["command"]);
  });
});

describe("Toggle", () => {
  it("is a box that says its name and its state in words, on two lines", () => {
    const off = draw(createElement(Toggle, { label: "Count-in", checked: false, onChange: noop }));
    const label = first(off, (t) => t.name === "label");
    expect(label.attrs["data-control"]).toBe("toggle");
    expect(first(label, (t) => t.name === "input").attrs.type).toBe("checkbox");
    expect(textOf(first(label, (t) => (t.attrs.class ?? "").includes("op-toggle-name")))).toBe("Count-in");
    expect(textOf(first(label, (t) => (t.attrs.class ?? "").includes("op-toggle-state")))).toBe("off");
    const on = draw(createElement(Toggle, { label: "Count-in", checked: true, onChange: noop }));
    expect(textOf(first(on, (t) => (t.attrs.class ?? "").includes("op-toggle-state")))).toBe("on");
    expect(all(on, (t) => (t.attrs.class ?? "").includes("op-tick"))).toHaveLength(1);
  });

  it("says the state in the screen's own words", () => {
    const out = draw(createElement(Toggle, { label: "Loop", checked: true, state: "bar 6", onChange: noop }));
    expect(textOf(first(out, (t) => (t.attrs.class ?? "").includes("op-toggle-state")))).toBe("bar 6");
  });
});

describe("Field", () => {
  it("is what takes typing or opens a list", () => {
    expect(kindOf(draw(createElement(TextField, { label: "Name", value: "", onChange: noop })))).toEqual(["field"]);
    expect(kindOf(draw(createElement(Select, { label: "Scale", options: options(8), value: "v0", onChange: noop })))).toEqual(["field"]);
    expect(kindOf(draw(createElement(Range, { label: "Swing", value: 50, min: 50, max: 75, onChange: noop })))).toEqual(["field", "field"]);
  });

  it("carries a magnifier when it searches", () => {
    const out = draw(createElement(SearchField, { label: "Search", value: "", onChange: noop }));
    expect(kindOf(out)).toEqual(["field"]);
    expect(first(out, (t) => t.name === "svg").attrs["data-glyph"]).toBe("search");
  });

  it("as a button that opens a list, says what it holds over its value and has an arrow", () => {
    const out = draw(createElement(FieldButton, { caption: "Key", value: "A minor", onClick: noop }));
    const button = first(out, (t) => t.name === "button");
    expect(kindOf(out)).toEqual(["field"]);
    expect(textOf(first(button, (t) => (t.attrs.class ?? "").includes("op-field-caption")))).toBe("Key");
    expect(textOf(first(button, (t) => (t.attrs.class ?? "").includes("op-field-value")))).toBe("A minor");
    expect(first(button, (t) => t.name === "svg").attrs["data-glyph"]).toBe("arrow-down");
  });
});

describe("Place or link", () => {
  it("is a link in the body, underlined, with an arrow", () => {
    const out = draw(createElement(TextLink, { href: "#/explore" }, "Back to Explore"));
    const a = first(out, (t) => t.name === "a");
    expect(kindOf(out)).toEqual(["link"]);
    expect(first(a, (t) => t.name === "svg").attrs["data-glyph"]).toBe("arrow-right");
    expect(textOf(first(a, (t) => (t.attrs.class ?? "").includes("op-link-text")))).toBe("Back to Explore");
  });

  it("is drawn the same when it is a button that goes somewhere", () => {
    const out = draw(createElement(LinkButton, { onClick: noop }, "Open Slow river"));
    expect(kindOf(out)).toEqual(["link"]);
    expect(first(out, (t) => t.name === "svg").attrs["data-glyph"]).toBe("arrow-right");
  });

  it("as tabs, is a row of places", () => {
    const out = draw(createElement(Tabs, { label: "Show", tabs: [{ id: "a", label: "All" }, { id: "b", label: "Songs" }], value: "a", onChange: noop, children: "x" }));
    expect(kindOf(out)).toEqual(["place", "place"]);
  });
});

describe("Readout", () => {
  it("is a small caption over a value, and no control", () => {
    const out = draw(createElement(Readout, { caption: "Chord", children: "Bm" }));
    const box = first(out, (t) => (t.attrs.class ?? "").includes("op-readout"));
    expect(kindOf(out)).toEqual([]);
    expect(box.children.map((c) => [c.attrs.class, textOf(c)])).toEqual([
      ["op-readout-caption", "Chord"],
      ["op-readout-value", "Bm"],
    ]);
  });
});

describe("the rest of the kit says its kind too", () => {
  it("a stepper's buttons are commands", () => {
    expect(kindOf(draw(createElement(Stepper, { label: "Tempo", value: 90, min: 20, max: 400, onChange: noop })))).toEqual(["command", "command"]);
  });

  it("a fold opens with a command", () => {
    const out = draw(createElement(Disclosure, { summary: "More", children: "x" }));
    expect(first(out, (t) => t.name === "summary").attrs["data-control"]).toBe("command");
  });

  it("a file is chosen with a command", () => {
    expect(kindOf(draw(createElement(FilePicker, { label: "Choose a file", onFile: noop })))).toEqual(["command"]);
  });
});
