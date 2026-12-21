import type { MarkerVM, NeckVM, Point } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import { neckSize } from "../../src/neck";
import { CAMERA_MS, cameraMove, type CameraMove, type CameraState, type CameraView } from "../../src/neck/camera";
import { neckBox, toDrawing } from "../../src/neck/layout";
import { bareNeck, scene } from "./support/frames";

const SIZE = neckSize(bareNeck(6, 4, 13), 1180);

function view(neck: NeckVM, nowMs: number | undefined, rest: Partial<CameraView> = {}): CameraView {
  return { neck, size: SIZE, markers: [], title: "A minor pentatonic, box 1", nowMs, cut: undefined, ...rest };
}

/** Draws `from` at 1000 ms and `to` at 1016 ms, the way playing does, then returns the move `after` ms later. */
function moved(from: NeckVM, to: NeckVM, after: number, rest: Partial<CameraView> = {}): CameraMove | null {
  const state: CameraState = {};
  cameraMove(state, view(from, 1000, rest), false);
  cameraMove(state, view(to, 1016, rest), false);
  return cameraMove(state, view(to, 1016 + after, rest), false);
}

const some = (move: CameraMove | null): CameraMove => {
  expect(move).not.toBeNull();
  return move as CameraMove;
};
/** The middle of a fret on string 1, from the fret number's place along the neck. */
const fret = (neck: NeckVM, n: number): Point => neck.fretNumbers.find((f) => f.fret === n)?.at ?? { x: Number.NaN, y: 0 };
const wire = (neck: NeckVM, n: number): Point => neck.fretWires.find((w) => w.fret === n)?.line.from ?? { x: Number.NaN, y: 0 };
const atRest = (neck: NeckVM, p: Point): Point => toDrawing(neck, neckBox(neck, SIZE), SIZE, p);

const LOW = bareNeck(6, 4, 13);
const HIGH = bareNeck(6, 9, 18);
const NUT = bareNeck(6, 0, 9);

describe("the camera", () => {
  it("rests while the window holds", () => {
    const state: CameraState = {};
    for (const ms of [1000, 1016, 1033]) expect(cameraMove(state, view(LOW, ms), false)).toBeNull();
  });

  it("slides to a new window over 400 ms, starting from where everything was", () => {
    expect(CAMERA_MS).toBe(400);
    const start = some(moved(LOW, HIGH, 0));
    for (const n of [9, 11, 13]) expect(start.place(HIGH, fret(HIGH, n)).x).toBeCloseTo(atRest(LOW, fret(LOW, n)).x, 1);
    const places = [0, 100, 200, 300, 399].map((ms) => some(moved(LOW, HIGH, ms)).place(HIGH, fret(HIGH, 11)).x);
    expect([...places].sort((a, b) => b - a)).toEqual(places);
    const [first, last] = [atRest(LOW, fret(LOW, 11)).x, atRest(HIGH, fret(HIGH, 11)).x];
    expect(places[2]).toBeCloseTo((first + last) / 2, 0);
    expect(places[4]).toBeCloseTo(last, 0);
    expect(moved(LOW, HIGH, 400)).toBeNull();
  });

  it("gives the same answer when the same view is drawn twice", () => {
    const state: CameraState = {};
    cameraMove(state, view(LOW, 1000), false);
    const x = (): number => some(cameraMove(state, view(HIGH, 1016), false)).place(HIGH, fret(HIGH, 11)).x;
    expect(x()).toBe(x());
  });

  it("moves wires, numbers and markers of both windows by the same amount", () => {
    const move = some(moved(LOW, HIGH, 150));
    const shift = (neck: NeckVM, p: Point): number => move.place(neck, p).x - atRest(neck, p).x;
    const shifts = [fret(HIGH, 9), fret(HIGH, 18), wire(HIGH, 8), wire(HIGH, 18)].map((p) => shift(HIGH, p));
    for (const s of shifts) expect(s).toBeCloseTo(shifts[0] as number, 1);
    // The old neck's fret 11 and the new neck's fret 11 are one place, and so is the board's.
    const eleven = [LOW, HIGH, move.board].map((n) => move.place(n, fret(n, 11)).x);
    for (const x of eleven) expect(x).toBeCloseTo(eleven[0] as number, 1);
    expect(move.place(HIGH, fret(HIGH, 11)).y).toBe(atRest(HIGH, fret(HIGH, 11)).y);
  });

  it("draws the board over both windows and everything between them", () => {
    expect(some(moved(LOW, HIGH, 100)).board.frets).toEqual({ loFret: 4, hiFret: 18 });
    expect(some(moved(bareNeck(6, 13, 22), bareNeck(6, 1, 10), 100)).board.fretNumbers.map((n) => n.fret)).toEqual(Array.from({ length: 22 }, (_, i) => i + 1));
  });

  it("brings the nut in from its end, and open strings do not travel", () => {
    const x = (ms: number): number => {
      const move = some(moved(LOW, NUT, ms));
      return move.place(move.board, move.board.nut?.line.from ?? { x: Number.NaN, y: 0 }).x;
    };
    expect(x(0)).toBeLessThan(0);
    expect(x(200)).toBeGreaterThan(x(100));
    expect(x(399)).toBeCloseTo(atRest(NUT, NUT.nut?.line.from ?? { x: 0, y: 0 }).x, 0);
    const open = { x: (NUT.openColumn?.w ?? 0) / 2, y: 0.25 };
    for (const ms of [0, 200, 399]) expect(some(moved(LOW, NUT, ms)).place(NUT, open).x).toBe(atRest(NUT, open).x);
    const capo = some(moved(bareNeck(6, 4, 13, "horizontal", "right", 2), bareNeck(6, 0, 9, "horizontal", "right", 2), 100));
    expect(capo.board.nut?.kind).toBe("capo");
  });

  it("works on a mirrored and on an upright neck", () => {
    for (const [orientation, handedness] of [
      ["horizontal", "left"],
      ["vertical", "right"],
      ["vertical", "left"],
    ] as const) {
      const [a, b] = [bareNeck(6, 4, 13, orientation, handedness), bareNeck(6, 9, 18, orientation, handedness)];
      const size = neckSize(b, 1180);
      const rest = (neck: NeckVM): Point => toDrawing(neck, neckBox(neck, size), size, fret(neck, 11));
      const along = (p: Point): number => (orientation === "horizontal" ? p.x : p.y);
      const places = [0, 200, 399].map((ms) => along(some(moved(a, b, ms, { size })).place(b, fret(b, 11))));
      expect(places[0]).toBeCloseTo(along(rest(a)), 1);
      expect(places[1]).toBeCloseTo((along(rest(a)) + along(rest(b))) / 2, 0);
      expect(places[2]).toBeCloseTo(along(rest(b)), 0);
    }
  });

  it("starts a second move from what is on the screen", () => {
    const state: CameraState = {};
    cameraMove(state, view(LOW, 1000), false);
    cameraMove(state, view(HIGH, 1016), false);
    const before = some(cameraMove(state, view(HIGH, 1216), false)).place(HIGH, fret(HIGH, 11)).x;
    const after = some(cameraMove(state, view(NUT, 1216), false));
    expect(after.place(HIGH, fret(HIGH, 11)).x).toBeCloseTo(before, 1);
    expect(after.board.frets).toEqual({ loFret: 0, hiFret: 18 });
    expect(cameraMove(state, view(NUT, 1616), false)).toBeNull();
  });

  describe("is there at once", () => {
    const next = (from: CameraView, to: CameraView, still = false): CameraMove | null => {
      const state: CameraState = {};
      cameraMove(state, from, still);
      return cameraMove(state, to, still);
    };

    it("after a seek or in another piece, which change `cut`", () => {
      expect(next(view(LOW, 1000, { cut: 1 }), view(HIGH, 1016, { cut: 2 }))).toBeNull();
      expect(next(view(LOW, 1000, { cut: 1 }), view(HIGH, 1016, { cut: 1 }))).not.toBeNull();
    });

    it("when a seek comes during a move", () => {
      const state: CameraState = {};
      cameraMove(state, view(LOW, 1000), false);
      expect(cameraMove(state, view(HIGH, 1016), false)).not.toBeNull();
      expect(cameraMove(state, view(HIGH, 1033, { cut: 1 }), false)).toBeNull();
      expect(cameraMove(state, view(HIGH, 1050, { cut: 1 }), false)).toBeNull();
    });

    it("while paused, and with reduced motion", () => {
      expect(next(view(LOW, undefined), view(HIGH, undefined))).toBeNull();
      expect(next(view(LOW, undefined), view(HIGH, 1000))).toBeNull();
      expect(next(view(LOW, 1000), view(HIGH, undefined))).toBeNull();
      expect(next(view(LOW, 1000), view(HIGH, 1016), true)).toBeNull();
    });

    it("on a neck of another size, side, direction or number of strings", () => {
      for (const to of [bareNeck(6, 9, 18, "horizontal", "left"), bareNeck(6, 9, 18, "vertical"), bareNeck(7, 9, 18)]) {
        expect(next(view(LOW, 1000), view(to, 1016))).toBeNull();
      }
      expect(next(view(LOW, 1000), view(HIGH, 1016, { size: { width: 1000, height: SIZE.height } }))).toBeNull();
    });
  });

  describe("the notes it leaves behind", () => {
    const markers: readonly MarkerVM[] = scene("bend-full@3360").markers;
    const leaving = (title: string): readonly MarkerVM[] => {
      const state: CameraState = {};
      cameraMove(state, view(LOW, 1000, { markers }), false);
      return some(cameraMove(state, view(HIGH, 1016, { title }), false)).leaving.markers;
    };

    it("are the pattern's notes the new window does not show", () => {
      const left = leaving("A minor pentatonic, box 1");
      const expected = markers.filter((m) => m.kind === "context" && m.fret < 9);
      expect(expected.length).toBeGreaterThan(0);
      expect(left).toEqual(expected);
    });

    it("are dimmed when the pattern changes with the window", () => {
      const left = leaving("A minor pentatonic, box 2");
      expect(left.length).toBeGreaterThan(0);
      for (const m of left) expect(m.tier).toBe("dimmed");
    });
  });
});
