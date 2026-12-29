import type { ReactNode } from "react";
import type { Topic } from "../../session";
import { TOPIC_NAMES } from "./words";

/** The head of a page of Practice: its name, and over it the way back to all of them. */
export function TopicHead({ topic }: { readonly topic: Topic }): ReactNode {
  return (
    <div className="topic-head" data-part="topic">
      <a className="op-link topic-back" data-control="link" href={topic === "songs" ? "#/library" : "#/practice"}>
        <span aria-hidden="true">{"\u2039"}</span>
        <span className="op-link-text">{topic === "songs" ? "All songs" : "All practice"}</span>
      </a>
      <h1 className="op-heading topic-name" tabIndex={-1}>
        {TOPIC_NAMES[topic]}
      </h1>
    </div>
  );
}
