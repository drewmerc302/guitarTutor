import { describe, expect, it } from "vitest";
import { playBudget } from "../../src/screens/play/budget";

/** The tab of six lines is 203 px at the scale 1; its staff and digits need 126 of them; a six-string neck is 220 to 340. */
const SIX = { tab: { full: 203, least: 126 }, neck: { least: 220, most: 340 }, gap: 4 };

describe("how the height of the play area is shared between the tab and the neck", () => {
  it("gives the tab its full height and the neck its most where there is room, and says what is left over", () => {
    const b = playBudget({ ...SIX, room: 700 });
    expect(b).toEqual({ tab: 203, neck: 340, spare: 700 - 203 - 340 - 4 });
  });

  it("keeps the strings 46 px apart at the most, however tall the window", () => {
    expect(playBudget({ ...SIX, room: 5000 }).neck).toBe(340);
    expect(playBudget({ ...SIX, room: 5000 }).tab).toBe(203);
  });

  it("takes the neck down before the tab where the room is short, to the least a marker needs", () => {
    const b = playBudget({ ...SIX, room: 480 });
    expect(b.tab).toBe(203);
    expect(b.neck).toBe(480 - 4 - 203);
    const tight = playBudget({ ...SIX, room: 420 });
    expect(tight.neck).toBe(220);
    expect(tight.tab).toBe(420 - 4 - 220);
  });

  it("takes the tab down to what its staff and digits need, never to less, and lets the page scroll past that", () => {
    const b = playBudget({ ...SIX, room: 353 });
    expect(b.neck).toBe(220);
    expect(b.tab).toBe(129);
    const short = playBudget({ ...SIX, room: 300 });
    expect(short.neck).toBe(220);
    expect(short.tab).toBe(126);
    expect(short.spare).toBeLessThan(0);
  });

  it("scales: the same shares at S = 1.6", () => {
    const k = 1.6;
    const b = playBudget({ tab: { full: 203 * k, least: 126 * k }, neck: { least: 220 * k, most: 340 * k }, gap: 4 * k, room: 900 * k });
    expect(b.tab).toBeCloseTo(203 * k, 5);
    expect(b.neck).toBeCloseTo(340 * k, 5);
  });
});
