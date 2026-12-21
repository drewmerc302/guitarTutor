import { describe, expect, it } from "vitest";
import { harnessHash, parseRoute, screenHash } from "../src/app/router";

describe("parseRoute", () => {
  it.each(["", "#", "#/"])("opens the Library for %j", (hash) => {
    expect(parseRoute(hash)).toEqual({ kind: "screen", screen: "library", link: undefined });
  });

  it.each(["play", "explore", "practice", "library"] as const)("opens %s at its own address", (screen) => {
    expect(screenHash(screen)).toBe(`#/${screen}`);
    expect(parseRoute(screenHash(screen))).toEqual({ kind: "screen", screen, link: undefined });
  });

  it("carries the code of a shared Explore or Practice link as it is", () => {
    const code = "v1.e.x%41~_-.1";
    expect(parseRoute(screenHash("explore", code))).toEqual({ kind: "screen", screen: "explore", link: code });
    expect(parseRoute(screenHash("practice", code))).toEqual({ kind: "screen", screen: "practice", link: code });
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
