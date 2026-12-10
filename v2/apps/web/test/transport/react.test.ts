import * as React from "react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { useRuntimeSelector, useRuntimeSnapshot, type RuntimeSnapshot } from "../../src/transport";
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

/**
 * There is no DOM or test renderer in the workspace, so the hooks run on a
 * minimal dispatcher that follows the contract of `useSyncExternalStore`: the
 * component re-renders when the store notifies and `getSnapshot()` is no longer
 * `Object.is` to the value of the last render. `useRef` keeps its slot.
 */
interface Slot {
  value?: unknown;
  getSnapshot?: () => unknown;
  ref?: { current: unknown };
}

const internals = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } })
  .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

function mount<T>(use: () => T): { renders: () => number; value: () => T; unmount: () => void } {
  const slots: Slot[] = [];
  const unsubscribes: (() => void)[] = [];
  let cursor = 0;
  let renders = 0;
  let result: T;

  const dispatcher = {
    useRef(initial: unknown) {
      const slot = (slots[cursor] ??= { ref: { current: initial } });
      cursor++;
      return slot.ref;
    },
    useSyncExternalStore(subscribe: (l: () => void) => () => void, getSnapshot: () => unknown) {
      const i = cursor++;
      const value = getSnapshot();
      let slot = slots[i];
      if (slot === undefined) {
        const created: Slot = { value };
        slot = created;
        slots[i] = created;
        unsubscribes.push(
          subscribe(() => {
            if (!Object.is((created.getSnapshot ?? getSnapshot)(), created.value)) render();
          }),
        );
      }
      slot.value = value;
      slot.getSnapshot = getSnapshot;
      return value;
    },
  };

  function render(): void {
    const previous = internals.H;
    internals.H = dispatcher;
    cursor = 0;
    renders++;
    try {
      result = use();
    } finally {
      internals.H = previous;
    }
  }

  render();
  return { renders: () => renders, value: () => result, unmount: () => unsubscribes.forEach((u) => u()) };
}

describe("useRuntimeSelector", () => {
  const BLUES = "blues-12bar-bm";

  it("a consumer of a slice that no frame changes does not re-render when only fps and audioTime change", () => {
    const { world, runtime } = rig(BLUES);
    const everything = mount(() => useRuntimeSnapshot(runtime));
    const speed = mount(() => useRuntimeSelector(runtime, (s) => s.settings.speed));
    const flag = mount(() => useRuntimeSelector(runtime, (s) => ({ playing: s.playing, camera: s.settings.camera }), (a, b) => a.playing === b.playing && a.camera === b.camera));
    runtime.play();
    world.seconds(1);
    // The snapshot consumer re-renders for every published frame.
    expect(everything.renders()).toBeGreaterThan(50);
    expect(runtime.getSnapshot().fps).toBeGreaterThan(50);
    // The slice consumers rendered once, and once more when play flipped `playing` (the object slice).
    expect(speed.renders()).toBe(1);
    expect(speed.value()).toBe(1);
    expect(flag.renders()).toBe(2);
    expect(flag.value().playing).toBe(true);
  });

  it("re-renders when the slice changes, once per change", () => {
    const { world, runtime } = rig(BLUES);
    const speed = mount(() => useRuntimeSelector(runtime, (s) => s.settings.speed));
    const bar = mount(() => useRuntimeSelector(runtime, (s) => s.position.bar));
    runtime.play();
    world.seconds(0.5);
    runtime.setSpeed(0.5);
    expect(speed.renders()).toBe(2);
    expect(speed.value()).toBe(0.5);
    runtime.setSpeed(0.5);
    world.seconds(0.5);
    expect(speed.renders()).toBe(2);
    const barRenders = bar.renders();
    runtime.seek({ kind: "bar", bar: 4 });
    expect(bar.value()).toBe(4);
    expect(bar.renders()).toBe(barRenders + 1);
    speed.unmount();
    bar.unmount();
  });

  it("an inline selector (a new function every render) still renders once per change of the slice", () => {
    const { world, runtime } = rig(BLUES);
    const slice = mount(() => useRuntimeSelector(runtime, (s) => s.position.bar * 2));
    runtime.play();
    world.seconds(0.3);
    const n = slice.renders();
    world.seconds(0.5);
    expect(slice.renders()).toBe(n);
    runtime.seek({ kind: "bar", bar: 3 });
    expect(slice.value()).toBe(6);
    expect(slice.renders()).toBe(n + 1);
  });

  it("renders on the server from the current snapshot", () => {
    const { runtime } = rig(BLUES);
    runtime.seek({ kind: "bar", bar: 5 });
    function Probe() {
      return createElement("b", null, `bar ${useRuntimeSelector(runtime, (s) => s.position.bar)}`);
    }
    expect(renderToString(createElement(Probe))).toContain("bar 5");
  });
});
