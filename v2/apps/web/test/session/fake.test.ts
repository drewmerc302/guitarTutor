import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SessionProvider, useLibrary, usePlayFrame } from "../../src/session";
import { fakeSession } from "./fake";
import { BLUES, importFixture, must, sessionRig } from "./rig";

describe("the fake session for screen tests", () => {
  it("shows chosen state on top of that of a new session", async () => {
    const { session } = await fakeSession({ state: { library: { message: "No room.", total: 3 } } });
    expect(session.library.getState()).toMatchObject({ message: "No room.", total: 3, status: "ready", rows: [] });
    function Probe() {
      return createElement("p", null, useLibrary((s) => s.message));
    }
    expect(renderToString(createElement(SessionProvider, { session, children: createElement(Probe) }))).toContain("No room.");
  });

  it("records commands instead of running them, and answers as chosen", async () => {
    const { session, calls } = await fakeSession({
      results: { explore: { saveLens: () => ({ ok: false, reason: "no-name", message: "Give it a name." }) } },
    });
    session.play.commands.setSpeed(0.5);
    expect(session.explore.commands.saveLens("x")).toEqual({ ok: false, reason: "no-name", message: "Give it a name." });
    expect(session.practice.commands.deleteEntry("e")).toEqual({ ok: true });
    await expect(session.library.commands.openItem("a")).resolves.toEqual({ ok: true });
    expect(session.shell.commands.pressKey({ key: "l", repeat: false, modified: false, focus: "none" })).toBe(true);
    expect(calls.map((c) => `${c.screen}.${c.command}`)).toEqual([
      "play.setSpeed", "explore.saveLens", "practice.deleteEntry", "library.openItem", "shell.pressKey",
    ]);
    expect(calls[0]?.args).toEqual([0.5]);
  });

  it("changes state and tells its readers", async () => {
    const fake = await fakeSession();
    const listener = vi.fn();
    const stop = fake.session.play.subscribe(listener);
    fake.set("play", { stage: true });
    expect(fake.session.play.getState().stage).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    fake.set("play", { stage: false });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("starts from a real session, with its picture", async () => {
    const r = await sessionRig();
    must(await r.session.library.commands.openItem(await importFixture(r, BLUES)));
    const { session } = await fakeSession({ from: r.session, state: { play: { stage: true } } });
    expect(session.play.getState()).toMatchObject({ status: "ready", stage: true });
    function Probe() {
      return createElement("p", null, usePlayFrame((f) => f?.place));
    }
    expect(renderToString(createElement(SessionProvider, { session, children: createElement(Probe) }))).toContain("bar 1");
  });
});
