/**
 * A PDF of lines and words, written by hand: black and grays on white Letter paper, in the Helvetica every PDF reader has,
 * so nothing has to come with the app for it. Everything is placed in points from the top left corner of the page.
 */

export const PAPER = { width: 612, height: 792 } as const;

/** How dark: 0 is black, 1 is the white of the paper. */
type Gray = number;

export interface TextStyle {
  size: number;
  bold?: boolean;
  gray?: Gray;
  align?: "left" | "center" | "right";
}

/** Widths of the characters from the space to the tilde, in thousandths of the size. */
const WIDTHS = {
  plain: [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500,
    667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556,
    500, 722, 500, 500, 500, 334, 260, 334, 584,
  ],
  bold: [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556,
    722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611,
    556, 778, 556, 556, 500, 389, 280, 389, 584,
  ],
} as const;

/** Characters that are written another way, and those the font has at another place than Unicode. */
const WRITTEN: Readonly<Record<string, string>> = { "♭": "b", "♯": "#", "♮": "", "−": "-", "→": "to", "–": "\x96", "‘": "\x91", "’": "\x92", "“": "\x93", "”": "\x94", "•": "\x95", "…": "\x85", "△": "maj" };

/** The words as the font has them, a character for each byte. What it does not have loses its accent, or is left out. */
function lettersOf(words: string): string {
  let out = "";
  for (const c of words) {
    const known = WRITTEN[c] ?? c;
    const plain = known.length === 1 && known.charCodeAt(0) > 0xff ? known.normalize("NFKD") : known;
    for (const one of plain) if (one >= " " && one.charCodeAt(0) <= 0xff && one !== "\x7f") out += one;
  }
  return out;
}

/** How wide the words are, in points. */
export function widthOf(words: string, size: number, bold = false): number {
  const widths = bold ? WIDTHS.bold : WIDTHS.plain;
  let sum = 0;
  for (const c of lettersOf(words)) sum += widths[c.charCodeAt(0) - 32] ?? 556;
  return (sum * size) / 1000;
}

const n = (x: number): string => String(Math.round(x * 100) / 100);
/** A point as the paper has it: from the bottom left. */
const at = (x: number, y: number): string => `${n(x)} ${n(PAPER.height - y)}`;

/** One page, drawn on from back to front. */
export class Page {
  private readonly ops: string[] = [];

  line(x1: number, y1: number, x2: number, y2: number, width = 0.6, gray: Gray = 0): void {
    this.ops.push(`${n(gray)} G ${n(width)} w ${at(x1, y1)} m ${at(x2, y2)} l S`);
  }

  /** A run of straight lines through these points; `fill` closes it and fills it in. */
  path(points: readonly (readonly [number, number])[], { fill, stroke, width = 0.6 }: { fill?: Gray; stroke?: Gray; width?: number }): void {
    const run = points.map(([x, y], i) => `${at(x, y)} ${i === 0 ? "m" : "l"}`).join(" ");
    if (fill !== undefined) this.ops.push(`${n(fill)} g ${run} h f`);
    if (stroke !== undefined) this.ops.push(`${n(stroke)} G ${n(width)} w ${run} ${fill === undefined ? "" : "h "}S`);
  }

  /** A bow from one point to the other, `rise` points over them. */
  arc(x1: number, y1: number, x2: number, y2: number, rise: number, width = 0.7): void {
    const third = (x2 - x1) / 3;
    this.ops.push(`0 G ${n(width)} w ${at(x1, y1)} m ${at(x1 + third, y1 - rise)} ${at(x2 - third, y2 - rise)} ${at(x2, y2)} c S`);
  }

  disc(x: number, y: number, r: number, { fill, stroke, width = 0.9 }: { fill?: Gray; stroke?: Gray; width?: number }): void {
    const k = r * 0.5523;
    const round = [
      `${at(x + r, y)} m`,
      `${at(x + r, y + k)} ${at(x + k, y + r)} ${at(x, y + r)} c`,
      `${at(x - k, y + r)} ${at(x - r, y + k)} ${at(x - r, y)} c`,
      `${at(x - r, y - k)} ${at(x - k, y - r)} ${at(x, y - r)} c`,
      `${at(x + k, y - r)} ${at(x + r, y - k)} ${at(x + r, y)} c h`,
    ].join(" ");
    if (fill !== undefined) this.ops.push(`${n(fill)} g ${round} f`);
    if (stroke !== undefined) this.ops.push(`${n(stroke)} G ${n(width)} w ${round} S`);
  }

  /** Words with their feet on `y`. */
  text(x: number, y: number, words: string, { size, bold = false, gray = 0, align = "left" }: TextStyle): void {
    const letters = lettersOf(words);
    if (letters === "") return;
    const from = align === "left" ? x : x - widthOf(words, size, bold) / (align === "center" ? 2 : 1);
    this.ops.push(`BT ${n(gray)} g /${bold ? "B" : "R"} ${n(size)} Tf ${at(from, y)} Td (${letters.replace(/[\\()]/g, "\\$&")}) Tj ET`);
  }

  /** What was drawn, in the words of a PDF. */
  get content(): string {
    return this.ops.join("\n");
  }
}

/** The file: the pages in order, and the title a reader shows for it. */
export function pdfOf(title: string, pages: readonly Page[]): Uint8Array<ArrayBuffer> {
  const font = (name: string): string => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  const FIRST = 6;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${String(pages.length)} /Kids [${pages.map((_, i) => `${String(FIRST + 2 * i)} 0 R`).join(" ")}] /MediaBox [0 0 ${String(PAPER.width)} ${String(PAPER.height)}] /Resources << /Font << /R 3 0 R /B 4 0 R >> >> >>`,
    font("Helvetica"),
    font("Helvetica-Bold"),
    `<< /Title (${lettersOf(title).replace(/[\\()]/g, "\\$&")}) /Producer (Guitar Tutor) >>`,
    ...pages.flatMap(({ content }, i) => [
      `<< /Type /Page /Parent 2 0 R /Contents ${String(FIRST + 2 * i + 1)} 0 R >>`,
      `<< /Length ${String(content.length)} >>\nstream\n${content}\nendstream`,
    ]),
  ];
  // Every character is one byte, so a place in the text is a place in the file.
  let file = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const places = objects.map((object, i) => {
    const place = file.length;
    file += `${String(i + 1)} 0 obj\n${object}\nendobj\n`;
    return place;
  });
  const table = file.length;
  file += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n${places.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  file += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${String(table)}\n%%EOF\n`;
  return Uint8Array.from(file, (c) => c.charCodeAt(0));
}
