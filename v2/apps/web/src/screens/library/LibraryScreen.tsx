import type { ReactNode } from "react";
import { Button, Heading } from "../../design";
import { useLibrary } from "../../session";

/** Placeholder: import a file, and open what is there. */
export function LibraryScreen(): ReactNode {
  const { state, commands } = useLibrary();
  const { importing } = state;
  return (
    <>
      <Heading level={1} ruled>
        Library
      </Heading>
      {state.message === null ? null : <p>{state.message}</p>}
      <p>
        <label>
          Add a file{" "}
          <input
            type="file"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file !== undefined) void commands.importFile(file);
            }}
          />
        </label>
      </p>
      {importing.vm.message === null ? null : <p>{importing.vm.message}</p>}
      {importing.canAccept ? (
        <Button kind="solid" onClick={() => void commands.acceptImport()}>
          Add {importing.fileName}
        </Button>
      ) : null}
      {state.status === "ready" && state.total === 0 ? <p>Nothing here yet.</p> : null}
      <ul>
        {state.rows.map((row) => (
          <li key={row.id}>
            <Button onClick={() => void commands.openItem(row.id)}>{row.title}</Button> {row.source}
          </li>
        ))}
      </ul>
    </>
  );
}
