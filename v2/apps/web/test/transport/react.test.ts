import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { useRuntimeSnapshot, type RuntimeSnapshot } from "../../src/transport";
import { rig } from "./harness";

describe("useRuntimeSnapshot", () => {
  it("reads the runtime's current snapshot through useSyncExternalStore", () => {
    const { runtime } = rig("blues-12bar-bm", { speed: 0.5 });
    runtime.seek({ kind: "bar", bar: 3 });
    function Probe() {
      const s = useRuntimeSnapshot(runtime);
      return createElement("span", null, `bar ${s.position.bar} speed ${s.settings.speed} fps ${s.fps}`);
    }
    expect(renderToString(createElement(Probe))).toContain("bar 3 speed 0.5 fps 0");
  });

  it("subscribes through the runtime's own subscribe and getSnapshot", () => {
    const { runtime } = rig("blues-12bar-bm");
    const snapshot: RuntimeSnapshot = runtime.getSnapshot();
    const calls: string[] = [];
    const spy = {
      getSnapshot: () => {
        calls.push("get");
        return snapshot;
      },
      subscribe: (l: () => void) => runtime.subscribe(l),
    };
    function Probe() {
      return createElement("i", null, String(useRuntimeSnapshot(spy).playing));
    }
    expect(renderToString(createElement(Probe))).toContain("false");
    expect(calls.length).toBeGreaterThan(0);
  });
});
