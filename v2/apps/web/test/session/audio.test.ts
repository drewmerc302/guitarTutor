/** The audio in a Guitar Pro file is left out of what the app keeps and of a saved copy; the file is still known when it comes again. */

import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { hashBytes } from "../../src/import/hash";
import { MAX_FILE_BYTES } from "../../src/session/host/protocol";
import { filesIn, withoutAudio, zipOf, type ZipFile } from "../../src/session/zip";
import { must, sessionRig, textFile, type SessionRig } from "./rig";

const PLAIN = new Uint8Array(readFileSync(new URL("../library/support/files/hammer-pull.gp", import.meta.url)));

/** The files of a zip made by another program, unpacked. */
function unpacked(zip: Uint8Array<ArrayBuffer>): ZipFile[] {
  const view = new DataView(zip.buffer);
  const end = zip.length - 22;
  let at = view.getUint32(end + 16, true);
  return Array.from({ length: view.getUint16(end + 10, true) }, () => {
    const [size, name, extra, note, from] = [view.getUint32(at + 20, true), view.getUint16(at + 28, true), view.getUint16(at + 30, true), view.getUint16(at + 32, true), view.getUint32(at + 42, true)];
    const data = from + 30 + view.getUint16(from + 26, true) + view.getUint16(from + 28, true);
    const bytes = zip.slice(data, data + size);
    const file = { name: new TextDecoder().decode(zip.subarray(at + 46, at + 46 + name)), bytes: view.getUint16(at + 10, true) === 0 ? bytes : new Uint8Array(inflateRawSync(bytes)) };
    at += 46 + name + extra + note;
    return file;
  });
}

const withAudio = (size: number): Uint8Array<ArrayBuffer> => zipOf([{ name: "Content/Assets/take.mp3", bytes: new Uint8Array(size).fill(7) }, ...unpacked(PLAIN)]);
const keptFile = async (r: SessionRig, id: string): Promise<Uint8Array> => (await r.storage.loadFile(id)) as Uint8Array;

async function add(r: SessionRig, bytes: Uint8Array): Promise<string> {
  must(await r.session.library.commands.importFile(textFile("Row Them Home.gp", bytes)));
  const added = await r.session.library.commands.acceptImport("quiet");
  must(added);
  return added.id ?? "";
}

describe("the audio in a Guitar Pro file", () => {
  it("is taken out and nothing else is", () => {
    const light = withoutAudio(withAudio(5000));
    expect(filesIn(light)).toEqual(new Map(unpacked(PLAIN).map((f) => [f.name, f.bytes])));
    // What has none, is no zip or is cut short is not touched.
    for (const bytes of [light, PLAIN, new Uint8Array(8), new TextEncoder().encode("%PDF-1.4"), withAudio(5000).slice(0, -1), withAudio(5000).slice(9)]) expect(withoutAudio(bytes)).toBe(bytes);
  });

  it("is not kept, and does not count toward what a file may have; the song plays and its file is known again", async () => {
    const r = await sessionRig();
    const whole = withAudio(MAX_FILE_BYTES + 1);
    const id = await add(r, whole);
    expect((await keptFile(r, id)).length).toBeLessThan(PLAIN.length * 40);
    const { commands } = r.session.library;
    expect(await commands.findSame(textFile("again.gp", whole))).toMatchObject({ id });
    expect(await commands.fingerprints()).toEqual(expect.objectContaining(new Set([hashBytes(whole)])));
    must(await commands.openItem(id));
    expect(r.session.play.getState().status).toBe("ready");
  });

  it("stays out of a copy, also of a song that was added with it, and the song is known where the copy is loaded", async () => {
    const r = await sessionRig();
    const whole = withAudio(200_000);
    const id = await add(r, whole);
    // As it was kept before the audio was left out.
    const item = (await r.storage.loadItems()).find((x) => (x as { entry?: { id: string } }).entry?.id === id);
    await r.storage.putItem(item as Parameters<typeof r.storage.putItem>[0], whole);
    must(await r.session.shell.commands.saveCopy());
    const copy = r.saved.at(-1)?.data as Uint8Array;
    expect(copy.length).toBeLessThan(200_000);

    const other = await sessionRig();
    must(await other.session.shell.commands.loadCopy(textFile("a.gtbackup", copy)));
    expect(await other.session.library.commands.findSame(textFile("again.gp", whole))).toMatchObject({ id });
    must(await other.session.library.commands.openItem(id));
    expect(other.session.play.getState().status).toBe("ready");
  });
});
