import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { ImportedScore, Note, Score } from "@gt/contracts";
import { importScore } from "@gt/importers";
import { loadFixture } from "@gt/testkit";
import { readPdfTab, type PdfJsModule, type PdfTabResult } from "../src/index";
import { barsOf, makePdf, type PdfOptions } from "./makePdf";

const require = createRequire(import.meta.url);
const root = dirname(require.resolve("pdfjs-dist/package.json"));

let loaded: Promise<PdfJsModule> | undefined;

/** The Node build of pdf.js, loaded once. */
export function pdfjs(): Promise<PdfJsModule> {
  loaded ??= import(pathToFileURL(join(root, "legacy/build/pdf.mjs")).href) as Promise<PdfJsModule>;
  return loaded;
}

/** The options that point pdf.js at its font files in Node. */
export function documentOptions(): Record<string, unknown> {
  return { standardFontDataUrl: `${pathToFileURL(join(root, "standard_fonts")).href}/` };
}

/** Reads PDF bytes with the package under test. */
export async function read(bytes: Uint8Array, title?: string): Promise<PdfTabResult> {
  return readPdfTab(bytes, await pdfjs(), {
    documentOptions: documentOptions(),
    ...(title === undefined ? {} : { title }),
  });
}

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

/** A fixture as an imported score. */
export function fixtureScore(name: string): ImportedScore {
  const result = importScore(encode(loadFixture(name).source), { filename: `${name}.atex` });
  if (!result.ok) throw new Error(`fixture ${name}: ${result.reason}`);
  return result.value;
}

/** Imports alphaTex text. */
export function importTex(text: string): ImportedScore {
  const result = importScore(encode(text), { filename: "read.atex" });
  if (!result.ok) throw new Error(`import failed: ${result.reason} ${result.message ?? ""}`);
  return result.value;
}

/** A fixture drawn as a PDF. */
export async function pdfOfFixture(name: string, options: PdfOptions = {}): Promise<Uint8Array> {
  return makePdf(barsOf(fixtureScore(name).score), options);
}

/** What a round trip must keep of a note. */
export interface Essence {
  bar: number;
  tick: number;
  duration: number;
  rest: boolean;
  notes: { string: number; fret: number; midi: number; dead: boolean; link: string | null; slideIn: string | null; slideOut: string | null; bend: number | null; vibrato: boolean; palmMute: boolean; letRing: boolean }[];
}

const linkOf = (n: Note): string | null => {
  if (n.link === undefined) return null;
  return n.link === "hammer" || n.link === "pull" ? n.link : "slide";
};

/** The beats of a score's first track in a form two scores can be compared in. */
export function essence(score: Score): Essence[] {
  const track = score.tracks[0];
  if (track === undefined) throw new Error("no track");
  return track.bars.flatMap((bar, i) =>
    (bar.voices[0] ?? []).map((b) => ({
      bar: i,
      tick: b.tick,
      duration: b.duration,
      rest: b.rest,
      notes: b.notes
        .map((n) => ({
          string: n.string,
          // a dead note's fret is not printed in a PDF (an X), so it is not compared
          fret: n.dead ? 0 : n.fret,
          midi: n.dead ? 0 : n.midi,
          dead: n.dead,
          link: linkOf(n),
          slideIn: n.slideIn ?? null,
          slideOut: n.slideOut ?? null,
          bend: n.bend === undefined ? null : Math.max(...n.bend.points.map((p) => p.semitones)),
          vibrato: n.vibrato !== undefined,
          palmMute: n.palmMute,
          letRing: n.letRing,
        }))
        .sort((a, b) => a.string - b.string),
    })),
  );
}
