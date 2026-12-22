import { describe, expect, it } from "vitest";
import { focusOf, toastMs, type KeyPress } from "../../src/session";
import { BLUES, importFixture, must, sessionRig, type SessionRig } from "./rig";

const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({ key, repeat: false, modified: false, focus: "none", ...more });

async function open(fixture: string): Promise<SessionRig> {
  const r = await sessionRig();
  must(await r.session.play.commands.openItem(await importFixture(r, fixture)));
  r.session.shell.commands.dismissToast();
  return r;
}

describe("shell: your own context while Play holds a song's", () => {
  it("is the same as the context itself until a song brings its own tuning", async () => {
    const { session } = await sessionRig();
    const { context } = session.shell.getState();
    expect(context.own).toEqual(context.vm);
    expect(context.own.instrumentSource).toBe("user");
  });

  it("keeps your key, tuning and capo while the song's show, and the song's own when you leave", async () => {
    const r = await open("drop-d-capo2");
    const { context } = r.session.shell.getState();
    expect(context.instrumentLocked).toBe(true);
    expect(context.vm).toMatchObject({ tuningLabel: "Drop D", capo: 2, instrumentSource: "track" });
    expect(context.own).toMatchObject({ tuningLabel: "Standard (EADGBE)", capo: 0, instrumentSource: "user" });
    expect(context.own.keyLabel).toBe("A minor");
    r.session.enterScreen("library");
    expect(r.session.shell.getState().context.own).toEqual(r.session.shell.getState().context.vm);
  });

  it("follows a change of your own tuning made before the song", async () => {
    const r = await sessionRig();
    must(r.session.shell.commands.setCapo(3));
    must(await r.session.play.commands.openItem(await importFixture(r, "drop-d-capo2")));
    expect(r.session.shell.getState().context.own.capo).toBe(3);
  });
});

describe("shell: the sound", () => {
  it("is ready when the browser lets it through, and while nothing is meant to sound", async () => {
    const r = await open(BLUES);
    expect(r.session.shell.getState().sound).toBe("ready");
    r.sound.set(false);
    r.world.seconds(5);
    expect(r.session.shell.getState().sound).toBe("ready");
  });

  it("is locked once the player runs and the browser still holds the sound back, after a short wait for a first tap to unlock it", async () => {
    const r = await open(BLUES);
    r.sound.set(false);
    r.session.play.commands.play();
    expect(r.session.shell.getState().sound).toBe("ready");
    r.world.seconds(2);
    expect(r.session.shell.getState().sound).toBe("locked");
  });

  it("stays ready when the tap unlocks it at once", async () => {
    const r = await open(BLUES);
    r.sound.set(false);
    r.session.play.commands.play();
    r.sound.set(true);
    r.world.seconds(2);
    expect(r.session.shell.getState().sound).toBe("ready");
  });

  it("goes back to ready the moment the context runs, or the playing stops, and locks again when the system suspends it later", async () => {
    const r = await open(BLUES);
    r.session.play.commands.play();
    r.sound.set(false);
    r.world.seconds(2);
    expect(r.session.shell.getState().sound).toBe("locked");
    r.sound.set(true);
    expect(r.session.shell.getState().sound).toBe("ready");
    r.sound.set(false);
    r.world.seconds(2);
    expect(r.session.shell.getState().sound).toBe("locked");
    r.session.play.commands.pause();
    expect(r.session.shell.getState().sound).toBe("ready");
  });

  it("counts a running metronome as something meant to sound", async () => {
    const r = await sessionRig();
    r.sound.set(false);
    r.session.practice.commands.start("metronome");
    r.world.seconds(2);
    expect(r.session.shell.getState().sound).toBe("locked");
  });

  it("asks the audio context to resume when told to unlock", async () => {
    const r = await sessionRig();
    r.session.shell.commands.unlockSound();
    expect(r.sound.resumes).toBe(1);
  });
});

describe("shell: the keys answer with a message", () => {
  const text = (r: SessionRig): string | undefined => r.session.shell.getState().toast?.text;

  it("says Playing and Paused for the play keys, and nothing for a step", async () => {
    const r = await open(BLUES);
    const { pressKey } = r.session.shell.commands;
    pressKey(press(" "));
    expect(text(r)).toBe("Playing");
    pressKey(press("PageDown"));
    expect(text(r)).toBe("Paused");
    r.session.shell.commands.dismissToast();
    must(r.session.play.commands.setClockMode("step"));
    pressKey(press("PageDown"));
    pressKey(press("ArrowRight"));
    pressKey(press("PageUp"));
    expect(text(r)).toBeUndefined();
  });

  it("says where the back key went, and says Stage on and off quietly", async () => {
    const r = await open(BLUES);
    const { pressKey } = r.session.shell.commands;
    pressKey(press("PageUp"));
    expect(text(r)).toBe("Back to the start");
    r.session.play.commands.seekBar(5);
    pressKey(press("l"));
    pressKey(press("PageUp"));
    expect(text(r)).toBe("Back to the loop's start");
    pressKey(press("f"));
    // Stage is for the ear only: everyone who can see the screen sees it, so no large message covers the tab.
    expect(text(r)).toBe("Back to the loop's start");
    expect(r.session.shell.getState().said?.text).toBe("Stand view on");
    pressKey(press("f"));
    expect(r.session.shell.getState().said?.text).toBe("Stand view off");
    expect(text(r)).toBe("Back to the loop's start");
    r.world.seconds(5);
    expect(r.session.shell.getState().said).toBeNull();
  });

  it("does not answer a command given from the screen", async () => {
    const r = await open(BLUES);
    r.session.play.commands.play();
    r.session.play.commands.pause();
    r.session.play.commands.backToStart();
    r.session.play.commands.toggleStage();
    expect(text(r)).toBeUndefined();
  });
});

describe("shell: Stage is announced once, by the key or by the button", () => {
  it("says Stage on and off the same way whichever way it is changed", async () => {
    const r = await open(BLUES);
    const said = (): string | undefined => r.session.shell.getState().said?.text;
    r.session.play.commands.toggleStage();
    expect(said()).toBe("Stand view on");
    const id = r.session.shell.getState().said?.id;
    r.session.shell.commands.pressKey(press("f"));
    expect(said()).toBe("Stand view off");
    expect(r.session.shell.getState().said?.id).toBe((id ?? 0) + 1);
    r.session.shell.commands.pressKey(press("f"));
    expect(said()).toBe("Stand view on");
    expect(r.session.shell.getState().said?.id).toBe((id ?? 0) + 2);
  });
});

describe("shell: how long a message stays", () => {
  it("is at least four seconds, and longer for a long text", async () => {
    expect(toastMs("Paused")).toBeGreaterThanOrEqual(4000);
    expect(toastMs("x".repeat(200))).toBeGreaterThan(toastMs("Paused"));
    expect(toastMs("x".repeat(200))).toBeGreaterThanOrEqual(8000);
  });

  it("keeps a message on the session for the same time", async () => {
    const r = await open(BLUES);
    r.session.shell.commands.pressKey(press(" "));
    r.world.seconds(3.9);
    expect(r.session.shell.getState().toast?.text).toBe("Playing");
    r.world.seconds(0.3);
    expect(r.session.shell.getState().toast).toBeNull();
  });
});

describe("focusOf", () => {
  it("is none for anything that is not an element", () => {
    expect(focusOf(null)).toBe("none");
    expect(focusOf({} as EventTarget)).toBe("none");
  });
});
