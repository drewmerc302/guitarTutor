import type { ReactNode } from "react";
import type { Topic } from "../../session";
import { TOPIC_NAMES } from "./words";

/** The head of a page of Practice: its name, and over it the way back to all of them. */
export function TopicHead({ topic }: { readonly topic: Topic }): ReactNode {
  return <PageHead name={TOPIC_NAMES[topic]} />;
}

/** The same for any page of Practice; `back` is where it came from when that is not all of them. */
export function PageHead({ name, back = { name: "All practice", href: "#/practice" } }: { readonly name: string; readonly back?: { readonly name: string; readonly href: string } }): ReactNode {
  return (
    <div className="topic-head" data-part="topic">
      <a className="op-link topic-back" data-control="link" href={back.href}>
        <span aria-hidden="true">{"\u2039"}</span>
        <span className="op-link-text">{back.name}</span>
      </a>
      <h1 className="op-heading topic-name" tabIndex={-1}>
        {name}
      </h1>
    </div>
  );
}
