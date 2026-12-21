import type { ReactNode } from "react";
import { Heading } from "../design";
import type { KeyBinding } from "../session";
import { keyGroups } from "./keys";

/** The hands-free keys, one block for each set of screens; `level` is the heading level of the blocks. */
export function KeyList({ map, level }: { readonly map: readonly KeyBinding[]; readonly level: 3 | 4 }): ReactNode {
  return (
    <div className="shell-keys">
      {keyGroups(map).map((group) => (
        <section key={group.title}>
          <Heading level={level} size={24}>
            {group.title}
          </Heading>
          <dl>
            {group.rows.map((row) => (
              <div key={row.keys}>
                <dt>{row.keys}</dt>
                <dd>{row.what}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
