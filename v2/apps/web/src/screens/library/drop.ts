import { useEffect, useRef, useState } from "react";
import type { FsEntry } from "./entries";

const carriesFiles = (e: DragEvent): boolean => e.dataTransfer?.types.includes("Files") === true;

/** What a drop holds: the files, and the folders (as entries to read, which are only valid until the handler returns, so they are taken at once). */
function takeDropped(data: DataTransfer | null): { files: File[]; folders: FsEntry[] } {
  const files: File[] = [];
  const folders: FsEntry[] = [];
  for (const item of [...(data?.items ?? [])]) {
    if (item.kind !== "file") continue;
    const entry = (item as DataTransferItem & { webkitGetAsEntry?(): FsEntry | null }).webkitGetAsEntry?.();
    if (entry?.isDirectory === true) folders.push(entry);
    else {
      const file = item.getAsFile();
      if (file !== null) files.push(file);
    }
  }
  // A browser with no list of items has its files.
  if (files.length === 0 && folders.length === 0) files.push(...(data?.files ?? []));
  return { files, folders };
}

/**
 * Takes the files dropped anywhere on the page, and the folders (UX-13c) when `onFolders` is given. Returns true while
 * files are being dragged over it, so that the page can say where to let go. Without this the browser would leave the
 * app and open the file.
 */
export function usePageDrop(onFiles: (files: File[]) => void, onFolders?: (folders: FsEntry[]) => void): boolean {
  const [over, setOver] = useState(false);
  const latest = useRef(onFiles);
  const latestFolders = useRef(onFolders);
  useEffect(() => {
    latest.current = onFiles;
    latestFolders.current = onFolders;
  });
  useEffect(() => {
    // Entering a child fires `dragenter` before the parent's `dragleave`: count both.
    let depth = 0;
    const enter = (e: DragEvent): void => {
      if (!carriesFiles(e)) return;
      depth++;
      setOver(true);
    };
    const move = (e: DragEvent): void => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer !== null) e.dataTransfer.dropEffect = "copy";
    };
    const leave = (e: DragEvent): void => {
      if (!carriesFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const drop = (e: DragEvent): void => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      const { files, folders } = takeDropped(e.dataTransfer);
      if (files.length > 0) latest.current(files);
      if (folders.length > 0) latestFolders.current?.(folders);
    };
    document.addEventListener("dragenter", enter);
    document.addEventListener("dragover", move);
    document.addEventListener("dragleave", leave);
    document.addEventListener("drop", drop);
    return () => {
      document.removeEventListener("dragenter", enter);
      document.removeEventListener("dragover", move);
      document.removeEventListener("dragleave", leave);
      document.removeEventListener("drop", drop);
    };
  }, []);
  return over;
}
