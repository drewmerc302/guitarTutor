/**
 * Score importers: file bytes (Guitar Pro 3 to 5, GPX, GP7 and later, MusicXML, alphaTex) to
 * the canonical `Score` plus an `ImportReport`, through alphaTab (03 section 4). alphaTab's
 * types never leave this package.
 * @packageDocumentation
 */

export { detectFormat } from "./detect.js";
export { importScore } from "./import.js";
