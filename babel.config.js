// Babel config. BOTH NativeWind entries below are required, and this trips people
// up regularly:
//
//   jsxImportSource: 'nativewind'  routes JSX through NativeWind's factory so
//                                  className is understood on RN components
//   'nativewind/babel' preset      transforms the Tailwind classes themselves
//
// With only the first, className is accepted but produces no styles. With only the
// second, className is not a valid prop. Neither failure names Babel as the cause,
// so if styles vanish after a dependency change, check that both are still here.
module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      ['babel-preset-expo', { jsxImportSource: 'nativewind' }],
      'nativewind/babel',
    ],
  };
};
