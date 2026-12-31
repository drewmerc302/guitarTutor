import type { ReactNode } from "react";
import { Button } from "../../design";
import { silentSongs, useSilentSongs } from "../../session";

const words = (n: number, hidden: boolean): string => {
  if (n === 0) return hidden ? "Songs without sound are hidden." : "Songs without sound are marked.";
  if (hidden) return n === 1 ? "1 song without sound is hidden." : `${String(n)} songs without sound are hidden.`;
  return n === 1 ? "1 of these songs has no sound: its tab scrolls silently." : `${String(n)} of these songs have no sound: their tabs scroll silently.`;
};

/** Over the list: how many songs of it have no sound, and the button that hides or shows them. It stays while the filters change, so that the list does not move. */
export function SilentLine({ count, say }: { count: number; say(text: string): void }): ReactNode {
  const hidden = useSilentSongs() === "hide";
  return (
    <div className="lib-silent-line">
      <p>{words(count, hidden)}</p>
      <Button
        onClick={() => {
          silentSongs.set(hidden ? "show" : "hide");
          say(words(count, !hidden));
        }}
      >
        {hidden ? "Show songs without sound" : "Hide songs without sound"}
      </Button>
    </div>
  );
}
