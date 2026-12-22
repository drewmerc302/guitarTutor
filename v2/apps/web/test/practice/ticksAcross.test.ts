import type { TabRibbonVM } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import { ticksAcross } from "../../src/screens/practice/ticksAcross";

/** Three bars of four beats (3840 ticks each) with notes every `gap` ticks. */
function ribbon(gap: number): Pick<TabRibbonVM, "bars"> {
  const whole = 3 * 3840;
  const bars = [0, 1, 2].map((index) => ({
    index,
    sourceBar: index,
    label: String(index + 1),
    x0: (index * 3840) / whole,
    x1: ((index + 1) * 3840) / whole,
    columns: Array.from({ length: 3840 / gap }, (_, i) => ({ tick: index * 3840 + i * gap, x: (index * 3840 + i * gap) / whole })),
  }));
  return { bars } as unknown as Pick<TabRibbonVM, "bars">;
}
const SPAN = { startTick: 0, endTick: 3 * 3840 };

describe("ticks across the drill's tab", () => {
  it("shows every bar when they fit at the size the notes need, from the playhead to the right edge", () => {
    // Eighths: 32 px from one to the next at the least, so a bar needs 256 px and three bars 768; 1200 px of tab hold them in the 70% after the playhead.
    const across = ticksAcross(ribbon(480), SPAN, 1200);
    expect(across).toBeGreaterThanOrEqual(SPAN.endTick);
  });

  it("shows fewer whole bars, not the same bars closer, where they do not fit", () => {
    // 400 px: two bars of eighths (512 px) do not fit, one does.
    expect(ticksAcross(ribbon(480), SPAN, 400)).toBe(3840);
    // Sixteenths need 32 px each: a bar is 512 px, so 1100 px hold two.
    expect(ticksAcross(ribbon(240), SPAN, 1100)).toBe(2 * 3840);
  });

  it("never shows less than half a bar", () => {
    expect(ticksAcross(ribbon(240), SPAN, 200)).toBe(1920);
  });

  it("leaves it to the ribbon where there is nothing to measure", () => {
    expect(ticksAcross({ bars: [] }, SPAN, 800)).toBeUndefined();
  });
});
