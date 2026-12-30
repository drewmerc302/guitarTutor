import { readdirSync, existsSync } from "node:fs";
import { builtinModules, createRequire } from "node:module";
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import { screenWords } from "./scripts/lint/screenWords.js";

const root = `${import.meta.dirname}/`;
// The a11y plugin is a dependency of @gt/web only (not hoisted), so resolve it from there.
const dirs = (parent) =>
  existsSync(`${root}${parent}`)
    ? readdirSync(`${root}${parent}`, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith("."))
        .map((e) => e.name)
    : [];

const alphatab = {
  name: "@coderline/alphatab",
  message: "Only packages/importers may import alphaTab (02 section 3 rule 2).",
};
const tonal = {
  name: "tonal",
  message: "Tonal is a test oracle only; import it from test/ folders, never from src/.",
};
const nodeBuiltinPaths = builtinModules
  .filter((m) => !m.startsWith("_"))
  .map((m) => ({ name: m, message: "Engine packages are pure: no Node builtins." }));
const nodePatterns = [
  { group: ["node:*"], message: "Engine packages are pure: no Node builtins." },
  ...builtinModules
    .filter((m) => !m.startsWith("_") && !m.includes("/"))
    .map((m) => ({ group: [`${m}/*`], message: "Engine packages are pure: no Node builtins." })),
];

/**
 * Which engine packages each package's src/ may import: the layers of the engine, lowest first. An import that is not
 * here is a design decision: add it only when a package below cannot reasonably own the code.
 */
const LAYERS = {
  contracts: [],
  theory: ["contracts"],
  fretboard: ["contracts", "theory"],
  score: ["contracts", "theory", "fretboard"],
  importers: ["contracts", "theory", "score"],
  timeline: ["contracts", "score"],
  lens: ["contracts", "theory", "fretboard"],
  generators: ["contracts", "theory", "fretboard", "score"],
  practice: ["contracts"],
  persistence: ["contracts"],
  audioplan: ["contracts", "timeline", "generators"],
  viewmodels: ["contracts", "theory", "fretboard", "lens", "generators", "practice"],
  testkit: ["contracts"],
  // Reads a PDF into alphaTex and knows nothing of the engine.
  pdftab: [],
};

const restricted = ({ allowAlphatab, banNode, banTonal, layer }) => ({
  "no-restricted-imports": [
    "error",
    {
      paths: [
        ...(layer ? layer.banned.map((d) => ({ name: `@gt/${d}`, message: layer.message })) : []),
        ...(allowAlphatab ? [] : [alphatab]),
        ...(banTonal ? [tonal] : []),
        ...(banNode ? nodeBuiltinPaths : []),
      ],
      patterns: [
        // A relative path into another package would bypass the table.
        ...(layer ? [{ regex: `^(\\.\\./)+(packages/)?(${layer.others.join("|")})/src(/|$)`, message: layer.message }] : []),
        ...(allowAlphatab ? [] : [{ group: ["@coderline/alphatab/*"], message: alphatab.message }]),
        ...(banTonal ? [{ group: ["tonal/*", "@tonaljs/*"], message: tonal.message }] : []),
        ...(banNode ? nodePatterns : []),
      ],
    },
  ],
});

/** A page opened over http on the LAN, as an iPad opens the dev server, has none of these. */
const secureOnly = ["subtle", "randomUUID"].map((property) => ({
  object: "crypto",
  property,
  message: "Not there on a page served over http on the LAN: see src/import/hash.ts for plain script.",
}));
const dateMessage = "A date on the screen is written 2026-12-20: use src/design/dates.ts.";
const datesInWords = ["toLocaleDateString", "toLocaleTimeString", "toDateString"].map((property) => ({ property, message: dateMessage }));
const dateFormat = { selector: "NewExpression[callee.property.name='DateTimeFormat']", message: dateMessage };

/** An engine function answers what cannot be with `{ ok: false, reason }`; a throw is for what the code itself rules out. */
const noThrow = {
  selector: "ThrowStatement:not([argument.arguments.0.value=/^unreachable/])",
  message: "Engine functions return { ok: false, reason } for what music does not allow; they do not throw.",
};
/** These refuse from deep inside a reader and catch it at their own door. */
const MAY_THROW = ["importers", "pdftab", "persistence", "testkit"];

const purity = {
  "no-restricted-globals": [
    "error",
    ...["setTimeout", "setInterval", "performance"].map((name) => ({
      name,
      message: "Engine purity: time is a parameter (02 section 3 rule 1).",
    })),
  ],
  "no-restricted-properties": [
    "error",
    {
      object: "Date",
      property: "now",
      message: "Engine purity: time is a parameter (02 section 3 rule 1).",
    },
    {
      object: "Math",
      property: "random",
      message: "Engine purity: randomness is a seeded parameter (02 section 3 rule 1).",
    },
  ],
  "no-restricted-syntax": [
    "error",
    {
      selector: "NewExpression[callee.name='Date'][arguments.length=0]",
      message: "Engine purity: new Date() reads the clock.",
    },
    {
      selector: "CallExpression[callee.name='Date']",
      message: "Engine purity: Date() reads the clock.",
    },
  ],
};

const packages = dirs("packages");
const layerOf = (name) => {
  const allowed = LAYERS[name];
  if (allowed === undefined) throw new Error(`packages/${name} has no row in LAYERS (eslint.config.js): say what it may import.`);
  const others = packages.filter((d) => d !== name);
  return {
    others,
    banned: others.filter((d) => !allowed.includes(d)),
    message: `packages/${name} may import ${allowed.map((d) => `@gt/${d}`).join(", ") || "no engine package"}, by name (LAYERS in eslint.config.js).`,
  };
};
const apps = dirs("apps");

// apps/web import boundary (05 section 6, ledger J39). Only the runtime folders
// (src/audio, src/transport, src/session, src/harness) may touch the engine; the rest renders view models.
const webBanned = ["theory", "fretboard", "score", "testkit"];
const webEngine = ["audioplan", "timeline", "lens", "importers", "generators"];
const webUiAllowed = ["contracts", "viewmodels", "persistence"];
const webThemedAllowed = ["contracts", "viewmodels"];
// Folders of src/ by relative path, from any depth.
const webFolders = (names, message) => ({ regex: `^(\\.\\./)+(${names.join("|")})(/|$)`, message });
const webRestricted = (banned, message, folders = []) => ({
  "no-restricted-imports": [
    "error",
    {
      paths: [alphatab, tonal, ...banned.map((d) => ({ name: `@gt/${d}`, message }))],
      patterns: [
        { group: ["@coderline/alphatab/*"], message: alphatab.message },
        { group: ["tonal/*", "@tonaljs/*"], message: tonal.message },
        ...banned.map((d) => ({ group: [`@gt/${d}/*`], message })),
        // Relative paths into the engine sources would bypass the specifier bans.
        { group: ["**/packages/**"], message: "apps/web/src imports engine packages by @gt/ name only (ledger J39)." },
        ...folders,
      ],
    },
  ],
});
const webEverywhere =
  "apps/web/src must not import @gt/theory, @gt/fretboard, @gt/score or @gt/testkit: the UI never computes music.";
const webUiOnly =
  "apps/web/src/app and src/reference may import only @gt/contracts, @gt/viewmodels and @gt/persistence (plus src/ files); engine packages belong to src/audio, src/transport, src/session and src/harness.";
const webNotThemed = [...new Set([...webBanned, ...webEngine, ...packages.filter((d) => !webThemedAllowed.includes(d))])];
const webThemedOnly = "may import only @gt/contracts and @gt/viewmodels (plus src/ files).";
const webScreenFolders = "A screen and the shell may import only src/design, src/neck, src/parts and src/session.";
// jsx-a11y is a dependency of apps/web only; load it only when that app exists.
const jsxA11y = apps.includes("web") ? createRequire(`${root}apps/web/`)("eslint-plugin-jsx-a11y") : null;
const webConfigs = jsxA11y
  ? [
      {
        files: ["apps/web/src/**/*.{ts,tsx}"],
        rules: webRestricted(webBanned, webEverywhere),
      },
      {
        // The session turns the engine into view models and commands for the screens, so it
        // (with its import worker, ledger J44) may use @gt/theory and @gt/fretboard too.
        files: ["apps/web/src/session/**/*.{ts,tsx}"],
        rules: webRestricted(
          webBanned.filter((d) => d !== "theory" && d !== "fretboard"),
          "apps/web/src/session must not import @gt/score or @gt/testkit.",
        ),
      },
      {
        files: ["apps/web/src/app/**/*.{ts,tsx}", "apps/web/src/reference/**/*.{ts,tsx}"],
        rules: webRestricted(
          [...new Set([...webBanned, ...webEngine, ...packages.filter((d) => !webUiAllowed.includes(d))])],
          webUiOnly,
        ),
      },
      {
        // The themed UI draws view models and nothing else: no persistence either.
        files: ["apps/web/src/design/**/*.{ts,tsx}", "apps/web/src/neck/**/*.{ts,tsx}"],
        rules: webRestricted(webNotThemed, `apps/web/src/design and src/neck ${webThemedOnly}`),
      },
      {
        // Screens and shell read the session's state and call its commands.
        files: ["apps/web/src/screens/**/*.{ts,tsx}", "apps/web/src/shell/**/*.{ts,tsx}"],
        rules: webRestricted(webNotThemed, `apps/web/src/screens and src/shell ${webThemedOnly}`, [
          webFolders(["app", "audio", "harness", "reference", "transport", "screens", "shell"], webScreenFolders),
          { regex: "^\\.\\./(play|explore|practice|library)(/|$)", message: webScreenFolders },
          { regex: "^(\\.\\./)+session/.", message: "Import from src/session itself: the rest of the folder is not for screens." },
        ]),
      },
      {
        // Practice is one page made of two folders: the neck with its lenses (screens/explore) and the drill (screens/practice). They may read each other, and no other screen.
        files: ["apps/web/src/screens/{explore,practice}/**/*.{ts,tsx}"],
        rules: webRestricted(webNotThemed, `apps/web/src/screens and src/shell ${webThemedOnly}`, [
          webFolders(["app", "audio", "harness", "reference", "transport", "screens", "shell"], webScreenFolders),
          { regex: "^\\.\\./(play|library)(/|$)", message: webScreenFolders },
          { regex: "^(\\.\\./)+session/.", message: "Import from src/session itself: the rest of the folder is not for screens." },
        ]),
      },
      {
        // A song with words has the player's own row of controls and map (screens/play/index.ts), so that both kinds of song work alike.
        files: ["apps/web/src/screens/practice/SongPage.tsx"],
        rules: webRestricted(webNotThemed, `apps/web/src/screens and src/shell ${webThemedOnly}`, [
          webFolders(["app", "audio", "harness", "reference", "transport", "screens", "shell"], webScreenFolders),
          { regex: "^\\.\\./(play/.|library(/|$))", message: webScreenFolders },
          { regex: "^(\\.\\./)+session/.", message: "Import from src/session itself: the rest of the folder is not for screens." },
        ]),
      },
      {
        // Shared parts are drawn from props alone.
        files: ["apps/web/src/parts/**/*.{ts,tsx}"],
        rules: webRestricted(webNotThemed, `apps/web/src/parts ${webThemedOnly}`, [
          webFolders(
            ["app", "audio", "harness", "reference", "transport", "screens", "shell", "session"],
            "apps/web/src/parts may import only src/design and src/neck.",
          ),
        ]),
      },
      { files: ["apps/web/src/**/*.tsx"], ...jsxA11y.flatConfigs.recommended },
    ]
  : [];

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/dist/**", "**/coverage/**", "**/temp/**", "**/test-results/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Everywhere (tests and scripts included): alphaTab only in packages/importers.
    files: ["**/*.{ts,tsx}"],
    ignores: ["packages/importers/**"],
    rules: restricted({ allowAlphatab: false, banNode: false, banTonal: false }),
  },
  {
    files: ["packages/*/src/**/*.{ts,tsx}", "apps/*/src/**/*.{ts,tsx}"],
    rules: { "@typescript-eslint/no-explicit-any": "error" },
  },
  ...packages.map((d) => ({
    files: [`packages/${d}/src/**/*.{ts,tsx}`],
    rules: restricted({
      allowAlphatab: d === "importers",
      banNode: d !== "testkit",
      // testkit is dev-only (never shipped) and hosts the Tonal oracles (05 section 5).
      banTonal: d !== "testkit",
      layer: layerOf(d),
    }),
  })),
  ...apps.map((d) => ({
    files: [`apps/${d}/src/**/*.{ts,tsx}`],
    rules: restricted({ allowAlphatab: false, banNode: false, banTonal: true }),
  })),
  ...webConfigs,
  {
    files: ["apps/web/src/**/*.{ts,tsx}"],
    plugins: { gt: { rules: { "screen-words": screenWords } } },
    rules: {
      "gt/screen-words": "error",
      "no-restricted-properties": ["error", ...secureOnly, ...datesInWords],
      "no-restricted-syntax": ["error", dateFormat],
    },
  },
  {
    // The storage of the device has one door, which knows its keys and what to do when the browser refuses.
    files: ["apps/web/src/**/*.{ts,tsx}"],
    ignores: ["apps/web/src/session/browser.ts"],
    rules: {
      "no-restricted-globals": ["error", ...["localStorage", "sessionStorage"].map((name) => ({ name, message: "Only src/session/browser.ts touches the device's storage." }))],
    },
  },
  {
    files: ["apps/web/src/screens/**/*.{ts,tsx}", "apps/web/src/parts/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        dateFormat,
        {
          selector: "MemberExpression[property.name=/^(setTuning|setCapo|tuneString)$/]",
          message: "Tuning and capo are set in Settings (src/shell) and nowhere else.",
        },
      ],
    },
  },
  {
    // A property test that picks its own seed fails once and never again; one with the default 100 runs misses more.
    files: ["**/test/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.object.name='fc'][callee.property.name='assert']:not([arguments.1.name='fcParams']):not(:has(> ObjectExpression.arguments:has(> Property[key.name='seed']):has(> Property[key.name='numRuns']))):not(:has(> ObjectExpression.arguments:has(> SpreadElement[argument.name='fcParams'])))",
          message: "Property tests run with a fixed seed and 1,000 cases: pass fcParams from @gt/testkit.",
        },
      ],
    },
  },
  ...packages
    .filter((d) => d !== "testkit")
    .map((d) => ({
      files: [`packages/${d}/src/**/*.{ts,tsx}`],
      rules: {
        ...purity,
        "no-restricted-syntax": [...purity["no-restricted-syntax"], ...(MAY_THROW.includes(d) ? [] : [noThrow])],
      },
    })),
);
