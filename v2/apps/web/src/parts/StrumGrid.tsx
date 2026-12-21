import type { StrumDirection, StrumGridVM } from "@gt/contracts";
import { memo, type ReactNode } from "react";
import { color, rule } from "../design";
import { round, Wood } from "./type";
import { slotWords, strikeWord } from "./words";

/**
 * A strumming pattern, one slot per stroke of the hand: a solid arrow strikes
 * the strings, a hollow dashed one swings past them. The slot being played
 * stands on yellow with a rule under it.
 */
export interface StrumGridProps {
  vm: StrumGridVM;
  /** Pixels across; slots share it, but never go below 44. Left out, 60 a slot. */
  width?: number;
  /** Accessible name. */
  title?: string;
}

const SLOT = 60;
const MIN_SLOT = 44;
/** Accent, arrow, word and count, from the top. */
const ACCENT_Y = 14;
const ARROW = { top: 28, bottom: 104 };
const WORD_Y = 120;
const COUNT_Y = 146;
const HEIGHT = 168;

/** A block arrow round x = 0 from `top` to `bottom`, pointing up or down. */
function arrow(dir: StrumDirection, top: number, bottom: number, shaft: number, head: number): string {
  const [tip, neck, tail] = dir === "down" ? [bottom, bottom - head, top] : [top, top + head, bottom];
  return `M${-shaft},${tail} V${neck} H${-head} L0,${tip} L${head},${neck} H${shaft} V${tail} Z`;
}

interface SlotProps {
  x: number;
  width: number;
  name: string;
  dir: StrumDirection;
  contact: boolean;
  accent: boolean;
  light: boolean;
  chuck: boolean;
  word: string;
  count: string;
  current: boolean;
  /** The first slot of a beat, which has a rule before it. */
  beat: boolean;
}

/** Primitive props only, so that a step of the pattern draws two slots again and not all of them. */
const Slot = memo(function Slot({ x, width, name, dir, contact, accent, light, chuck, word, count, current, beat }: SlotProps) {
  const middle = round(width / 2);
  // An accent is a heavier arrow under its mark, a light strum a shorter one.
  const [top, bottom] = light ? [ARROW.top + 16, ARROW.bottom - 16] : [ARROW.top, ARROW.bottom];
  const [shaft, head] = contact ? (accent ? [8, 20] : [5, 15]) : [4, 13];
  const across = (top + bottom) / 2 + (dir === "down" ? -8 : 8);
  return (
    <g data-part="slot" role="img" aria-label={name} aria-current={current ? "true" : undefined} transform={`translate(${x} 0)`}>
      {current ? <rect data-part="current" y={2} width={width} height={HEIGHT - 10} fill={color.yellow} /> : null}
      {current ? <rect y={HEIGHT - 8} width={width} height={8} fill={color.ink} /> : null}
      {beat ? <line y1={2} y2={HEIGHT - 8} stroke={color.ink} strokeWidth={rule.fine} /> : null}
      <g transform={`translate(${middle} 0)`}>
        {accent ? <path data-part="accent" d={`M-10,${ACCENT_Y - 7} L9,${ACCENT_Y} L-10,${ACCENT_Y + 7}`} fill="none" stroke={color.ink} strokeWidth={rule.plain} /> : null}
        <path
          data-part={contact ? "strum" : "air"}
          d={arrow(dir, top, bottom, shaft, head)}
          fill={contact ? color.ink : "none"}
          stroke={contact ? color.ink : color.faded}
          strokeWidth={rule.fine}
          {...(contact ? {} : { strokeDasharray: "4 4" })}
        />
        {chuck ? <path data-part="chuck" d={`M-13,${across - 13} L13,${across + 13} M-13,${across + 13} L13,${across - 13}`} stroke={current ? color.yellow : color.paper} strokeWidth={11} /> : null}
        {chuck ? <path d={`M-13,${across - 13} L13,${across + 13} M-13,${across + 13} L13,${across - 13}`} stroke={color.ink} strokeWidth={rule.heavy} /> : null}
      </g>
      {word === "" ? null : (
        <Wood part="word" x={middle} y={WORD_Y} px={18} weight={700}>
          {word}
        </Wood>
      )}
      <Wood part="count" x={middle} y={COUNT_Y} px={24} weight={beat ? 900 : 600}>
        {count}
      </Wood>
    </g>
  );
});

export function StrumGrid({ vm, width, title = "Strumming pattern" }: StrumGridProps): ReactNode {
  const count = Math.max(1, vm.slots.length);
  const slot = Math.max(MIN_SLOT, width === undefined ? SLOT : Math.floor((width - rule.fine) / count));
  const across = slot * count + rule.fine;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" role="group" aria-label={title} data-strum="" width={across} height={HEIGHT} viewBox={`${-rule.fine / 2} 0 ${across} ${HEIGHT}`} style={{ display: "block" }}>
      {vm.slots.map((s, i) => (
        <Slot
          key={s.index}
          x={i * slot}
          width={slot}
          name={slotWords(vm, i)}
          dir={s.dir}
          contact={s.contact}
          accent={s.accent}
          light={s.strike === "light"}
          chuck={s.mute === "chuck"}
          word={strikeWord(s)}
          count={s.countLabel}
          current={vm.current === s.index}
          beat={i % vm.slotsPerBeat === 0}
        />
      ))}
      <line x1={slot * count} x2={slot * count} y1={2} y2={HEIGHT - 8} stroke={color.ink} strokeWidth={rule.fine} />
    </svg>
  );
}
