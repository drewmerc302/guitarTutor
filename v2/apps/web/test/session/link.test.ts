import { describe, expect, it } from "vitest";
import { TUNINGS } from "@gt/fretboard";
import { must, pendingRig, sessionRig, type SessionRig } from "./rig";

const DROP_D = TUNINGS["drop-d"].tuning;
const hex = (tuning: readonly number[]): string => tuning.map((m) => m.toString(16).padStart(2, "0")).join("");

/** A link somebody else made, with their strings in it, as someone could also write it by hand. */
async function linkCode(tuning: readonly number[], capo: number, screen: "explore" | "practice"): Promise<string> {
  const make = await sessionRig();
  must(make.session.shell.commands.setTuning("drop-d"));
  must(make.session.shell.commands.setCapo(2));
  const r = await make.session[screen].commands.copyLink();
  must(r);
  const code = (r.link ?? "").split("/").at(-1) ?? "";
  const before = `.${hex(DROP_D)}.2.`;
  expect(code).toContain(before);
  return code.replace(before, `.${hex(tuning)}.${String(capo)}.`);
}

const shown = (r: SessionRig): { tuningId: string | null; capo: number } => {
  const { instrument } = r.session.shell.getState();
  return { tuningId: instrument.tuningId, capo: instrument.capo };
};

describe.each(["explore", "practice"] as const)("a link to %s made with another tuning", (screen) => {
  it("shows that tuning and never saves it over the player's own", async () => {
    const r = await sessionRig();
    must(r.session.shell.commands.setTuning("dadgad"));
    r.session.enterScreen(screen);
    must(r.session[screen].commands.openLink(await linkCode(DROP_D, 2, screen)));
    expect(shown(r)).toEqual({ tuningId: "drop-d", capo: 2 });
    expect(r.session[screen].getState().message).toMatch(/link.*tuning.*yours/i);
    await r.session.flush();
    const saved = (await r.storage.loadProfile()) as { settings: { tuning: number[]; capo: number } };
    expect(saved.settings).toMatchObject({ tuning: TUNINGS.dadgad.tuning, capo: 0 });
  });

  it.each(["library", "play"] as const)("gives the player's own back in %s", async (next) => {
    const r = await sessionRig();
    r.session.enterScreen(screen);
    must(r.session[screen].commands.openLink(await linkCode(DROP_D, 2, screen)));
    r.session.enterScreen(screen === "explore" ? "practice" : "explore");
    expect(shown(r)).toEqual({ tuningId: "drop-d", capo: 2 });
    r.session.enterScreen(next);
    expect(shown(r)).toEqual({ tuningId: "standard", capo: 0 });
    r.session.enterScreen(screen);
    expect(r.session[screen].getState().message).toBeNull();
  });

  it("becomes the player's own only when they change it", async () => {
    const r = await sessionRig();
    r.session.enterScreen(screen);
    must(r.session[screen].commands.openLink(await linkCode(DROP_D, 2, screen)));
    must(r.session.shell.commands.setCapo(3));
    expect(shown(r)).toEqual({ tuningId: "drop-d", capo: 3 });
    expect(r.session[screen].getState().message).toBeNull();
    r.session.enterScreen("library");
    expect(shown(r)).toEqual({ tuningId: "drop-d", capo: 3 });
  });

  it("does not use strings that cannot be tuned like that, and says so", async () => {
    const r = await sessionRig();
    r.session.enterScreen(screen);
    must(r.session[screen].commands.openLink(await linkCode([127, 127, 127, 127, 127, 127], 0, screen)));
    expect(shown(r)).toEqual({ tuningId: "standard", capo: 0 });
    expect(r.session[screen].getState().message).toMatch(/could not be read/);
  });

  it("holds when the page opens on the link, before the profile is read", async () => {
    const first = await sessionRig();
    must(first.session.shell.commands.setTuning("dadgad"));
    await first.session.flush();
    const r = pendingRig({ storage: first.storage });
    r.session.enterScreen(screen);
    must(r.session[screen].commands.openLink(await linkCode(DROP_D, 2, screen)));
    await r.session.ready;
    expect(shown(r)).toEqual({ tuningId: "drop-d", capo: 2 });
    r.session.enterScreen("library");
    expect(shown(r)).toEqual({ tuningId: "dadgad", capo: 0 });
  });
});
