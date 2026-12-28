/** Reading the markup of a screen the way a person or a screen reader would: by name. */

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PracticeScreen } from "../../../src/screens/practice";
import { SessionProvider, type ScreenSession } from "../../../src/session";
import { all, parse, type Tag } from "../../neck/support/markup";

/** The words in a tag, with the characters the markup escapes put back. */
export const text = (tag: Tag): string => (tag.text + tag.children.map(text).join("")).replaceAll("&quot;", "\"").replaceAll("&#x27;", "'").replaceAll("&amp;", "&");

/** The screen inside an `op` panel, drawn on `session`. */
export function render(session: ScreenSession): Tag {
  return parse(renderToStaticMarkup(createElement(SessionProvider, { session }, createElement("div", { className: "op" }, createElement(PracticeScreen)))));
}

/** Every tag with `id`. */
const byId = (root: Tag, id: string | undefined): Tag | undefined => (id === undefined ? undefined : all(root, (t) => t.attrs["id"] === id)[0]);

/** What a control is called: its own name, a label beside it or round it, or the words in it. */
export function nameOf(root: Tag, tag: Tag): string {
  const own = tag.attrs["aria-label"];
  if (own !== undefined) return own;
  const by = tag.attrs["aria-labelledby"];
  if (by !== undefined) return by.split(" ").map((id) => text(byId(root, id) ?? tag)).join(" ").trim();
  if (tag.name === "input" || tag.name === "select" || tag.name === "textarea") {
    const label = all(root, (t) => t.name === "label" && t.attrs["for"] === tag.attrs["id"] && tag.attrs["id"] !== undefined)[0];
    if (label !== undefined) return text(label).trim();
    const wrapping = all(root, (t) => t.name === "label" && all(t, (x) => x === tag).length > 0)[0];
    if (wrapping !== undefined) return text(wrapping).trim();
    return "";
  }
  return text(tag).trim();
}

/** Controls of one kind, with their names. */
export function controls(root: Tag, kinds: readonly string[]): { tag: Tag; name: string }[] {
  return all(root, (t) => kinds.includes(t.name) && t.attrs["type"] !== "hidden").map((tag) => ({ tag, name: nameOf(root, tag) }));
}

export const buttons = (root: Tag): { tag: Tag; name: string }[] => controls(root, ["button"]);

/** The one control with this name, or a failure that lists the names there are. */
export function one(root: Tag, kinds: readonly string[], name: string | RegExp): Tag {
  const every = controls(root, kinds);
  const found = every.filter((c) => (typeof name === "string" ? c.name === name : name.test(c.name)));
  if (found.length !== 1) throw new Error(`expected one ${kinds.join("/")} named ${String(name)}, found ${found.length} among: ${every.map((c) => `"${c.name}"`).join(", ")}`);
  return (found[0] as { tag: Tag }).tag;
}

export const button = (root: Tag, name: string | RegExp): Tag => one(root, ["button"], name);
export const has = (root: Tag, kinds: readonly string[], name: string | RegExp): boolean => controls(root, kinds).some((c) => (typeof name === "string" ? c.name === name : name.test(c.name)));

/** The group (fieldset) with this legend. */
export function group(root: Tag, legend: string): Tag {
  const found = all(root, (t) => t.name === "fieldset").filter((f) => f.children.some((c) => c.name === "legend" && text(c).trim() === legend));
  if (found.length !== 1) throw new Error(`expected one group "${legend}", found ${found.length}`);
  return found[0] as Tag;
}

/** The radio group with this name: one choice, its radios named by their words. */
export function radiogroup(root: Tag, label: string): Tag {
  const found = all(root, (t) => t.attrs["role"] === "radiogroup" && t.attrs["aria-label"] === label);
  if (found.length !== 1) throw new Error(`expected one radio group "${label}", found ${found.length}`);
  return found[0] as Tag;
}

/** The radios of a group, with their words, whether each is checked, and its tab index. */
export const radios = (root: Tag): { name: string; checked: boolean; tabIndex: string | undefined }[] =>
  all(root, (t) => t.attrs["role"] === "radio").map((t) => ({ name: text(t).trim(), checked: t.attrs["aria-checked"] === "true", tabIndex: t.attrs["tabindex"] }));

export const options = (select: Tag): { value: string; label: string; selected: boolean }[] =>
  all(select, (t) => t.name === "option").map((o) => ({ value: o.attrs["value"] ?? "", label: text(o), selected: o.attrs["selected"] !== undefined }));

export const checked = (tag: Tag): boolean => tag.attrs["checked"] !== undefined;
