import { Harness } from "../harness";
import { ReferenceGallery } from "../reference";
import { useRoute, type Route } from "./router";

function ReferenceView({ name }: { readonly name: string | undefined }) {
  return <ReferenceGallery name={name} />;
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
    case "screen":
      return null;
    case "harness":
      return <Harness />;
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
