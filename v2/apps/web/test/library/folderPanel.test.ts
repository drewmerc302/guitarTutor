import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Panel } from "../../src/screens/library/FolderPanel";
import { FilesReport, type FilesRun } from "../../src/screens/library/RunReport";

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

describe("the report of files that came together", () => {
  const files = (n: number) => Array.from({ length: n }, (_, i) => ({ key: String(i), name: `file ${String(i)}.gp`, reason: "It is damaged." }));
  const report = (run: Partial<FilesRun>, left: number): string => renderToStaticMarkup(createElement(FilesReport, { run: { added: [], already: [], unread: [], ...run }, left, onClose: noop }));

  it("counts each group and names its files with the reason, folded when they are many", () => {
    const html = report({ added: ["a", "b"], already: files(1), unread: files(6) }, 2);
    for (const words of ["Added 2 files", "1 file was already in your songs.", "6 files could not be read.", "file 5.gp", "It is damaged."]) expect(html).toContain(words);
    expect(html.match(/<details/g)).toHaveLength(1);
    expect(html).toContain("Show the 6");
  });

  it("does not say that files are added which were taken out again, or that never were", () => {
    expect(report({ added: ["a"], unread: files(1) }, 0)).toContain("The added files were taken out again");
    expect(report({ unread: files(2) }, 0)).toContain("Nothing was added");
  });
});
