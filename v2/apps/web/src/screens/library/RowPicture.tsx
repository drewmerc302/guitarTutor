import type { ReactNode } from "react";
import type { SongKind } from "./itemType";

/** A tab with a bend in it at the line that is playing, and the neck under it with that string pushed up by the third finger. */
const TAB = (
  <>
    <rect className="lib-pic-now" x={62} y={3} width={17} height={36} />
    {[12, 20, 28, 36].map((y) => (
      <line key={y} x1={0} x2={160} y1={y} y2={y} className="lib-pic-thin" />
    ))}
    <text x={30} y={26}>
      10
    </text>
    <text x={70.5} y={26}>
      12
    </text>
    <path d="M82 20q8 0 8 -8V9" />
    <path className="lib-pic-solid" d="M86 10l4 -7l4 7Z" />
    <text x={124} y={26}>
      10
    </text>
    <line x1={0} x2={160} y1={43} y2={43} />
    {[16, 58, 100, 142].map((x) => (
      <line key={x} x1={x} x2={x} y1={47} y2={80} />
    ))}
    {[51, 75].map((y) => (
      <line key={y} x1={0} x2={160} y1={y} y2={y} className="lib-pic-thin" />
    ))}
    <path d="M0 67L79 59L160 67" />
    <circle className="lib-pic-finger" data-finger={3} cx={79} cy={60} r={11} />
    <text className="lib-pic-on" x={79} y={65}>
      3
    </text>
  </>
);

/** A chord box, and a verse with the names of its chords over the words. */
const SHEET = (
  <>
    <line x1={11} x2={59} y1={16} y2={16} className="lib-pic-nut" />
    {[32, 48, 64].map((y) => (
      <line key={y} x1={12} x2={58} y1={y} y2={y} className="lib-pic-thin" />
    ))}
    {[12, 21.2, 30.4, 39.6, 48.8, 58].map((x) => (
      <line key={x} x1={x} x2={x} y1={16} y2={70} className="lib-pic-thin" />
    ))}
    {[
      { finger: 1, x: 48.8, y: 24 },
      { finger: 2, x: 30.4, y: 40 },
      { finger: 3, x: 39.6, y: 40 },
    ].map(({ finger, x, y }) => (
      <circle key={finger} className="lib-pic-finger" data-finger={finger} cx={x} cy={y} r={5.5} />
    ))}
    <text x={84} y={18}>
      Am
    </text>
    <text x={128} y={18}>
      C
    </text>
    <path className="lib-pic-words" d="M74 28h22M102 28h14M122 28h30" />
    <text x={81} y={55}>
      D
    </text>
    <text x={118} y={55}>
      F
    </text>
    <path className="lib-pic-words" d="M74 65h14M94 65h16M116 65h24" />
  </>
);

/** What opening a song shows, small: which of the two kinds it is can be seen without reading. */
export function RowPicture({ of }: { readonly of: SongKind }): ReactNode {
  return (
    <svg className="lib-picture" data-of={of} viewBox="0 0 160 80" aria-hidden="true" focusable="false">
      {of === "tab" ? TAB : SHEET}
    </svg>
  );
}
