import { readFileSync } from "node:fs";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Select, Toggle } from "../../src/design";
import { Toast } from "../../src/parts";
import { all, parse, type Tag } from "../neck/support/markup";
import { BLUES, importFixture, sessionRig } from "../session/rig";

/** The six findings of the accessibility review of UX step 1 (docs/overnight-gates/a11y-ux1.md). */
const read = (path: string): string => readFileSync(new URL(`../../src/${path}`, import.meta.url), "utf8");
const draw = (node: ReactElement): Tag => parse(renderToStaticMarkup(node));
const words = (tag: Tag): string => tag.text + tag.children.map(words).join("");
const noop = (): void => undefined;
const NOTE = { id: 1, text: "Added Minor blues in B", undo: true };

/** The rule blocks of a stylesheet whose selector contains `needle`. */
const rules = (css: string, needle: string): string[] =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => (m[1] ?? "").includes(needle)).map((m) => `${m[1] ?? ""}{${m[2] ?? ""}}`);

describe("1. the note's focus ring", () => {
  it("is paper on the ink note, and the note does not clip it", () => {
    const css = read("parts/parts.css");
    const ring = rules(css, ".op-note").filter((r) => r.includes(":focus-visible"));
    expect(ring.length).toBeGreaterThan(0);
    expect(ring.join("\n")).toMatch(/outline(-color)?:[^;]*var\(--op-paper\)/);
    for (const r of rules(css, ".op-note")) expect(r).not.toMatch(/overflow:\s*(hidden|clip)/);
  });
});

describe("2. the note waits while it is being used", () => {
  it("holds its timer while hovered or focused, and goes after the full time once let go", async () => {
    const r = await sessionRig();
    await importFixture(r, BLUES);
    const { commands } = r.session.shell;
    r.world.advance(5000);
    commands.holdToast(true);
    r.world.advance(60_000);
    expect(r.session.shell.getState().toast).not.toBeNull();
    commands.holdToast(false);
    r.world.advance(5000);
    expect(r.session.shell.getState().toast).not.toBeNull();
    r.world.advance(20_000);
    expect(r.session.shell.getState().toast).toBeNull();
  });

  it("takes holds for a message that is not there as nothing", async () => {
    const r = await sessionRig();
    r.session.shell.commands.holdToast(true);
    r.session.shell.commands.holdToast(false);
    expect(r.session.shell.getState().toast).toBeNull();
  });
});

describe("4. the note says Undo is there, and the button says what it undoes", () => {
  it("names the undo after the add", () => {
    const out = draw(createElement(Toast, { message: NOTE, onUndo: noop }));
    const button = all(out, (t) => t.name === "button")[0];
    expect(button?.attrs["aria-label"]).toBe("Undo adding Minor blues in B");
    const region = all(out, (t) => t.attrs.role === "status")[0] as Tag;
    const said = words(region).replace(button === undefined ? "" : words(button), "");
    expect(said).toMatch(/Added Minor blues in B/);
    expect(said).toMatch(/Undo/);
  });
});

describe("3. a toggle's state words are heard", () => {
  it("has no label that hides them, and does not hide them", () => {
    const out = draw(createElement(Toggle, { label: "Loop", state: "bars 9 to 12", checked: true, onChange: noop }));
    const input = all(out, (t) => t.name === "input")[0] as Tag;
    expect(input.attrs["aria-label"]).toBeUndefined();
    const hidden = all(out, (t) => t.attrs["aria-hidden"] === "true").map(words).join(" ");
    expect(hidden).not.toContain("bars 9 to 12");
    expect(words(all(out, (t) => t.name === "label")[0] as Tag)).toContain("bars 9 to 12");
  });
});

describe("5. the phone bar marks the place with a border", () => {
  it("uses a border, which forced colors keep, and no box-shadow", () => {
    const css = read("shell/shell.css");
    const current = rules(css, ".shell-bottom a[aria-current").join("\n");
    expect(current).toMatch(/border-top[^;]*solid/);
    expect(current).not.toMatch(/box-shadow/);
  });
});

describe("6. disabled choices and toggles keep the focus", () => {
  const FEW = [
    { value: "a", label: "A" },
    { value: "b", label: "B" },
  ];
  it("a disabled row is aria-disabled and not disabled", () => {
    const out = draw(createElement(Select, { label: "Pattern", options: FEW, value: "a", onChange: noop, disabled: true }));
    const radios = all(out, (t) => t.attrs.type === "radio");
    expect(radios).toHaveLength(2);
    for (const radio of radios) {
      expect(radio.attrs["aria-disabled"]).toBe("true");
      expect(radio.attrs.disabled).toBeUndefined();
    }
  });
  it("a disabled toggle is aria-disabled and not disabled", () => {
    const out = draw(createElement(Toggle, { label: "Click", checked: false, onChange: noop, disabled: true }));
    const input = all(out, (t) => t.name === "input")[0] as Tag;
    expect(input.attrs["aria-disabled"]).toBe("true");
    expect(input.attrs.disabled).toBeUndefined();
  });
  it("the dashed styling follows aria-disabled", () => {
    const css = read("design/overprint.css");
    expect(rules(css, ".op-choice-option:has(input").join("\n")).toContain('aria-disabled="true"');
    expect(rules(css, ".op-toggle:has(input").join("\n")).toContain('aria-disabled="true"');
  });
});
