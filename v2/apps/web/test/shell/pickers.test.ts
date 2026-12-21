import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SessionProvider } from "../../src/session";
import { KeyPicker } from "../../src/shell/Pickers";
import { all, parse, type Tag } from "../neck/support/markup";
import { fakeSession } from "../session/fake";

const text = (tag: Tag): string => tag.text + tag.children.map(text).join("");

async function draw(tonic: { letter: "C" | "G" | "B" | "F"; accidental: -1 | 0 | 1 }): Promise<Tag> {
  const fake = await fakeSession();
  const base = fake.session.shell.getState();
  fake.set("shell", { context: { ...base.context, tonic } });
  return parse(renderToStaticMarkup(createElement(SessionProvider, { session: fake.session }, createElement("div", { className: "op" }, createElement(KeyPicker)))));
}

describe("the key picker", () => {
  it("picks the key note on the dial, round the circle of fifths from C, with the one in use checked", async () => {
    const out = await draw({ letter: "B", accidental: -1 });
    const group = all(out, (t) => t.attrs["role"] === "radiogroup");
    expect(group).toHaveLength(1);
    expect(group[0]?.attrs["aria-label"]).toBe("Key note");
    const labels = all(out, (t) => t.name === "label" && t.attrs["data-dial"] !== undefined).map(text);
    expect(labels).toEqual(["C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F"]);
    expect(all(out, (t) => t.name === "input" && t.attrs["type"] === "radio" && t.attrs["checked"] !== undefined).map((r) => r.attrs["value"])).toEqual(["Bb"]);
  });

  it("writes the key note large in the middle of the dial", async () => {
    const out = await draw({ letter: "F", accidental: 1 });
    const middle = all(out, (t) => t.attrs["data-part"] === "dial-middle");
    expect(middle.map((m) => text(m).trim())).toEqual(["F#"]);
  });

  it("keeps the mode where it was, in a list", async () => {
    const out = await draw({ letter: "C", accidental: 0 });
    const selects = all(out, (t) => t.name === "select");
    expect(selects.length).toBeGreaterThanOrEqual(2);
    const labels = all(out, (t) => t.name === "label" && t.attrs["for"] !== undefined).map((l) => text(l).trim());
    expect(labels).toContain("Mode");
    expect(labels).toContain("Key note, from a list");
  });
});
