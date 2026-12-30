import { describe, expect, it } from "vitest";
import type { KeyPress, LayoutClass } from "../../src/session/types";
import { BLUES, importFixture, must, pendingRig, sessionRig, textFile, type SessionRig } from "./rig";

const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({ key, repeat: false, modified: false, focus: "none", ...more });

async function onPlay(): Promise<SessionRig> {
  const r = await sessionRig();
  must(await r.session.play.commands.openItem(await importFixture(r, BLUES)));
  return r;
}

describe("shell: context and settings", () => {
  it("changes tuning by preset and by string, and capo, within what the engine takes", async () => {
    const { session } = await sessionRig();
    const { commands } = session.shell;
    const ctx = () => session.shell.getState().instrument;
    expect(ctx()).toMatchObject({ tuningLabel: "Standard (EADGBE)", capo: 0, standard: true, locked: false });
    must(commands.setTuning("drop-d"));
    expect(ctx().tuningId).toBe("drop-d");
    must(commands.tuneString(6, 2));
    expect(ctx().tuningId).toBe("standard");
    must(commands.tuneString(1, -1));
    expect(ctx().tuningId).toBeNull();
    expect(ctx().strings[0]).toEqual({ string: 1, note: "D#4" });
    expect(commands.setCapo(13)).toMatchObject({ ok: false });
    must(commands.setCapo(12));
    expect(ctx().capo).toBe(12);
    expect(ctx().standard).toBe(false);
  });

  it("keeps the settings across a restart", async () => {
    const { session, storage } = await sessionRig();
    const { commands } = session.shell;
    commands.setHandedness("left");
    commands.setLatency(120);
    commands.setLatency(9999);
    commands.setLabelMode("note", "scales");
    must(commands.setCapo(2));
    await session.flush();
    const again = (await sessionRig({ storage })).session.shell.getState();
    expect(again.settings).toEqual({ handedness: "left", latencyMs: 300, labels: { chords: "finger", scales: "note" }, shortcutKeys: "all", theme: "system" });
    expect(again.instrument.capo).toBe(2);
  });

  it("measures the sound delay from taps and applies it only when asked", async () => {
    const r = await onPlay();
    const { shell } = r.session;
    let flashes = 0;
    shell.flash.subscribe(() => {
      if (shell.flash.get()) flashes++;
    });
    shell.commands.startCalibration();
    expect(shell.getState().calibration).toMatchObject({ running: true, taps: 0 });
    expect(shell.commands.finishCalibration()).toMatchObject({ ok: false });
    shell.commands.startCalibration();
    for (let i = 0; i < 12; i++) {
      r.world.advance(60_000 / 90);
      shell.commands.tapCalibration(r.world.perf);
    }
    expect(shell.getState().calibration.tapsNeeded).toBe(0);
    must(shell.commands.finishCalibration());
    expect(flashes).toBeGreaterThan(5);
    const { suggestedMs, running } = shell.getState().calibration;
    expect(running).toBe(false);
    expect(suggestedMs).not.toBeNull();
    expect(shell.getState().settings.latencyMs).toBe(0);
    shell.commands.applyCalibration();
    expect(shell.getState().settings.latencyMs).toBe(Math.round(suggestedMs ?? -1));
    expect(r.session.play.getState().status).toBe("ready");
  });

  it("calibrates without a piece too, and leaves nothing running", async () => {
    const r = await sessionRig();
    r.session.shell.commands.startCalibration();
    r.world.seconds(2);
    expect(r.sink.handedOver().length).toBeGreaterThan(1);
    r.session.shell.commands.cancelCalibration();
    expect(r.session.shell.getState().calibration.running).toBe(false);
    expect(r.world.pending().frames).toBe(0);
  });

  it("exports the profile and reads it back; a file that is not one changes nothing", async () => {
    const { session, saved } = await sessionRig();
    must(session.practice.commands.logSession(25, "Scales"));
    must(session.explore.commands.saveLens("Mine"));
    must(session.shell.commands.exportProfile());
    expect(saved[0]?.name).toMatch(/\.json$/);
    const other = (await sessionRig()).session;
    must(await other.shell.commands.importProfile(textFile("profile.json", saved[0]?.data as string)));
    expect(other.practice.getState().log.todayMinutes).toBe(25);
    expect(other.explore.getState().savedLenses.length).toBe(1);
    expect(await other.shell.commands.checkProfile(textFile("x.json", "{}"))).toMatchObject({ ok: false });
    expect(await other.shell.commands.checkProfile(textFile("profile.json", saved[0]?.data as string))).toMatchObject({ ok: true });
    expect(await other.shell.commands.importProfile(textFile("x.json", "{}"))).toMatchObject({ ok: false });
    expect(await other.shell.commands.importProfile(textFile("x.json", "not json"))).toMatchObject({ ok: false });
    expect(other.practice.getState().log.todayMinutes).toBe(25);
  });

  it("says a loaded copy once: the sheet says it, so no message is raised", async () => {
    const { session, saved } = await sessionRig();
    must(session.shell.commands.exportProfile());
    session.shell.commands.dismissToast();
    must(await session.shell.commands.importProfile(textFile("profile.json", saved[0]?.data as string)));
    expect(session.shell.getState().toast).toBeNull();
  });
});

describe("shell: hands-free keys", () => {
  it("lists its keys as data", async () => {
    const { session } = await sessionRig();
    const { keyMap } = session.shell.getState();
    expect(keyMap.length).toBeGreaterThan(5);
    const all = keyMap.flatMap((b) => b.keys);
    expect(new Set(all).size).toBe(all.length);
    for (const key of [" ", "PageUp", "PageDown", "ArrowLeft", "ArrowRight", "l", "f"]) expect(all).toContain(key);
  });

  it("leaves letters and arrows to the browser when only the pedal keys are wanted, and remembers it", async () => {
    const r = await onPlay();
    const { shell } = r.session;
    expect(shell.getState().settings).toMatchObject({ shortcutKeys: "all", theme: "system" });
    shell.commands.setShortcutKeys("pedal");
    shell.commands.setTheme("dark");
    expect(shell.getState().keyMap.flatMap((b) => b.keys)).toEqual([" ", "PageDown", "PageUp"]);
    for (const key of ["l", "f", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]) expect(shell.commands.pressKey(press(key))).toBe(false);
    for (const key of [" ", "PageDown", "PageUp"]) expect(shell.commands.pressKey(press(key))).toBe(true);
    await r.session.flush();
    const again = await sessionRig({ storage: r.storage });
    expect(again.session.shell.getState().settings).toMatchObject({ shortcutKeys: "pedal", theme: "dark" });
    again.session.shell.commands.setShortcutKeys("all");
    expect(again.session.shell.getState().keyMap.length).toBeGreaterThan(5);
  });

  it("plays, changes speed with a message, loops the bar and toggles Stage", async () => {
    const { session, world } = await onPlay();
    const { shell, play } = session;
    const t = () => play.getState().transport;
    expect(shell.commands.pressKey(press(" "))).toBe(true);
    expect(t()?.playing).toBe(true);
    expect(shell.commands.pressKey(press("PageDown"))).toBe(true);
    expect(t()?.playing).toBe(false);
    shell.commands.pressKey(press("ArrowDown"));
    expect(t()?.speed).toBeCloseTo(0.95);
    expect(shell.getState().toast?.text).toMatch(/^\d+ bpm$/);
    const id = shell.getState().toast?.id;
    shell.commands.pressKey(press("ArrowDown"));
    expect(shell.getState().toast?.id).not.toBe(id);
    world.seconds(10);
    expect(shell.getState().toast).toBeNull();
    shell.commands.pressKey(press("l"));
    expect(t()?.loop).toMatchObject({ fromBar: 1, toBar: 1 });
    shell.commands.pressKey(press("F"));
    expect(play.getState().stage).toBe(true);
    play.commands.seekBar(6);
    shell.commands.pressKey(press("l"));
    play.commands.seekBar(9);
    shell.commands.pressKey(press("PageUp"));
    expect(t()?.bar).toBe(6);
  });

  it("steps with the pedal and arrows in step mode", async () => {
    const { session } = await onPlay();
    must(session.play.commands.setClockMode("step"));
    const tick = (): number => session.play.frame.get()?.tick ?? -1;
    session.shell.commands.pressKey(press("PageDown"));
    const a = tick();
    session.shell.commands.pressKey(press("ArrowRight"));
    expect(tick()).toBeGreaterThan(a);
    session.shell.commands.pressKey(press("PageUp"));
    expect(tick()).toBe(a);
  });

  it("leaves the browser's own keys alone", async () => {
    const { session } = await onPlay();
    const { pressKey } = session.shell.commands;
    expect(pressKey(press(" ", { focus: "text" }))).toBe(false);
    expect(pressKey(press("l", { focus: "text" }))).toBe(false);
    expect(pressKey(press(" ", { focus: "control" }))).toBe(false);
    expect(pressKey(press("PageDown", { focus: "control" }))).toBe(true);
    expect(pressKey(press("l", { modified: true }))).toBe(false);
    expect(pressKey(press(" ", { repeat: true }))).toBe(false);
    expect(pressKey(press("q"))).toBe(false);
    session.enterScreen("library");
    expect(pressKey(press(" "))).toBe(false);
  });

  it("starts and stops the drill of the page that is open, and nothing on the page of the cards", async () => {
    const { session } = await sessionRig();
    const { pressKey, setDrillKey } = session.shell.commands;
    session.enterScreen("practice");
    let pressed = 0;
    expect(pressKey(press(" "))).toBe(false);
    setDrillKey(() => void pressed++);
    expect(pressKey(press(" "))).toBe(true);
    expect(pressed).toBe(1);
    setDrillKey(null);
    expect(pressKey(press(" "))).toBe(false);
  });
});

describe("shell: layout", () => {
  it("names the layout class of 04 section 3", async () => {
    const { session } = await sessionRig();
    const cases: [number, number, LayoutClass][] = [
      [1180, 820, "stand"],
      [900, 600, "stand"],
      [390, 844, "narrow"],
      [599, 900, "narrow"],
      [600, 900, "stand"],
      [844, 390, "hand-landscape"],
      [1280, 800, "desk"],
      [1920, 1080, "desk"],
      [1400, 420, "hand-landscape"],
      [760, 900, "stand"],
    ];
    for (const [w, h, layout] of cases) {
      session.setWindowSize(w, h);
      expect([w, h, session.shell.getState().layout]).toEqual([w, h, layout]);
    }
    // Narrow is no reason for an upright neck any more (CX-07): the screen asks to be turned or widened instead.
    session.setWindowSize(390, 844);
    expect(session.explore.getState().neck.orientation).toBe("horizontal");
  });

  it("shows a short window's notice once per device (CX-08): under 450 px tall, not narrow, until it is dismissed", async () => {
    const first = await sessionRig();
    first.session.setWindowSize(844, 340);
    expect(first.session.shell.getState().shortNotice).toBe(true);
    first.session.setWindowSize(1000, 449);
    expect(first.session.shell.getState().shortNotice).toBe(true);
    first.session.setWindowSize(1000, 450);
    expect(first.session.shell.getState().shortNotice).toBe(false);
    first.session.setWindowSize(390, 340);
    expect(first.session.shell.getState().layout).toBe("narrow");
    expect(first.session.shell.getState().shortNotice).toBe(false);
    first.session.setWindowSize(844, 340);
    first.session.shell.commands.dismissShortNotice();
    expect(first.session.shell.getState().shortNotice).toBe(false);
    // The next visit on this device: the device keeps it.
    const next = pendingRig({ subjects: first.subjects });
    await next.session.ready;
    next.session.setWindowSize(844, 340);
    expect(next.session.shell.getState().shortNotice).toBe(false);
    // Another device has not seen it.
    const other = await sessionRig();
    other.session.setWindowSize(844, 340);
    expect(other.session.shell.getState().shortNotice).toBe(true);
  });

  it("has the window's size, for the screens: none of them measures the window itself", async () => {
    const { session } = await sessionRig();
    session.setWindowSize(1889, 1449);
    expect(session.shell.getState().window).toEqual({ width: 1889, height: 1449 });
  });

  it("takes a narrower class where the text is enlarged, by the width the text has; the neck, drawn in pixels, is upright only on a narrow window", async () => {
    const { session } = await sessionRig();
    const cases: [number, number, number, LayoutClass][] = [
      [1180, 820, 2, "stand"],
      [1440, 900, 2, "stand"],
      [2560, 1440, 2, "desk"],
      [1889, 1449, 1.5, "stand"],
      [390, 844, 2, "narrow"],
      [844, 390, 2, "hand-landscape"],
      [1180, 820, 1, "stand"],
    ];
    for (const [w, h, text, layout] of cases) {
      session.setWindowSize(w, h, text);
      expect([w, h, text, session.shell.getState().layout]).toEqual([w, h, text, layout]);
    }
    session.setWindowSize(1180, 820, 2);
    expect(session.explore.getState().neck.orientation).toBe("horizontal");
    session.setWindowSize(390, 844, 2);
    expect(session.explore.getState().neck.orientation).toBe("horizontal");
  });
});

describe("the narrow class is for touch screens (CX-07)", () => {
  it("is narrow under 600 px on a touch device, and never on a fine pointer: there the app is laid out as at 600 px", async () => {
    const { session } = await sessionRig();
    session.setWindowSize(390, 844, 1, true);
    expect(session.shell.getState().layout).toBe("narrow");
    for (const [w, h] of [
      [500, 800],
      [320, 700],
      [599, 900],
    ] as const) {
      session.setWindowSize(w, h, 1, false);
      expect(session.shell.getState().layout, `${w}x${h}`).toBe("stand");
    }
    // A low and wide window of a mouse is still what it was.
    session.setWindowSize(844, 390, 1, false);
    expect(session.shell.getState().layout).toBe("hand-landscape");
  });
});
