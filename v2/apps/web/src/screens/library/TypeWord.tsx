import type { ReactNode } from "react";
import { safeText } from "../../design/text";
import type { LibraryRow } from "../../session";
import { SONG_KINDS, fileType, songKind } from "./itemType";

/** What an item is, in a column of its own near the end of its row: the kind of song and the file it came from. */
export function TypeWord({ row }: { row: LibraryRow }): ReactNode {
  if (row.kind !== "song") return <bdi className="lib-type">{safeText(row.source, 40)}</bdi>;
  return (
    <span className="lib-type">
      <span className="lib-kind">{SONG_KINDS[songKind(row)].one}</span>
      <bdi className="lib-file">{row.demo === true ? "Demo" : safeText(fileType(row), 40)}</bdi>
    </span>
  );
}
