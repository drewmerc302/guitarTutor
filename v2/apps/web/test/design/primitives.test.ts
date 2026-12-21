import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button, Choice, Heading, Stepper } from "../../src/design";

const noop = (): void => undefined;
const count = (html: string, re: RegExp): number => html.match(re)?.length ?? 0;

describe("Button", () => {
  it("is a real button that does not submit a form", () => {
    const html = renderToStaticMarkup(createElement(Button, { onClick: noop }, "Play"));
    expect(html).toMatch(/^<button type="button"[^>]*>Play<\/button>$/);
  });

  it("passes the disabled state and accessible name through", () => {
    const html = renderToStaticMarkup(createElement(Button, { disabled: true, "aria-label": "Play the piece" }, "Play"));
    expect(html).toContain("disabled");
    expect(html).toContain('aria-label="Play the piece"');
  });
});

describe("Choice", () => {
  const html = (value: string): string =>
    renderToStaticMarkup(
      createElement(Choice, {
        legend: "Labels",
        options: [
          { value: "degree", label: "Degree" },
          { value: "note", label: "Note" },
        ],
        value,
        onChange: noop,
      }),
    );

  it("is a fieldset of labelled radio inputs with one name", () => {
    const out = html("note");
    expect(out).toMatch(/^<fieldset[^>]*><legend[^>]*>Labels<\/legend>/);
    expect(count(out, /<label/g)).toBe(2);
    expect(count(out, /type="radio"/g)).toBe(2);
    expect(new Set([...out.matchAll(/ name="([^"]+)"/g)].map((m) => m[1])).size).toBe(1);
  });

  it("checks the current value only", () => {
    const inputs = [...html("note").matchAll(/<input[^>]*>/g)].map((m) => m[0].includes("checked"));
    expect(inputs).toEqual([false, true]);
  });
});

describe("Stepper", () => {
  const html = (value: number): string =>
    renderToStaticMarkup(createElement(Stepper, { label: "Tempo", value, min: 40, max: 200, step: 5, format: (v) => `${v} bpm`, onChange: noop }));

  it("is a named group with two buttons and the formatted value", () => {
    const out = html(95);
    expect(out).toMatch(/role="group"/);
    expect(out).toContain("Tempo");
    expect(out).toContain("95 bpm");
    expect(out).toContain('aria-label="\u2212 Decrease tempo"');
    expect(out).toContain('aria-label="+ Increase tempo"');
    expect(count(out, /disabled/g)).toBe(0);
  });

  it("marks the button that would leave the range as unavailable, and leaves it focusable", () => {
    const off = (value: number): (string | undefined)[] =>
      [...html(value).matchAll(/<button[^>]*>/g)].filter((m) => m[0].includes('aria-disabled="true"')).map((m) => /aria-label="([^"]*)"/.exec(m[0])?.[1]);
    expect(off(40)).toEqual(["\u2212 Decrease tempo"]);
    expect(off(200)).toEqual(["+ Increase tempo"]);
    for (const value of [40, 200]) expect(html(value)).not.toMatch(/ disabled/);
  });
});

describe("Stepper: what a screen reader hears", () => {
  const html = (quiet?: boolean): string =>
    renderToStaticMarkup(createElement(Stepper, { label: "Bar", value: 3, min: 1, max: 12, format: (v) => `${v} of 12`, onChange: noop, ...(quiet === undefined ? {} : { quiet }) }));

  it("has the visible sign in the name of each button, so that what is read out is what is seen", () => {
    const out = html();
    expect(out).toMatch(/<button[^>]*aria-label="\u2212 Decrease bar"[^>]*>\u2212<\/button>/);
    expect(out).toMatch(/<button[^>]*aria-label="\+ Increase bar"[^>]*>\+<\/button>/);
  });

  it("announces its value when it changes, as an output, unless it is told to be quiet", () => {
    expect(html()).toMatch(/<output[^>]*>3 of 12<\/output>/);
    expect(html(false)).toMatch(/<output[^>]*>3 of 12<\/output>/);
  });

  it("shows a quiet value as plain text: no output, no live region, nothing read out when the value moves", () => {
    const out = html(true);
    expect(out).not.toContain("<output");
    expect(out).not.toMatch(/aria-live|role="status"/);
    expect(out).toMatch(/<span[^>]*class="op-stepper-value"[^>]*>3 of 12<\/span>/);
  });
});

describe("Heading", () => {
  it("keeps the level and the size apart, and the words as written", () => {
    const html = renderToStaticMarkup(createElement(Heading, { level: 4, size: 56, ruled: true, children: "Bb minor pentatonic" }));
    expect(html).toMatch(/^<h4 [^>]*>Bb minor pentatonic<\/h4>$/);
  });
});
