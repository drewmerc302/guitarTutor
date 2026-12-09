import { readdirSync, existsSync } from "node:fs";
import { builtinModules } from "node:module";
import js from "@eslint/js";
import tseslint from "typescript-eslint";

const root = `${import.meta.dirname}/`;
const dirs = (parent) =>
  existsSync(`${root}${parent}`)
    ? readdirSync(`${root}${parent}`, { withFileTypes: true })
        .filter((e) => e.isDirectory())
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

const restricted = ({ allowAlphatab, banNode, banTonal }) => ({
  "no-restricted-imports": [
    "error",
    {
      paths: [
        ...(allowAlphatab ? [] : [alphatab]),
        ...(banTonal ? [tonal] : []),
        ...(banNode ? nodeBuiltinPaths : []),
      ],
      patterns: [
        ...(allowAlphatab ? [] : [{ group: ["@coderline/alphatab/*"], message: alphatab.message }]),
        ...(banTonal ? [{ group: ["tonal/*", "@tonaljs/*"], message: tonal.message }] : []),
        ...(banNode ? nodePatterns : []),
      ],
    },
  ],
});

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
const apps = dirs("apps");

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/dist/**", "**/coverage/**", "**/temp/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Everywhere (tests and scripts included): alphaTab only in packages/importers.
    files: ["**/*.ts"],
    ignores: ["packages/importers/**"],
    rules: restricted({ allowAlphatab: false, banNode: false, banTonal: false }),
  },
  {
    files: ["packages/*/src/**/*.ts", "apps/*/src/**/*.ts"],
    rules: { "@typescript-eslint/no-explicit-any": "error" },
  },
  ...packages.map((d) => ({
    files: [`packages/${d}/src/**/*.ts`],
    rules: restricted({
      allowAlphatab: d === "importers",
      banNode: d !== "testkit",
      // testkit is dev-only (never shipped) and hosts the Tonal oracles (05 section 5).
      banTonal: d !== "testkit",
    }),
  })),
  ...apps.map((d) => ({
    files: [`apps/${d}/src/**/*.ts`],
    rules: restricted({ allowAlphatab: false, banNode: false, banTonal: true }),
  })),
  ...packages
    .filter((d) => d !== "testkit")
    .map((d) => ({
      files: [`packages/${d}/src/**/*.ts`],
      rules: purity,
    })),
);
