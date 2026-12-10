import type { ChordDiagramVM } from "@gt/contracts";
import { fmt, innerBox, type Size } from "./geometry";
import { chordDotDescription } from "./glyphs";
import { textColorOn, toneRoleColor } from "./palette";

/**
 * Reference chord diagram (harness-only, unstyled): grid, base fret, dots by
 * tone role with the root drawn as a square, barres, open and muted marks,
 * fingers, the chord name and "n of N". Draws the `ChordDiagramVM` only.
 */
export interface ChordDiagramProps {
  vm: ChordDiagramVM;
  size?: Size;
}

const INK = "#212121";
const DEFAULT_SIZE: Size = { width: 130, height: 170 };

  // The 44 px left pad leaves room for a base fret label as wide as "12fr".
export function ChordDiagram({ vm, size = DEFAULT_SIZE }: ChordDiagramProps) {
  const box = innerBox(size, { left: 44, right: 18, top: 46, bottom: 26 });
  const strings = Math.max(1, vm.strings);
  const colGap = strings > 1 ? box.w / (strings - 1) : box.w;
  const rowGap = box.h / Math.max(1, vm.rows);
  // String 1 (highest pitched) is on the right, the lowest string on the left.
  const colX = (string: number): number => fmt(box.x + (strings - string) * colGap);
  const rowY = (row: number): number => fmt(box.y + (row - 0.5) * rowGap);
  const r = fmt(Math.min(colGap, rowGap) * 0.38);
  const label = `Chord diagram ${vm.name}, ${vm.index} of ${vm.count}`;
  const markY = fmt(box.y - 12);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      role="group"
      aria-label={label}
      data-reference="chord-diagram"
      width={size.width}
      height={size.height}
      viewBox={`0 0 ${size.width} ${size.height}`}
    >
      <rect width={size.width} height={size.height} fill="#ffffff" />
      <text
        data-part="name"
        x={fmt(size.width / 2)}
        y={16}
        textAnchor="middle"
        fontFamily="sans-serif"
        fontSize={16}
        fontWeight="bold"
        fill={INK}
      >
        {vm.name}
      </text>

      {Array.from({ length: vm.rows + 1 }, (_, k) => {
        const y = fmt(box.y + k * rowGap);
        const nut = k === 0 && vm.baseFret <= 1;
        return (
          <line
            key={k}
            data-part={nut ? "nut" : "fret-line"}
            x1={box.x}
            y1={y}
            x2={fmt(box.x + box.w)}
            y2={y}
            stroke={INK}
            strokeWidth={nut ? 4 : 1}
          />
        );
      })}
      {Array.from({ length: strings }, (_, i) => (
        <line key={i} data-part="string-line" x1={colX(i + 1)} y1={box.y} x2={colX(i + 1)} y2={fmt(box.y + box.h)} stroke={INK} strokeWidth={1} />
      ))}
      {vm.baseFret > 1 ? (
        <text
          data-part="base-fret"
          x={fmt(box.x - r - 6)}
          y={rowY(1)}
          dy="0.35em"
          textAnchor="end"
          fontFamily="sans-serif"
          fontSize={11}
          fill={INK}
        >
          {`${vm.baseFret}fr`}
        </text>
      ) : null}

      {vm.barres.map((b, i) => (
        <g key={i} data-part="barre" data-row={b.row} role="img" aria-label={`barre on row ${b.row}, strings ${b.fromString} to ${b.toString}${b.finger === undefined ? "" : `, finger ${b.finger}`}`}>
          <rect
            x={fmt(colX(b.toString) - r)}
            y={fmt(rowY(b.row) - r * 0.8)}
            width={fmt(colX(b.fromString) - colX(b.toString) + 2 * r)}
            height={fmt(r * 1.6)}
            rx={fmt(r * 0.8)}
            fill="#cfd8dc"
            stroke={INK}
            strokeWidth={1.5}
          />
          {b.finger === undefined ? null : (
            <text x={fmt((colX(b.fromString) + colX(b.toString)) / 2)} y={rowY(b.row)} dy="0.35em" textAnchor="middle" fontFamily="sans-serif" fontSize={fmt(r * 1.2)} fontWeight="bold" fill={INK}>
              {b.finger}
            </text>
          )}
        </g>
      ))}

      {vm.dots.map((d) => {
        const fill = toneRoleColor(d.role);
        return (
          <g
            key={`${d.string}:${d.row}`}
            data-part="dot"
            data-string={d.string}
            data-row={d.row}
            data-role={d.role}
            data-root={d.isRoot ? "true" : "false"}
            role="img"
            aria-label={chordDotDescription(d)}
          >
            {d.isRoot ? (
              // The root is a square, so it is not told apart by colour alone.
              <rect x={fmt(colX(d.string) - r)} y={fmt(rowY(d.row) - r)} width={fmt(2 * r)} height={fmt(2 * r)} fill={fill} stroke={INK} strokeWidth={1.5} />
            ) : (
              <circle cx={colX(d.string)} cy={rowY(d.row)} r={r} fill={fill} stroke={INK} strokeWidth={1.5} />
            )}
            {d.finger === undefined ? null : (
              <text x={colX(d.string)} y={rowY(d.row)} dy="0.35em" textAnchor="middle" fontFamily="sans-serif" fontSize={fmt(r * 1.2)} fontWeight="bold" fill={textColorOn(fill)}>
                {d.finger}
              </text>
            )}
          </g>
        );
      })}

      {vm.open.map((s) => (
        <circle key={`o${s}`} data-part="open" data-string={s} role="img" aria-label={`string ${s} open`} cx={colX(s)} cy={markY} r={fmt(r * 0.7)} fill="none" stroke={INK} strokeWidth={1.5} />
      ))}
      {vm.muted.map((s) => {
        const x = colX(s);
        const d = fmt(r * 0.6);
        return (
          <path
            key={`m${s}`}
            data-part="muted"
            data-string={s}
            role="img"
            aria-label={`string ${s} muted`}
            d={`M${fmt(x - d)},${fmt(markY - d)} L${fmt(x + d)},${fmt(markY + d)} M${fmt(x - d)},${fmt(markY + d)} L${fmt(x + d)},${fmt(markY - d)}`}
            fill="none"
            stroke={INK}
            strokeWidth={1.8}
            strokeLinecap="round"
          />
        );
      })}

      <text
        data-part="position"
        x={fmt(size.width / 2)}
        y={fmt(size.height - 8)}
        textAnchor="middle"
        fontFamily="sans-serif"
        fontSize={11}
        fill="#424242"
      >
        {`${vm.index} of ${vm.count}`}
      </text>
    </svg>
  );
}
