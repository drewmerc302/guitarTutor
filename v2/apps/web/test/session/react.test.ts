import * as React from "react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SessionProvider, useCalibrationFlash, useCommands, usePlay, usePlayFrame, usePractice, usePracticeBeat, useShell } from "../../src/session";
import type { ScreenSession } from "../../src/session";
import { BLUES, importFixture, must, sessionRig } from "./rig";

interface Slot {
  value?: unknown;
  getSnapshot?: () => unknown;
  ref?: { current: unknown };
}

const internals = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } })
  .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

/** Runs a hook without a DOM, inside a provider of `session`: the minimal dispatcher of test/transport/react.test.ts, with a context. */
function mount<T>(session: ScreenSession, use: () => T): { renders: () => number; value: () => T } {
  const slots: Slot[] = [];
  let cursor = 0;
  let renders = 0;
  let result: T;
  const dispatcher = {
    useContext: () => session,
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
        subscribe(() => {
          if (!Object.is((created.getSnapshot ?? getSnapshot)(), created.value)) render();
        });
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
  return { renders: () => renders, value: () => result };
}

describe("the session in React", () => {
  it("gives a component the state and the commands of its screen", async () => {
    const { session } = await sessionRig();
    function Probe() {
      const { state, commands } = usePractice();
      return createElement("p", null, `${String(state.tempo)} ${typeof commands.start}`);
    }
    session.practice.commands.setTempo(93);
    expect(renderToString(createElement(SessionProvider, { session, children: createElement(Probe) }))).toContain("93 function");
  });

  it("says what is missing without a provider", () => {
    const Probe = () => createElement("p", null, usePractice().state.tempo);
    expect(() => renderToString(createElement(Probe))).toThrow(/SessionProvider/);
  });

  it("wakes a reader of a slice only when that slice changes", async () => {
    const { session } = await sessionRig();
    const layout = mount(session, () => useShell((s) => s.layout));
    const whole = mount(session, () => useShell());
    session.shell.commands.setLatency(40);
    expect(whole.renders()).toBe(2);
    expect(whole.value().state.settings.latencyMs).toBe(40);
    expect(layout.renders()).toBe(1);
    session.setWindowSize(400, 800);
    expect(layout.value()).toBe("hand");
    expect(layout.renders()).toBe(2);
  });

  it("does not wake a screen for every frame, only what reads the frame", async () => {
    const r = await sessionRig();
    must(await r.session.library.commands.openItem(await importFixture(r, BLUES)));
    const screen = mount(r.session, () => usePlay());
    const tick = mount(r.session, () => usePlayFrame((f) => f?.tick ?? null));
    const neck = mount(r.session, () => usePlayFrame((f) => f?.neck ?? null));
    r.session.play.commands.play();
    r.world.seconds(2);
    expect(tick.renders()).toBeGreaterThan(60);
    expect(screen.renders()).toBeLessThan(20);
    expect(neck.renders()).toBeLessThan(10);
  });

  it("follows the metronome and the calibration click", async () => {
    const { session, world } = await sessionRig();
    const beat = mount(session, () => usePracticeBeat((b) => b.bar));
    session.practice.commands.start("metronome");
    world.seconds(5);
    expect(beat.value()).toBeGreaterThan(1);
    session.practice.commands.stop();
    const flash = mount(session, () => useCalibrationFlash());
    session.shell.commands.startCalibration();
    world.seconds(3);
    expect(flash.renders()).toBeGreaterThan(3);
    session.shell.commands.cancelCalibration();
  });

  it("hands out every command without subscribing", async () => {
    const { session } = await sessionRig();
    const commands = mount(session, () => useCommands());
    expect(commands.value().library).toBe(session.library.commands);
    expect(commands.value().play).toBe(session.play.commands);
    const before = commands.value();
    session.shell.commands.setLatency(12);
    expect(commands.renders()).toBe(1);
    expect(mount(session, () => useCommands()).value()).toBe(before);
  });
});
