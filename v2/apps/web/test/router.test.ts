import { describe, expect, it } from "vitest";
import { parseRoute } from "../src/app/router";

describe("parseRoute", () => {
  it.each(["", "#", "#/"])("maps %j to the harness route", (hash) => {
    expect(parseRoute(hash).kind).toBe("harness");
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
      "%",
      "#%",
      "#/\u0000\ud800",
    ];
    for (const h of hostile) {
      expect(() => parseRoute(h)).not.toThrow();
      expect(parseRoute(h).kind).toMatch(/^(harness|reference|not-found)$/);
    }
  });
});
