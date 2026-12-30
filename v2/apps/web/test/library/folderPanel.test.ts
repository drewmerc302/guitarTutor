import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Panel } from "../../src/screens/library/FolderPanel";

const noop = (): void => undefined;
const ended = (how: "done" | "stopped" | "room"): string =>
  renderToStaticMarkup(
    createElement(Panel, {
      phase: { at: "ended", run: { added: ["a"], unread: [], skipped: 0, ended: how } },
      onPick: noop, onList: noop,
      onAdd: noop,
      onCancel: noop,
      onStop: noop,
    }),
  );

describe("the folder panel when the device has no room", () => {
  it("says so once: the panel is not an alert on top of what the page says", () => {
    const html = ended("room");
    expect(html).toContain("no room left");
    expect(html).not.toContain('role="alert"');
  });
});
