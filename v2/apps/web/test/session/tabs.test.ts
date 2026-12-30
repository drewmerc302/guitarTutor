import { describe, expect, it } from "vitest";
import type { SessionDeps } from "../../src/session/deps";
import { createMemoryStorage } from "../../src/session/storage/memory";
import { must, sessionRig, type SessionRig } from "./rig";

/** Tabs of one browser: what one tells, the others hear. */
function tabs(): () => NonNullable<SessionDeps["tabs"]> {
  const all = new Set<{ heard?: () => void }>();
  return () => {
    const own: { heard?: () => void } = {};
    all.add(own);
    return {
      tell: () => [...all].forEach((t) => t !== own && t.heard?.()),
      listen(heard) {
        own.heard = heard;
        return () => void all.delete(own);
      },
    };
  };
}

async function twoTabs(): Promise<[SessionRig, SessionRig]> {
  const tab = tabs();
  const shared = { storage: createMemoryStorage(), subjects: new Map<string, string>() };
  return [await sessionRig({ ...shared, tabs: tab(), ids: "one" }), await sessionRig({ ...shared, tabs: tab(), ids: "two" })];
}

const settle = async (r: SessionRig): Promise<void> => {
  await r.session.flush();
  await new Promise((done) => setTimeout(done, 0));
};

describe("two tabs open at once", () => {
  it("keeps the settings and the practice of both, and shows each what the other changed", async () => {
    const [one, two] = await twoTabs();
    one.session.shell.commands.setHandedness("left");
    // Changed before the other tab has saved: it is repeated on what that one saved.
    two.session.shell.commands.setLabelMode("note", "scales");
    must(two.session.practice.commands.logSession(10, "Scales"));
    await settle(one);
    await settle(two);
    for (const { session } of [one, two]) {
      expect(session.shell.getState().settings).toMatchObject({ handedness: "left", labels: { scales: "note" } });
      expect(session.practice.getState().log.todayMinutes).toBe(10);
    }
    const later = await sessionRig({ storage: one.storage, subjects: one.subjects });
    expect(later.session.shell.getState().settings).toMatchObject({ handedness: "left", labels: { scales: "note" } });
  });

  it("keeps the lists of both", async () => {
    const [one, two] = await twoTabs();
    must(one.session.library.commands.addList("Warm-ups"));
    must(two.session.library.commands.addList("Slow ones"));
    for (const { session } of [one, two]) expect(session.library.getState().lists.map((l) => l.name)).toEqual(expect.arrayContaining(["Warm-ups", "Slow ones"]));
  });
});
