import { useRef, type ReactNode } from "react";
import { Button } from "../../design";

export interface ChooseFilesProps {
  label: string;
  kind?: "plain" | "solid";
  large?: boolean;
  /** One or more files, in the order the dialog gave them. */
  onFiles(files: readonly File[]): void;
}

/** A button that opens the file dialog, for one file or several. */
export function ChooseFiles({ label, kind = "plain", large = false, onFiles }: ChooseFilesProps): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button kind={kind} large={large} data-add-file="" onClick={() => input.current?.click()}>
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
