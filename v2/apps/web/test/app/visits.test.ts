import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ inject: vi.fn(), pageview: vi.fn() }));
vi.mock("@vercel/analytics", () => calls);

const at = async (hostname: string) => {
  vi.resetModules();
  vi.stubGlobal("window", { location: { hostname, origin: `https://${hostname}` } });
  return (await import("../../src/app/visits")).countPage;
};

describe("counting visits", () => {
  beforeEach(() => {
    calls.inject.mockReset();
    calls.pageview.mockReset();
  });

  it("sends nothing from any address but the public one", async () => {
    for (const host of ["localhost", "192.168.1.238", "guitar-tutor-cyan.vercel.app"]) (await at(host))("practice/scales");
    expect(calls.inject).not.toHaveBeenCalled();
    expect(calls.pageview).not.toHaveBeenCalled();
  });

  it("counts each page once by its name, and never sends the address", async () => {
    const count = await at("guitar.drewmerc.com");
    for (const place of ["practice/", "practice/", "practice/scales", "library"]) count(place);
    expect(calls.pageview.mock.calls.map(([p]) => (p as { path: string }).path)).toEqual(["/practice", "/practice/scales", "/library"]);
    expect(calls.inject).toHaveBeenCalledTimes(1);
    const { beforeSend, disableAutoTrack } = calls.inject.mock.calls[0]?.[0] as { disableAutoTrack: boolean; beforeSend(e: { type: string; url: string }): { url: string } };
    expect(disableAutoTrack).toBe(true);
    expect(beforeSend({ type: "pageview", url: "https://guitar.drewmerc.com/practice/scales?x=1#/practice/a-shared-link" }).url, "its own page, not the one shown now").toBe("https://guitar.drewmerc.com/practice/scales");
  });
});
