import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Profile } from "@gt/contracts";
import {
  CURRENT_SCHEMA_VERSION,
  MAX_PROFILE_CHARS,
  exportProfile,
  importProfile,
  migrate,
} from "@gt/persistence";

const fixtureDir = new URL("./fixtures/", import.meta.url);
const loadFixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(name, fixtureDir), "utf8"));
const v1 = loadFixture("profile-v1.json") as Profile;

describe("migrations", () => {
  it("PE-5 each schema version's fixture migrates to the current version", () => {
    const files = readdirSync(fixtureDir).filter((f) => /^profile-v\d+\.json$/.test(f));
    for (let v = 1; v <= CURRENT_SCHEMA_VERSION; v++) {
      expect(files).toContain(`profile-v${v}.json`);
    }
    for (const f of files) {
      const r = migrate(loadFixture(f));
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.value.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    }
  });

  it("PE-5 the v1 fixture migrates to itself (identity at the current version)", () => {
    expect(migrate(v1)).toEqual({ ok: true, value: v1 });
  });

  it("PE-5 unknown or missing versions and wrong shapes are typed failures", () => {
    expect(migrate({ ...v1, schemaVersion: 99 })).toMatchObject({
      ok: false,
      reason: "unknown-version",
    });
    expect(migrate({ ...v1, schemaVersion: 0 })).toMatchObject({
      ok: false,
      reason: "unknown-version",
    });
    expect(migrate({ ...v1, schemaVersion: 1.5 })).toMatchObject({
      ok: false,
      reason: "unknown-version",
    });
    expect(migrate(null)).toMatchObject({ ok: false, reason: "wrong-shape" });
    expect(migrate([])).toMatchObject({ ok: false, reason: "wrong-shape" });
    expect(migrate({ schemaVersion: 1 })).toMatchObject({ ok: false, reason: "wrong-shape" });
  });
});

describe("importProfile and exportProfile", () => {
  it("export then import round-trips the profile", () => {
    expect(importProfile(exportProfile(v1))).toEqual({ ok: true, value: v1 });
  });

  it("takes characters that turn or hide text out of what a person typed, and keeps the rest", () => {
    const doc = JSON.parse(exportProfile(v1)) as Profile;
    const lens = doc.savedLenses[0];
    if (lens === undefined) throw new Error("the fixture has no saved lens");
    doc.practice.nextNote = "Slow \u202Edown\u202C\u0000 \u00e9t\u00e9\nbar 5 \u05e9\u05dc\u05d5\u05dd";
    doc.savedLenses = [{ ...lens, name: "\u2066A\u2069 minor\u0007" }];
    const r = importProfile(JSON.stringify(doc));
    expect(r.ok && r.value.practice.nextNote).toBe("Slow down \u00e9t\u00e9\nbar 5 \u05e9\u05dc\u05d5\u05dd");
    expect(r.ok && r.value.savedLenses[0]?.name).toBe("A minor");
  });

  it("keeps the shortcut, theme and chord label settings, does without them, and refuses values it does not know", () => {
    const doc = JSON.parse(exportProfile(v1)) as { settings: Record<string, unknown> };
    const without = importProfile(JSON.stringify(doc));
    expect(without.ok && Object.keys(without.value.settings)).not.toContain("theme");
    doc.settings["shortcutKeys"] = "pedal";
    doc.settings["theme"] = "dark";
    doc.settings["chordLabels"] = "degree";
    const r = importProfile(JSON.stringify(doc));
    expect(r.ok && r.value.settings).toMatchObject({ shortcutKeys: "pedal", theme: "dark", chordLabels: "degree" });
    for (const [field, value] of [["theme", "neon"], ["shortcutKeys", 1], ["theme", null], ["chordLabels", "steps"]] as const) {
      const bad = { ...doc, settings: { ...doc.settings, [field]: value } };
      expect(importProfile(JSON.stringify(bad)).ok).toBe(false);
    }
  });

  it("PE-6 importProfile rejects a file over the size cap", () => {
    const r = importProfile(" ".repeat(MAX_PROFILE_CHARS + 1));
    expect(r).toMatchObject({ ok: false, reason: "too-large" });
  });

  it("PE-6 importProfile rejects the wrong shape and invalid JSON", () => {
    const bad = (mutate: (p: Record<string, unknown>) => void): string => {
      const p = JSON.parse(JSON.stringify(v1)) as Record<string, unknown>;
      mutate(p);
      return JSON.stringify(p);
    };
    const sub = (p: Record<string, unknown>, k: string): Record<string, unknown> =>
      p[k] as Record<string, unknown>;
    const cases: string[] = [
      "{}",
      "[]",
      "null",
      "42",
      '"profile"',
      bad((p) => delete p.settings),
      bad((p) => (p.settings = "x")),
      bad((p) => (sub(p, "settings").latencyMs = 9000)),
      bad((p) => (sub(p, "settings").tuning = [1, 2])),
      bad((p) => (sub(p, "settings").lookahead = "soon")),
      bad((p) => (p.savedLenses = "none")),
      bad((p) => (p.items = { a: { bestBpm: "fast" } })),
      bad((p) => (sub(p, "practice").bestStreak = -1)),
      bad((p) => (sub(p, "practice").days = { "not-a-date": { minutes: 1, byFocus: {} } })),
    ];
    for (const text of cases) {
      const r = importProfile(text);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe("wrong-shape");
    }
    expect(importProfile("{not json")).toMatchObject({ ok: false, reason: "invalid-json" });
    expect(importProfile("")).toMatchObject({ ok: false, reason: "invalid-json" });
    expect(importProfile(JSON.stringify({ ...v1, schemaVersion: 7 }))).toMatchObject({
      ok: false,
      reason: "unknown-version",
    });
  });

  it("PE-6 prototype-pollution payloads are rejected and never pollute", () => {
    const payloads = [
      '{"__proto__":{"polluted":true},"schemaVersion":1}',
      JSON.stringify(v1).replace('"items":{', '"items":{"__proto__":{"bestBpm":1},'),
      JSON.stringify(v1).replace('"focusMinutes":{', '"focusMinutes":{"constructor":5,'),
      JSON.stringify(v1).replace('"byFocus":{', '"byFocus":{"__proto__":5,'),
    ];
    for (const text of payloads) {
      expect(importProfile(text).ok).toBe(false);
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).bestBpm).toBeUndefined();
  });

  it("method-name keys are plain data on prototype-less maps and never shadow Object.prototype", () => {
    const names = ["toString", "valueOf", "hasOwnProperty", "__defineGetter__", "isPrototypeOf"];
    const doc = JSON.parse(JSON.stringify(v1)) as Profile;
    const stats = Object.values(doc.items)[0];
    const practice = doc.practice;
    for (const n of names) {
      Object.defineProperty(doc.items, n, { value: stats, enumerable: true });
      Object.defineProperty(practice.focusMinutes, n, { value: 3, enumerable: true });
    }
    const r = importProfile(JSON.stringify(doc));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    for (const map of [r.value.items, r.value.practice.focusMinutes]) {
      expect(Object.getPrototypeOf(map)).toBeNull();
      for (const n of names) {
        expect(Object.hasOwn(map, n)).toBe(true);
      }
    }
    expect(r.value.items["toString"]).toEqual(stats);
    expect(r.value.practice.focusMinutes["valueOf"]).toBe(3);
    // Still serialisable and re-importable.
    expect(importProfile(exportProfile(r.value)).ok).toBe(true);
  });

  it("PE-6 failures never echo raw input", () => {
    const secret = "SECRET-<script>alert(1)</script>";
    const r = importProfile(JSON.stringify({ schemaVersion: 1, settings: secret }));
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("SECRET");
  });
});
