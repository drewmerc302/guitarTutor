import { useState, type ReactNode } from "react";
import { Heading, Tabs } from "../../design";
import { usePractice } from "../../session";
import { Exercises } from "./Exercises";
import { Log } from "./Log";
import { Metronome } from "./Metronome";
import { SaidProvider, StatusLine } from "./Status";
import { Strumming } from "./Strumming";
import { TempoPanel } from "./TempoPanel";
import "./practice.css";

export type Tool = "metronome" | "exercises" | "strumming" | "log";

/** What there is to practise comes first, the click that helps with all of it after, and the record last. */
const TOOLS: readonly { id: Tool; label: string }[] = [
  { id: "exercises", label: "Exercises" },
  { id: "strumming", label: "Strumming" },
  { id: "metronome", label: "Metronome" },
  { id: "log", label: "Log" },
];

/**
 * Practice: four tools, one at a time, and the tempo and Start beside them
 * whichever is open. It opens on Exercises, or on the tool it is asked for. Nothing here reads what moves with the clicks except the
 * few small parts that draw it.
 */
export function PracticeScreen({ opens = "exercises" }: { readonly opens?: Tool }): ReactNode {
  const message = usePractice((s) => s.message);
  const messageField = usePractice((s) => s.messageField);
  const note = usePractice((s) => s.log.nextNote);
  const [tool, setTool] = useState<Tool>(opens);
  return (
    <SaidProvider>
      <div className="practice" data-screen="practice">
        <div className="practice-layout">
          <div className="practice-top">
            <Heading level={1} ruled>
              Practice
            </Heading>
            {note === null ? null : (
              <p className="practice-next-note" data-part="next-note">
                <span className="practice-next-note-label">Your note from last time</span>
                <bdi>{note}</bdi>
              </p>
            )}
          </div>
          <TempoPanel tool={tool} />
          <div className="practice-tools">
            <StatusLine />
            {message === null || messageField !== null ? null : (
              <p className="op-field-error" role="alert">
                {message}
              </p>
            )}
            <Tabs<Tool> label="Practice tools" tabs={TOOLS} value={tool} onChange={setTool}>
              {tool === "metronome" ? <Metronome /> : tool === "exercises" ? <Exercises /> : tool === "strumming" ? <Strumming /> : <Log />}
            </Tabs>
          </div>
        </div>
      </div>
    </SaidProvider>
  );
}
