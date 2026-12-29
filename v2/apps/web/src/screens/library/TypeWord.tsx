import type { ReactNode } from "react";
import { safeText } from "../../design/text";
import type { LibraryRow } from "../../session";
import { itemType } from "./itemType";

/** What an item is, in a column of its own near the end of its row: "Guitar Pro", "PDF tab", "Chords". */
export function TypeWord({ row }: { row: LibraryRow }): ReactNode {
  return <bdi className="lib-type">{row.demo === true ? "Demo" : safeText(itemType(row.source), 40)}</bdi>;
}
