import { View, type ViewProps } from 'react-native';

/** Surface card — matches the web `shadow-sm` rounded-xl card. */
export const Card = ({ className = '', style, ...props }: ViewProps & { className?: string }) => (
  <View
    style={[
      {
        shadowColor: '#000',
        shadowOpacity: 0.06,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 2 },
        elevation: 1,
      },
      style as object,
    ]}
    className={`rounded-2xl border border-border bg-card p-4 ${className}`}
    {...props}
  />
);
