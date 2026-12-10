import { useRoute, type Route } from "./router";

function HarnessView() {
  return (
    <section>
      <h2>Import harness</h2>
      <p>The import harness lands in later work packages.</p>
    </section>
  );
}

function ReferenceView({ name }: { readonly name: string | undefined }) {
  return (
    <section>
      <h2>Reference renderers</h2>
      <p>
        {name === undefined
          ? "The reference renderers land in later work packages."
          : `Reference renderer "${name}" lands in a later work package.`}
      </p>
    </section>
  );
}

function NotFoundView({ path }: { readonly path: string }) {
  return (
    <section>
      <h2>Page not found</h2>
      <p>
        Not found: <code>{path}</code>
      </p>
    </section>
  );
}

function View({ route }: { readonly route: Route }) {
  switch (route.kind) {
    case "harness":
      return <HarnessView />;
    case "reference":
      return <ReferenceView name={route.name} />;
    case "not-found":
      return <NotFoundView path={route.path} />;
  }
}

export function App() {
  const route = useRoute();
  return (
    <>
      <header>
        <h1>Guitar Tutor harness</h1>
        <nav aria-label="Main">
          <a href="#/">Import harness</a> <a href="#/reference">Reference renderers</a>
        </nav>
      </header>
      <main>
        <View route={route} />
      </main>
    </>
  );
}
