import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Toggle } from "../../src/design";
import { Toast } from "../../src/parts";
import { TuningReadout } from "../../src/screens/setup";
import { SessionProvider } from "../../src/session";
import { UNDO_KEY } from "../../src/shell/keys";
import { all, parse, type Tag } from "../neck/support/markup";
import { fakeSession } from "../session/fake";

/** The findings of the accessibility review of UX step 2 (docs/overnight-gates/a11y-ux2.md) that a unit test can hold. */
const words = (tag: Tag): string => tag.text + tag.children.map(words).join("");
const noop = (): void => undefined;

describe("1. the Added note says which key takes the file out again", () => {
  const out = parse(renderToStaticMarkup(createElement(Toast, { message: { id: 1, text: "Added Minor blues in B", undo: true }, onUndo: noop })));

  it("says it in its live region, in the same words as the key list", () => {
    const region = all(out, (t) => t.attrs.role === "status")[0] as Tag;
    expect(words(region)).toContain(`Press ${UNDO_KEY.keys} to undo.`);
  });

  it("marks the shortcut on the Undo button", () => {
    const button = all(out, (t) => t.name === "button")[0] as Tag;
    expect(button.attrs["aria-keyshortcuts"]).toBe(UNDO_KEY.keys);
  });
});

describe("2. the tuning readout says it opens Settings", () => {
  it("is named with the words you see first, then where it goes", async () => {
    const fake = await fakeSession();
    const base = fake.session.shell.getState();
    fake.set("shell", { instrument: { ...base.instrument, words: "Drop D, capo 2", standard: false } });
    const page = parse(renderToStaticMarkup(createElement(SessionProvider, { session: fake.session }, createElement(TuningReadout))));
    const button = all(page, (t) => t.name === "button")[0] as Tag;
    expect(words(button)).toContain("Drop D, capo 2");
    expect(button.attrs["aria-label"]).toBe("Drop D, capo 2. Change in Settings");
  });
});

describe("6. a toggle's name has a space between the label and the state", () => {
  it("is in the text itself, not in the layout", () => {
    const label = all(parse(renderToStaticMarkup(createElement(Toggle, { label: "Count in", checked: true, onChange: noop }))), (t) => t.name === "label")[0] as Tag;
    expect(words(label)).toBe("Count in on");
    const named = all(parse(renderToStaticMarkup(createElement(Toggle, { label: "Loop", state: "bars 9 to 12", checked: true, onChange: noop }))), (t) => t.name === "label")[0] as Tag;
    expect(words(named)).toBe("Loop bars 9 to 12");
  });
});
