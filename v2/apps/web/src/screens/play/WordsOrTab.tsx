import type { ReactNode } from "react";
import { Choice } from "../../design";

/** For a song with words, beside its title: its words with the chords over them, or the same song as tab on the neck. */
export function WordsOrTab({ now, onOther }: { now: "words" | "tab"; onOther: () => void }): ReactNode {
  return (
    <div className="play-words-or-tab" data-part="words-or-tab">
      <Choice
        legend="Show the song as"
        options={[
          { value: "words", label: "Words" },
          { value: "tab", label: "Tab" },
        ]}
        value={now}
        onChange={onOther}
      />
    </div>
  );
}
