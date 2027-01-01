import { describe, expect, it } from "vitest";
import { basicsHash, harnessHash, parseRoute, placeHash, screenHash, topicHash } from "../src/app/router";

describe("parseRoute", () => {
  it.each(["", "#", "#/"])("takes %j for a bare address", (hash) => {
    expect(parseRoute(hash)).toEqual({ kind: "bare" });
  });

  it("opens the page all practice starts from at the address the start page had", () => {
    expect(parseRoute("#/start")).toEqual(parseRoute("#/practice"));
    for (const screen of ["play", "practice", "library"] as const) expect(parseRoute(screenHash(screen))).toMatchObject({ kind: "screen", screen });
  });

  it.each(["play", "practice", "library"] as const)("opens %s at its own address", (screen) => {
    expect(screenHash(screen)).toBe(`#/${screen}`);
    expect(parseRoute(screenHash(screen))).toEqual({ kind: "screen", screen, link: undefined });
  });

  it("carries the code of a shared link as it is, and opens the addresses of Explore, which is a part of Practice now", () => {
    const code = "v1.e.x%41~_-.1";
    expect(parseRoute("#/explore")).toEqual({ kind: "screen", screen: "practice", link: undefined });
    expect(parseRoute(`#/explore/${code}`)).toEqual({ kind: "screen", screen: "practice", link: code });
    expect(parseRoute(screenHash("practice", code))).toEqual({ kind: "screen", screen: "practice", link: code });
  });

  it("opens each page of Practice at its own address, and only there", () => {
    for (const topic of ["scales", "songs", "keys"] as const) expect(parseRoute(topicHash(topic))).toEqual({ kind: "screen", screen: "practice", link: undefined, topic });
    expect(parseRoute("#/play/scales").kind).toBe("not-found");
    expect(parseRoute("#/progress")).toEqual({ kind: "screen", screen: "practice", link: undefined, progress: true });
    for (const plays of ["jam", "licks", "technique"] as const) expect(parseRoute(placeHash(plays))).toEqual({ kind: "screen", screen: "practice", link: undefined, plays });
    expect(parseRoute("#/practice/scale")).toEqual({ kind: "screen", screen: "practice", link: "scale" });
  });

  it("opens the pages for beginners, and a first song at an address of its own", () => {
    for (const basics of ["first-chords", "first-scales", "how-to-practice", "first-songs"] as const) expect(parseRoute(basicsHash(basics))).toMatchObject({ kind: "screen", screen: "practice", link: undefined, basics });
    expect(parseRoute("#/practice/first-songs/clementine")).toMatchObject({ kind: "screen", basics: "first-songs", song: "clementine" });
    expect(parseRoute("#/practice/first-chords/clementine").kind).toBe("not-found");
  });

  it("has no links into Play and Library", () => {
    expect(parseRoute("#/play/v1.x").kind).toBe("not-found");
    expect(parseRoute("#/library/v1.x").kind).toBe("not-found");
    expect(parseRoute("#/explore/v1.x/y").kind).toBe("not-found");
  });

  it("maps #/harness to the harness, with its neck style", () => {
    expect(parseRoute("#/harness")).toEqual({ kind: "harness", neck: "wireframe" });
    expect(parseRoute("#/harness?neck=overprint")).toEqual({ kind: "harness", neck: "overprint" });
    expect(parseRoute("#/harness?neck=nope&x=1")).toEqual({ kind: "harness", neck: "wireframe" });
    for (const neck of ["wireframe", "overprint"] as const) expect(parseRoute(harnessHash(neck))).toEqual({ kind: "harness", neck });
  });

  it("maps #/reference to the reference gallery", () => {
    expect(parseRoute("#/reference")).toEqual({ kind: "reference", name: undefined });
  });

  it("carries the reference name", () => {
    expect(parseRoute("#/reference/neck")).toEqual({ kind: "reference", name: "neck" });
  });

  it("maps anything else to not-found and keeps the original path", () => {
    expect(parseRoute("#/nope")).toEqual({ kind: "not-found", path: "#/nope" });
    expect(parseRoute("#/reference/a/b")).toEqual({ kind: "not-found", path: "#/reference/a/b" });
  });

  it("never throws on hostile input", () => {
    const hostile = [
      "#/" + "a".repeat(100_000),
      "#/<script>alert(1)</script>",
      "#/<script>",
      "#/%E0%A4%A",
      "#/reference/%E0%A4%A",
      "#/reference/%ff%fe%00",
      "#/explore/%E0%A4%A",
      "#/harness?%E0%A4%A",
      "%",
      "#%",
      "#/\u0000\ud800",
    ];
    for (const h of hostile) {
      expect(() => parseRoute(h)).not.toThrow();
      expect(parseRoute(h).kind).toMatch(/^(screen|harness|reference|not-found)$/);
    }
  });
});
