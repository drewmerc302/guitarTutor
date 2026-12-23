import { useMemo, useRef, type ReactNode } from "react";
import { Button } from "../../design";
import { folderPickable } from "./entries";

export interface ChooseFilesProps {
  label: string;
  large?: boolean;
  /** One or more files, in the order the dialog gave them. */
  onFiles(files: readonly File[]): void;
}

/** The one input of the folder dialog, made when it is first asked for and kept: the page's own file input is the only one until then. */
let folderInput: HTMLInputElement | null = null;
let folderWanted: ((files: readonly File[]) => void) | null = null;

function folderDialog(): HTMLInputElement {
  if (folderInput !== null && folderInput.isConnected) return folderInput;
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.hidden = true;
  input.setAttribute("webkitdirectory", "");
  input.addEventListener("change", () => {
    const files = [...(input.files ?? [])];
    // Emptied, so that choosing the same folder again is a change too.
    input.value = "";
    if (files.length > 0) folderWanted?.(files);
  });
  document.body.append(input);
  folderInput = input;
  return input;
}

/** Whether this browser can pick a folder (`webkitdirectory`). */
export const canPickFolder = (): boolean => typeof document !== "undefined" && folderPickable(document.createElement("input"));

/**
 * "Add a folder": the lesser of the two buttons beside each other (UX-13c). It opens the browser's folder dialog, and is not
 * shown where the browser has none.
 */
export function ChooseFolder({ onFiles }: { onFiles(files: readonly File[]): void }): ReactNode {
  const can = useMemo(canPickFolder, []);
  if (!can) return null;
  return (
    <Button
      data-add-folder=""
      onClick={() => {
        folderWanted = onFiles;
        folderDialog().click();
      }}
    >
      Add a folder
    </Button>
  );
}

/** A button that opens the file dialog, for one file or several. */
export function ChooseFiles({ label, large = false, onFiles }: ChooseFilesProps): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button large={large} data-add-file="" onClick={() => input.current?.click()}>
        {label}
      </Button>
      {/* Not `accept`: a score under an odd name must still get its turn, and a wrong file is told what is wrong. */}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          // Emptied, so that choosing the same file again is a change too.
          e.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}
