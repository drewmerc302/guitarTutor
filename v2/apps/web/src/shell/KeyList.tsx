import type { ReactNode } from "react";
import { Heading } from "../design";
import type { KeyBinding } from "../session";
import { UNDO_KEY, keyGroups } from "./keys";

/** The hands-free keys, one block for each set of screens, and the one key of the Added note; `level` is the heading level of the blocks. */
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
      <section>
        <Heading level={level} size={24}>
          After you add a file
        </Heading>
        <dl>
          <div>
            <dt>{UNDO_KEY.keys}</dt>
            <dd>{UNDO_KEY.what}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
