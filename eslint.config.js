// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    // .expo is generated; scripts/ holds one-off asset generators whose deps
    // (sharp) are run via npx and deliberately not in package.json.
    ignores: ["dist/*", ".expo/*", "scripts/*"],
  }
]);
