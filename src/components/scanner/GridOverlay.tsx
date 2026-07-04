import { View } from 'react-native';

/** Rule-of-thirds grid overlay for the Pro capture screen. */
export const GridOverlay = () => (
  <View pointerEvents="none" className="absolute inset-0">
    {[1, 2].map((i) => (
      <View
        key={`v${i}`}
        className="absolute bottom-0 top-0 w-px bg-white/40"
        style={{ left: `${(i / 3) * 100}%` }}
      />
    ))}
    {[1, 2].map((i) => (
      <View
        key={`h${i}`}
        className="absolute left-0 right-0 h-px bg-white/40"
        style={{ top: `${(i / 3) * 100}%` }}
      />
    ))}
  </View>
);
