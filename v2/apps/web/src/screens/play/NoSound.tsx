import { useState, type ReactNode } from "react";
import { Button } from "../../design";
import { Sheet } from "../../parts";
import { noSoundSeen, noSoundTold, sawNoSound, usePlay, useNoSoundTold } from "../../session";

/** Said over the page when a song without a sound is opened, and under its title for as long as it is open. */
export const NO_SOUND = "This file does not support sound";

/** The message over the page, so that nobody presses Play and looks for what is wrong with their speakers. The track picker goes first. */
export function NoSound(): ReactNode {
  const id = usePlay((s) => (s.silent ? s.itemId : null));
  const picking = usePlay((s) => s.trackPickerOpen);
  const told = useNoSoundTold();
  const [, setClosed] = useState<string | null>(null);
  const close = (): void => {
    if (id !== null) sawNoSound(id);
    setClosed(id);
  };
  return (
    <Sheet open={id !== null && !picking && told === "show" && !noSoundSeen(id)} onClose={close} title={NO_SOUND} from="middle">
      <p className="play-no-sound-words">But we can scroll it for you while you practice. All the looper and speed controls still work.</p>
      <div className="play-no-sound-buttons">
        <Button onClick={close}>OK</Button>
        <Button
          onClick={() => {
            close();
            noSoundTold.set("never");
          }}
        >
          Don&apos;t show this again
        </Button>
      </div>
    </Sheet>
  );
}
