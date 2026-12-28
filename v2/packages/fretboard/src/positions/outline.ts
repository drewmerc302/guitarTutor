import type { Fretted, Outline, OutlinePolygon, OutlineVertex, Position } from "@gt/contracts";

interface Edge {
  x: number;
  y: number;
  dx: number;
  dy: number;
  used: boolean;
}

/**
 * The cells a position occupies and their outline. On each string the cells
 * run from the string's lowest to its highest note, so a shape reads as one
 * block; the cells are merged into closed rectilinear polygons (one per
 * connected region, vertices in order, collinear points removed). Coordinates
 * follow `OutlineVertex`: the cell of fret `f` on string `s` spans `x` from
 * `f - 1` to `f` and `y` from `s - 1` to `s`. Polygons wind with the cells on
 * the left when `y` grows upwards; regions that touch only at a corner are
 * kept apart. A position made of parts has the polygons of each part.
 * @public
 */
export function outline(position: Position): Outline {
  if (position.parts === undefined) return outlineOf(position.notes);
  const all = position.parts.map(outlineOf);
  const cells = new Map(all.flatMap((o) => o.cells.map((c) => [`${c.string}:${c.fret}`, c] as const)));
  return { cells: [...cells.values()], polygons: all.flatMap((o) => o.polygons) };
}

function outlineOf(notes: readonly Fretted[]): Outline {
  const spans = new Map<number, [number, number]>();
  for (const n of notes) {
    const span = spans.get(n.string);
    spans.set(n.string, span === undefined ? [n.fret, n.fret] : [Math.min(span[0], n.fret), Math.max(span[1], n.fret)]);
  }
  const cells: Fretted[] = [];
  for (const s of [...spans.keys()].sort((a, b) => b - a)) {
    const [lo, hi] = spans.get(s) as [number, number];
    for (let f = lo; f <= hi; f++) cells.push({ string: s, fret: f });
  }
  return { cells, polygons: trace(cells) };
}

function trace(cells: readonly Fretted[]): OutlinePolygon[] {
  const filled = new Set(cells.map((c) => `${c.fret - 1},${c.string - 1}`));
  const has = (x: number, y: number): boolean => filled.has(`${x},${y}`);
  const edges: Edge[] = [];
  const add = (x: number, y: number, dx: number, dy: number): void => {
    edges.push({ x, y, dx, dy, used: false });
  };
  for (const c of cells) {
    const x = c.fret - 1;
    const y = c.string - 1;
    if (!has(x, y - 1)) add(x, y, 1, 0);
    if (!has(x + 1, y)) add(x + 1, y, 0, 1);
    if (!has(x, y + 1)) add(x + 1, y + 1, -1, 0);
    if (!has(x - 1, y)) add(x, y + 1, 0, -1);
  }
  edges.sort((a, b) => a.y - b.y || a.x - b.x);
  const from = new Map<string, Edge[]>();
  for (const e of edges) {
    const k = `${e.x},${e.y}`;
    const list = from.get(k);
    if (list === undefined) from.set(k, [e]);
    else list.push(e);
  }
  const polygons: OutlinePolygon[] = [];
  for (const start of edges) {
    if (start.used) continue;
    const loop: OutlineVertex[] = [];
    let e: Edge | undefined = start;
    while (e !== undefined && !e.used) {
      e.used = true;
      loop.push({ x: e.x, y: e.y });
      const cur: Edge = e;
      const out = from.get(`${cur.x + cur.dx},${cur.y + cur.dy}`) ?? [];
      // Turn left first, then straight, then right: keeps corner-touching regions apart.
      const turns: [number, number][] = [
        [-cur.dy, cur.dx],
        [cur.dx, cur.dy],
        [cur.dy, -cur.dx],
      ];
      e = undefined;
      for (const [dx, dy] of turns) {
        const next = out.find((o) => o.dx === dx && o.dy === dy);
        if (next !== undefined) {
          e = next;
          break;
        }
      }
    }
    polygons.push({ vertices: simplify(loop) });
  }
  return polygons;
}

/** Drops vertices that lie on a straight run between their neighbours. */
function simplify(v: OutlineVertex[]): OutlineVertex[] {
  return v.filter((p, i) => {
    const a = v[(i + v.length - 1) % v.length] as OutlineVertex;
    const b = v[(i + 1) % v.length] as OutlineVertex;
    return !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y));
  });
}
