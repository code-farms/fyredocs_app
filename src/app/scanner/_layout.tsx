import { Stack } from 'expo-router';

import { ScanSessionProvider } from '@/context/ScanSessionContext';

export default function ScannerLayout() {
  return (
    <ScanSessionProvider>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="review" options={{ headerShown: true, title: 'Review scan' }} />
        <Stack.Screen name="crop" options={{ headerShown: true, title: 'Adjust crop' }} />
      </Stack>
    </ScanSessionProvider>
  );
}
