import { describe, expect, it } from "vitest";
import { createView } from "../../src/session/store";

describe("view: telling its readers", () => {
  it("wakes readers once for a change that another part read first, while it was being announced", () => {
    let count = 0;
    const view = createView(() => ({ count }), {});
    const seen: number[] = [];
    view.onStale(() => void view.getState());
    view.subscribe(() => seen.push(view.getState().count));
    count = 1;
    view.refresh();
    expect(seen).toEqual([1]);
    view.refresh();
    expect(seen, "nothing new to tell").toEqual([1]);
    count = 2;
    view.refresh();
    expect(seen).toEqual([1, 2]);
  });

  it("does not wake a new reader for what changed before it came", () => {
    let count = 0;
    const view = createView(() => ({ count }), {});
    view.subscribe(() => undefined)();
    count = 1;
    view.refresh();
    let woken = 0;
    view.subscribe(() => woken++);
    view.refresh();
    expect(woken).toBe(0);
    expect(view.getState().count).toBe(1);
  });
});
