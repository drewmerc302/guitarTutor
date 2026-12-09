/**
 * NK-VO-9: the voicing finder runs under 20 ms for one chord. A benchmark,
 * not a unit test: it lives outside `test/` and `src/`, so `pnpm test` never
 * runs it. Run it with
 * `pnpm --dir v2 exec vitest bench --run --project @gt/fretboard`
 * and read the mean column. These chords have no authored shape and no CAGED
 * form, so every call is a full finder run at the default budget.
 */
import { test } from "vitest";
import { parseChord } from "@gt/theory";
import type { ChordSymbol, Instrument, TuningId } from "@gt/contracts";
import { TUNINGS, makeInstrument } from "../src/instrument/index.js";
import { voicings } from "../src/voicings/index.js";

function build(id: TuningId): Instrument {
  const r = makeInstrument(TUNINGS[id].tuning, 0, 24);
  if (!r.ok) throw new Error(r.reason);
  return r.value;
}

function chord(text: string): ChordSymbol {
  const r = parseChord(text);
  if (!r.ok) throw new Error(r.reason);
  return r.value;
}

const CHORDS = ["C13", "F#m7b5", "Bb7#9"];

for (const tuning of ["standard", "dadgad"] as const) {
  test(`NK-VO-9 finder, ${tuning}`, async ({ bench }) => {
    const inst = build(tuning);
    await bench.compare(
      ...CHORDS.map((text) => {
        const symbol = chord(text);
        return bench(`${text} (${tuning})`, () => {
          voicings(inst, symbol);
        });
      }),
    );
  });
}
