import type { StrumGridVM, StrumSlotVM } from "@gt/contracts";
import { fmt, type Size } from "./geometry";
import { slotDescription } from "./glyphs";

/**
 * Reference strum grid (harness-only, unstyled): one cell per slot with the
 * hand's direction (an arrow down or up), contact (solid arrow) or air swing
 * (dashed outline arrow), accent, mute kind, count label and the current slot.
 * Draws the `StrumGridVM` only.
 */
export interface StrumGridProps {
  vm: StrumGridVM;
  /** Defaults to 36 px per slot. */
  size?: Size;
}

const INK = "#212121";
const SLOT = 36;
const PAD = 8;
const HEIGHT = 112;

/** What is written under the arrow for a mute or an unusual strike. */
function markText(slot: StrumSlotVM): string {
  if (slot.mute === "chuck") return "x";
  if (slot.mute === "palm") return "PM";
  if (slot.strike === "bass") return "B";
  if (slot.strike === "staccato") return ".";
  return "";
}

export function StrumGrid({ vm, size }: StrumGridProps) {
  const slotW = size === undefined ? SLOT : (size.width - 2 * PAD) / Math.max(1, vm.slots.length);
  const width = size?.width ?? vm.slots.length * SLOT + 2 * PAD;
  const height = size?.height ?? HEIGHT;
  const label = "Strum grid";
  // The vertical layout was drawn for HEIGHT; it scales with size.height.
  const scaleY = height / HEIGHT;
  const Y = (y: number): number => fmt(y * scaleY);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      role="group"
      aria-label={label}
      data-reference="strum-grid"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
    >
      <rect width={width} height={height} fill="#ffffff" />
      {vm.slots.map((slot, i) => {
        const current = vm.current === slot.index;
        const x0 = fmt(PAD + i * slotW);
        const cx = fmt(PAD + (i + 0.5) * slotW);
        const down = slot.dir === "down";
        // A light strum is a shorter arrow.
        const top = Y(slot.strike === "light" ? 40 : 28);
        const bottom = Y(slot.strike === "light" ? 64 : 76);
        const [from, to] = down ? [top, bottom] : [bottom, top];
        const head = down ? to - 8 : to + 8;
        const stroke = slot.contact ? INK : "#757575";
        const downbeat = i % vm.slotsPerBeat === 0;
        return (
          <g
            key={slot.index}
            data-part="slot"
            data-index={slot.index}
            data-current={current ? "true" : "false"}
            data-dir={slot.dir}
            data-contact={slot.contact ? "true" : "false"}
            aria-current={current ? "true" : undefined}
            role="img"
            aria-label={slotDescription(slot, current)}
          >
            <rect
              x={x0}
              y={6}
              width={fmt(slotW)}
              height={fmt(height - 12)}
              fill={current ? "#fff3c4" : "none"}
              stroke={current ? "#f57f17" : "none"}
              strokeWidth={current ? 2.5 : 0}
            />
            {downbeat && i > 0 ? <line x1={x0} y1={10} x2={x0} y2={fmt(height - 10)} stroke="#bdbdbd" strokeWidth={1} /> : null}
            {slot.accent ? <polygon data-part="accent" points={`${cx - 6},${Y(12)} ${cx + 6},${Y(12)} ${cx},${Y(22)}`} fill={INK} /> : null}
            <line
              data-part="arrow"
              x1={cx}
              y1={from}
              x2={cx}
              y2={to}
              stroke={stroke}
              strokeWidth={slot.accent ? 4 : 2}
              strokeDasharray={slot.contact ? undefined : "3 3"}
            />
            <polygon
              data-part="arrow-head"
              points={`${cx - 6},${head} ${cx + 6},${head} ${cx},${to}`}
              fill={slot.contact ? INK : "#ffffff"}
              stroke={stroke}
              strokeWidth={1.5}
              strokeDasharray={slot.contact ? undefined : "2 2"}
            />
            <text data-part="mark" x={cx} y={Y(90)} textAnchor="middle" fontFamily="sans-serif" fontSize={11} fontWeight="bold" fill={INK}>
              {markText(slot)}
            </text>
            <text data-part="count" x={cx} y={fmt(height - 8)} textAnchor="middle" fontFamily="sans-serif" fontSize={12} fill="#424242">
              {slot.countLabel}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
