// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    // .expo is generated; scripts/ holds one-off asset generators whose deps
    // (sharp) are run via npx and deliberately not in package.json. The
    // pdf.js oracle source is a generated 1.8 MB artifact — linting it would
    // dominate every run for zero benefit.
    ignores: ["dist/*", ".expo/*", "scripts/*", "src/lib/pdf/oracle/pdfjsSource.gen.ts"],
  }
]);
