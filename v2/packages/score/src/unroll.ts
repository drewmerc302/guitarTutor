import type {
  MasterBar,
  RepeatJump,
  RepeatMarker,
  Result,
  Score,
  UnrolledBar,
  UnrollFailure,
  UnrollResult,
} from "@gt/contracts";
import { MAX_BARS, barTicks } from "./common.js";

/** Sanity cap on the length of the unrolled piece, in bars. */
const MAX_UNROLLED_BARS = MAX_BARS;

type AlMode = "fine" | "coda" | "double-coda";

interface JumpSpec {
  target: "start" | "segno" | "segno-segno";
  al: AlMode | null;
}

const JUMPS: Partial<Record<RepeatJump, JumpSpec>> = {
  "da-capo": { target: "start", al: null },
  "da-capo-al-fine": { target: "start", al: "fine" },
  "da-capo-al-coda": { target: "start", al: "coda" },
  "da-capo-al-double-coda": { target: "start", al: "double-coda" },
  "dal-segno": { target: "segno", al: null },
  "dal-segno-al-fine": { target: "segno", al: "fine" },
  "dal-segno-al-coda": { target: "segno", al: "coda" },
  "dal-segno-al-double-coda": { target: "segno", al: "double-coda" },
  "dal-segno-segno": { target: "segno-segno", al: null },
  "dal-segno-segno-al-fine": { target: "segno-segno", al: "fine" },
  "dal-segno-segno-al-coda": { target: "segno-segno", al: "coda" },
  "dal-segno-segno-al-double-coda": { target: "segno-segno", al: "double-coda" },
};

function fail(reason: UnrollFailure, message: string): { ok: false; reason: UnrollFailure; message: string } {
  return { ok: false, reason, message };
}

/**
 * The marker's bar index: searching `backward` it is the nearest at or before `from`, then any
 * after it; searching `forward` the nearest after `from`, then any at or before it. -1 if none.
 */
function findMarker(bars: readonly MasterBar[], marker: RepeatMarker, from: number, dir: "backward" | "forward"): number {
  const n = bars.length;
  const idx: number[] = [];
  if (dir === "backward") {
    for (let i = from; i >= 0; i--) idx.push(i);
    for (let i = from + 1; i < n; i++) idx.push(i);
  } else {
    for (let i = from + 1; i < n; i++) idx.push(i);
    for (let i = from; i >= 0; i--) idx.push(i);
  }
  return idx.find((i) => bars[i]?.repeat?.marker === marker) ?? -1;
}

/**
 * Expand repeats, numbered endings and jumps into playback order.
 *
 * Conventions:
 * - A repeat starts at the bar with `open` (bar 0 when none), and `close: N` plays the section N
 *   times in all. A close with no open repeats from the bar after the previous finished repeat,
 *   or from bar 0. Nested repeats are not supported: a second `open` before the first repeat has
 *   closed fails with `invalid-repeat-structure`.
 * - A bar with `endings` plays only on those passes. The group of consecutive ending bars ends at
 *   the next bar without `endings`, which also starts a fresh repeat section.
 * - Jumps (`da-capo*`, `dal-segno*`) take effect after their bar has played, once per bar. Their
 *   "al fine / al coda / al double coda" part arms a `fine` marker (playback ends after that bar)
 *   or a `to-coda` / `to-double-coda` jump (playback continues at the `coda` / `double-coda`
 *   marker). Before a da capo or dal segno has been taken, `fine` and `to-coda` are ignored.
 * - After a jump repeats are not taken, and a bar with `endings` plays only when it belongs to
 *   the last ending of its group.
 * - A jump whose target marker is missing, a malformed repeat count or ending, an ending number
 *   above the repeat count of its group, a nested repeat, or a time signature that is not two
 *   positive whole numbers, fails with `invalid-repeat-structure`. More than 10,000 unrolled bars fails with `unroll-too-long`.
 *
 * `UnrolledBar.pass` is the pass through the current repeat (1 outside repeats and after a jump).
 * @public
 */
export function unroll(score: Score): Result<UnrollResult, UnrollFailure> {
  const bars = score.masterBars;
  const n = bars.length;

  let openAt = -1;
  for (let i = 0; i < n; i++) {
    const sig = bars[i]?.timeSig;
    if (sig === undefined || !(Number.isInteger(sig[0]) && sig[0] >= 1 && Number.isInteger(sig[1]) && sig[1] >= 1)) {
      return fail("invalid-repeat-structure", `bar ${i + 1}: time signature ${sig?.join("/")} is not two positive whole numbers`);
    }
    const r = bars[i]?.repeat;
    if (r === undefined) continue;
    if (r.open === true) {
      if (openAt >= 0) return fail("invalid-repeat-structure", `bar ${i + 1}: nested repeat (bar ${openAt + 1} is still open)`);
      openAt = i;
    }
    if (r.close !== undefined) openAt = -1;
    if (r.close !== undefined && !(Number.isInteger(r.close) && r.close >= 1)) {
      return fail("invalid-repeat-structure", `bar ${i + 1}: repeat count ${r.close} is not a whole number from 1`);
    }
    if (r.endings?.some((e) => !(Number.isInteger(e) && e >= 1)) === true) {
      return fail("invalid-repeat-structure", `bar ${i + 1}: endings must be whole numbers from 1`);
    }
  }

  // For each ending bar, the highest ending number in its group of consecutive ending bars.
  const finalEnding: number[] = new Array<number>(n).fill(0);
  for (let i = 0; i < n; ) {
    if ((bars[i]?.repeat?.endings?.length ?? 0) === 0) {
      i++;
      continue;
    }
    let j = i;
    let max = 0;
    while (j < n && (bars[j]?.repeat?.endings?.length ?? 0) > 0) {
      for (const e of bars[j]?.repeat?.endings ?? []) max = Math.max(max, e);
      j++;
    }
    let close = 0;
    for (let k = i; k < j; k++) close = Math.max(close, bars[k]?.repeat?.close ?? 0);
    if (close > 0 && max > close) {
      return fail("invalid-repeat-structure", `bar ${i + 1}: ending ${max} is above the repeat count ${close}`);
    }
    for (let k = i; k < j; k++) finalEnding[k] = max;
    i = j;
  }

  const played: { src: number; pass: number }[] = [];
  const taken = new Set<number>();
  let pos = 0;
  let repeatStart = 0;
  let pass = 1;
  let justLooped = false;
  let afterEndings = false;
  let afterJump = false;
  let alMode: AlMode | null = null;
  let steps = 0;
  const stepCap = MAX_UNROLLED_BARS * 4 + n;

  while (pos < n) {
    if (++steps > stepCap) return fail("unroll-too-long", `more than ${MAX_UNROLLED_BARS} unrolled bars`);
    const repeat = bars[pos]?.repeat;
    const endings = repeat?.endings ?? [];
    const isEnding = endings.length > 0;

    if (!isEnding && afterEndings) {
      afterEndings = false;
      if (!afterJump) {
        pass = 1;
        repeatStart = pos;
      }
    }
    if (repeat?.open === true && !justLooped && !afterJump) {
      repeatStart = pos;
      pass = 1;
    }
    justLooped = false;

    if (isEnding) {
      afterEndings = true;
      const plays = afterJump ? endings.includes(finalEnding[pos] ?? 0) : endings.includes(pass);
      if (!plays) {
        pos++;
        continue;
      }
    }

    if (played.length >= MAX_UNROLLED_BARS) return fail("unroll-too-long", `more than ${MAX_UNROLLED_BARS} unrolled bars`);
    played.push({ src: pos, pass: afterJump ? 1 : pass });

    const close = repeat?.close;
    if (!afterJump && close !== undefined) {
      if (pass < close) {
        pass++;
        pos = repeatStart;
        justLooped = true;
        afterEndings = false;
        continue;
      }
      if (!isEnding) {
        pass = 1;
        repeatStart = pos + 1;
      }
    }

    if (alMode === "fine" && repeat?.marker === "fine") break;

    const jump = repeat?.jump;
    if (jump === "to-coda" || jump === "to-double-coda") {
      const wanted = jump === "to-coda" ? "coda" : "double-coda";
      if (alMode === wanted && !taken.has(pos)) {
        taken.add(pos);
        const target = findMarker(bars, wanted, pos, "forward");
        if (target < 0) return fail("invalid-repeat-structure", `bar ${pos + 1}: ${jump} has no ${wanted} marker to go to`);
        pos = target;
        afterEndings = false;
        continue;
      }
    } else if (jump !== undefined && !taken.has(pos)) {
      const spec = JUMPS[jump];
      if (spec !== undefined) {
        taken.add(pos);
        const target = spec.target === "start" ? 0 : findMarker(bars, spec.target, pos, "backward");
        if (target < 0) return fail("invalid-repeat-structure", `bar ${pos + 1}: ${jump} has no ${spec.target} marker to go to`);
        alMode = spec.al;
        afterJump = true;
        pos = target;
        afterEndings = false;
        continue;
      }
    }
    pos++;
  }

  const unrolled: UnrolledBar[] = [];
  const sourceToUnrolled: number[][] = bars.map(() => []);
  let tick = 0;
  played.forEach((p, index) => {
    const master = bars[p.src] as MasterBar;
    const end = tick + barTicks(master.timeSig);
    unrolled.push({ index, sourceBar: p.src, pass: p.pass, startTick: tick, endTick: end });
    sourceToUnrolled[p.src]?.push(index);
    tick = end;
  });
  return { ok: true, value: { bars: unrolled, sourceToUnrolled, endTick: tick } };
}
