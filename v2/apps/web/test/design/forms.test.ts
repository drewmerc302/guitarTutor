import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Disclosure, FilePicker, Range, SearchField, Select, Tabs, TextField, Toggle } from "../../src/design";
import { all, parse, type Tag } from "../neck/support/markup";

const noop = (): void => undefined;
const draw = (node: ReactElement): Tag => parse(renderToStaticMarkup(node));
const byName = (tag: Tag, name: string): Tag[] => all(tag, (t) => t.name === name);
const first = (tag: Tag, name: string): Tag => {
  const found = byName(tag, name)[0];
  if (found === undefined) throw new Error(`no <${name}>`);
  return found;
};
/** The texts a field is described by, in order. */
const noteOf = (tag: Tag, field: Tag): string | undefined =>
  (field.attrs["aria-describedby"] ?? "")
    .split(" ")
    .flatMap((id) => all(tag, (t) => t.attrs.id === id).map((t) => t.text))
    .join("; ");
/** Six options: a list. Five or fewer are drawn as a row of choices. */
const SIX = ["x", "y", "z", "u", "v", "w"].map((value) => ({ value, label: value.toUpperCase() }));
/** The texts inside a live region. */
const announced = (tag: Tag): string[] => all(tag, (t) => t.attrs["aria-live"] === "polite").flatMap((t) => all(t, (c) => c.text !== "").map((c) => c.text));

describe("text, search and select", () => {
  const FIELDS: [string, string, ReactElement][] = [
    ["TextField", "input", createElement(TextField, { label: "Name", value: "x", onChange: noop, hint: "Shown in your library" })],
    ["SearchField", "input", createElement(SearchField, { label: "Name", value: "x", onChange: noop, hint: "Shown in your library" })],
    ["Select", "select", createElement(Select, { label: "Name", options: SIX, value: "x", onChange: noop, hint: "Shown in your library" })],
  ];

  it.each(FIELDS)("%s is a native field with a label and a described hint", (_, element, node) => {
    const out = draw(node);
    const field = first(out, element);
    expect(first(out, "label").attrs.for).toBe(field.attrs.id);
    expect(noteOf(out, field)).toBe("Shown in your library");
    expect(field.attrs["aria-invalid"]).toBeUndefined();
  });

  it("says what is wrong after the hint and marks the field", () => {
    const out = draw(createElement(TextField, { label: "Notes", value: "rot", onChange: noop, hint: "For example b3", error: "There is no note called rot" }));
    const field = first(out, "input");
    expect(field.attrs["aria-invalid"]).toBe("true");
    expect(noteOf(out, field)).toBe("For example b3; There is no note called rot");
  });

  it("offers to clear a search only when there is one", () => {
    const search = (value: string): Tag => draw(createElement(SearchField, { label: "Search", value, onChange: noop }));
    expect(first(search("blues"), "input").attrs.type).toBe("search");
    expect(byName(search("blues"), "button").map((b) => [b.text, b.attrs["aria-label"]])).toEqual([["Clear", "Clear search"]]);
    expect(byName(search(""), "button")).toHaveLength(0);
  });
});

describe("errors", () => {
  type WithError = [string, (error?: string) => ReactElement];
  const PIECES: WithError[] = [
    ["TextField", (error) => createElement(TextField, { label: "A", value: "", onChange: noop, error })],
    ["SearchField", (error) => createElement(SearchField, { label: "A", value: "", onChange: noop, error })],
    ["Select", (error) => createElement(Select, { label: "A", options: SIX, value: "x", onChange: noop, error })],
    ["Toggle", (error) => createElement(Toggle, { label: "A", checked: false, onChange: noop, error })],
    ["Range", (error) => createElement(Range, { label: "A", value: 1, min: 0, max: 2, onChange: noop, error })],
    ["FilePicker", (error) => createElement(FilePicker, { label: "A", onFile: noop, error })],
  ];

  it.each(PIECES)("%s has a live region waiting for one, and is marked and described by it", (_, piece) => {
    const before = draw(piece());
    expect(all(before, (t) => t.attrs["aria-live"] === "polite")).toHaveLength(1);
    expect(announced(before)).toEqual([]);
    const out = draw(piece("That is wrong"));
    expect(announced(out)).toEqual(["That is wrong"]);
    const fields = [...byName(out, "input"), ...byName(out, "select")];
    for (const field of fields) {
      expect(noteOf(out, field)).toBe("That is wrong");
      expect(field.attrs["aria-invalid"]).toBe("true");
    }
  });
});

describe("Toggle", () => {
  it("is a native box inside its label", () => {
    const label = first(draw(createElement(Toggle, { label: "Count in", checked: true, onChange: noop })), "label");
    expect(first(label, "input").attrs.type).toBe("checkbox");
    expect(all(label, (t) => (t.attrs.class ?? "").includes("op-toggle-name"))[0]?.text).toBe("Count in");
  });
});

describe("Range", () => {
  const out = draw(createElement(Range, { label: "Sound delay", unit: "ms", value: -40, min: -300, max: 300, step: 10, onChange: noop }));

  it("has a slider and a box to type in, each with a name of its own", () => {
    const [slider, typed] = byName(out, "input") as [Tag, Tag];
    expect([slider.attrs.type, slider.attrs.min, slider.attrs.max, slider.attrs.step, slider.attrs.value]).toEqual(["range", "-300", "300", "10", "-40"]);
    expect(slider.attrs["aria-valuetext"]).toBe("-40 ms");
    expect(first(out, "label").attrs.for).toBe(slider.attrs.id);
    expect(typed.attrs["aria-label"]).toBe("Sound delay in ms, typed");
    expect(typed.attrs.value).toBe("-40");
  });
});

describe("FilePicker", () => {
  it("is a native file input with a label", () => {
    const out = draw(createElement(FilePicker, { label: "Choose a song file", accept: ".gp5", hint: "Guitar Pro", onFile: noop }));
    const input = first(out, "input");
    expect([input.attrs.type, input.attrs.accept]).toEqual(["file", ".gp5"]);
    expect(first(out, "label").attrs.for).toBe(input.attrs.id);
    expect(noteOf(out, input)).toBe("Guitar Pro");
  });
});

describe("Disclosure", () => {
  it("is a native one", () => {
    const details = first(draw(createElement(Disclosure, { summary: "What was found", children: "Two tracks" })), "details");
    expect(first(details, "summary").text).toBe("What was found");
    expect(details.attrs.open).toBeUndefined();
  });
});

describe("Tabs", () => {
  const out = draw(
    createElement(Tabs, {
      label: "Kind",
      tabs: [
        { id: "scale", label: "Scale" },
        { id: "chord", label: "Chord" },
      ],
      value: "chord",
      onChange: noop,
      children: "Pick a chord.",
    }),
  );
  const role = (r: string): Tag[] => all(out, (t) => t.attrs.role === r);

  it("has one chosen tab, the only one Tab stops at", () => {
    expect(role("tablist")[0]?.attrs["aria-label"]).toBe("Kind");
    expect(role("tab").map((t) => [t.text, t.attrs["aria-selected"], t.attrs.tabindex])).toEqual([
      ["Scale", "false", "-1"],
      ["Chord", "true", "0"],
    ]);
  });

  it("puts no tab stop or focus on the row itself", () => {
    expect(role("tablist")[0]?.attrs.tabindex).toBeUndefined();
  });

  it("ties the panel to it", () => {
    const [panel, chosen] = [role("tabpanel")[0], role("tab")[1]];
    expect(panel?.attrs["aria-labelledby"]).toBe(chosen?.attrs.id);
    expect(chosen?.attrs["aria-controls"]).toBe(panel?.attrs.id);
  });
});
