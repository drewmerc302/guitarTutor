import { ChordDiagram } from "./ChordDiagram";
import { Neck } from "./Neck";
import { sampleChords, sampleNeck, sampleRibbon, sampleStrum } from "./samples";
import { StrumGrid } from "./StrumGrid";
import { TabRibbon } from "./TabRibbon";

const SECTIONS = [
  { name: "neck", heading: "Neck" },
  { name: "ribbon", heading: "Tab ribbon" },
  { name: "chord", heading: "Chord diagram" },
  { name: "strum", heading: "Strum grid" },
] as const;

type SectionName = (typeof SECTIONS)[number]["name"];

function Section({ name }: { readonly name: SectionName }) {
  switch (name) {
    case "neck": {
      const s = sampleNeck();
      return <Neck neck={s.neck} markers={s.markers} strings={s.strings} size={{ width: 640, height: 240 }} title={s.title} />;
    }
    case "ribbon":
      return <TabRibbon ribbon={sampleRibbon()} size={{ width: 640, height: 200 }} title="Tab ribbon, sample" />;
    case "chord":
      return (
        <div style={{ display: "flex", gap: 16 }}>
          {sampleChords().map((vm) => (
            <ChordDiagram key={vm.index} vm={vm} />
          ))}
        </div>
      );
    case "strum":
      return <StrumGrid vm={sampleStrum()} />;
  }
}

/**
 * The reference gallery: the four reference renderers drawn from static
 * sample view-models. With a `name` (the `#/reference/<name>` route) only that
 * renderer is shown. Harness-only, not the product UI.
 */
export function ReferenceGallery({ name }: { readonly name?: string | undefined }) {
  const shown = name === undefined ? SECTIONS : SECTIONS.filter((s) => s.name === name);
  return (
    <section>
      <h2>Reference renderers</h2>
      <p>Plain SVG renderers that draw view-models and nothing else. Harness only, not the product UI.</p>
      <nav aria-label="Reference renderers">
        <a href="#/reference">All</a>{" "}
        {SECTIONS.map((s) => (
          <span key={s.name}>
            <a href={`#/reference/${s.name}`}>{s.heading}</a>{" "}
          </span>
        ))}
      </nav>
      {shown.length === 0 ? <p>No reference renderer named &quot;{name}&quot;.</p> : null}
      {shown.map((s) => (
        <section key={s.name}>
          <h3>{s.heading}</h3>
          <Section name={s.name} />
        </section>
      ))}
    </section>
  );
}
