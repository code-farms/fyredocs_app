// Metro bundler config. The only non-default piece is the NativeWind wrapper, which
// compiles Tailwind classes for React Native.
//
// `input` must point at src/global.css — that file holds the @tailwind directives
// and the CSS custom properties the theme reads. Pointing it elsewhere (or omitting
// it) leaves every className silently unstyled rather than erroring.
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);

module.exports = withNativeWind(config, { input: './src/global.css' });
