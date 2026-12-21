/** A small reader for the well-formed markup `renderToStaticMarkup` writes. */
export interface Tag {
  name: string;
  attrs: Record<string, string>;
  children: Tag[];
  text: string;
}

export function parse(markup: string): Tag {
  const root: Tag = { name: "#root", attrs: {}, children: [], text: "" };
  const open: Tag[] = [root];
  for (const m of markup.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g)) {
    const top = open[open.length - 1] as Tag;
    if (m[5] !== undefined) top.text += m[5];
    else if (m[1] === "/") open.pop();
    else {
      const attrs = Object.fromEntries([...(m[3] ?? "").matchAll(/([\w:-]+)="([^"]*)"/g)].map((a) => [a[1] as string, a[2] as string]));
      const tag: Tag = { name: m[2] as string, attrs, children: [], text: "" };
      top.children.push(tag);
      if (m[4] !== "/") open.push(tag);
    }
  }
  if (open.length !== 1) throw new Error(`unclosed <${open[open.length - 1]?.name}>`);
  return root;
}

/** Every tag below `tag` that passes `test`, in document order. */
export function all(tag: Tag, test: (t: Tag) => boolean): Tag[] {
  return tag.children.flatMap((c) => [...(test(c) ? [c] : []), ...all(c, test)]);
}

export const part = (tag: Tag, name: string): Tag[] => all(tag, (t) => t.attrs["data-part"] === name);
