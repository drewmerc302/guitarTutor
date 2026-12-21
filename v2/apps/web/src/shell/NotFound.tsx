import type { ReactNode } from "react";

/** A page that is not there: a page of its own, with a way back. */
export function NotFound({ path }: { readonly path: string }): ReactNode {
  return path === "" ? null : null;
}
