import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';

import { AuthError } from '@/api/authClient';
import { useAuth } from '@/auth/authContext';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { confirm } from '@/components/ui/ConfirmSheet';
import { Input } from '@/components/ui/Input';
import { Heading, Text } from '@/components/ui/Typography';
import { toast } from '@/lib/toast';

/**
 * In-app account deletion, required by App Store guideline 5.1.1(v) and Google
 * Play's account deletion policy for any app that offers sign-up.
 *
 * The password is re-entered because the session alone (an unlocked phone)
 * must not be enough to wipe someone's cloud library. Files kept on this
 * device are not touched: they belong to the device and stay usable as a
 * guest, which this screen says up front.
 */
export default function DeleteAccountScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, deleteAccount } = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);

  const onDelete = async () => {
    setError(undefined);
    const ok = await confirm({
      title: 'Delete your account?',
      message: 'This cannot be undone.',
      confirmLabel: 'Delete account',
      destructive: true,
    });
    if (!ok) return;

    setLoading(true);
    try {
      await deleteAccount(password);
      // Server data cached for the deleted account must not be shown to the
      // guest session that follows.
      queryClient.clear();
      toast.success('Your account has been deleted.');
      router.replace('/(tabs)/profile');
    } catch (e) {
      setError(
        e instanceof AuthError && e.code === 'INVALID_CREDENTIALS'
          ? 'Incorrect password. Please try again.'
          : e instanceof Error
            ? e.message
            : 'We could not delete your account. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="px-4 pb-12 pt-4" keyboardShouldPersistTaps="handled">
      <Heading level="h2">Delete account</Heading>
      <Text tone="muted" className="mt-1">
        {user?.email ? `You are signed in as ${user.email}.` : 'You are signed in.'}
      </Text>

      <Card className="mt-4">
        <Text className="font-semibold">This permanently deletes:</Text>
        <View className="mt-2 gap-1">
          <Text tone="muted">• Your account and sign-in details</Text>
          <Text tone="muted">• Your cloud library, uploads, exports and shared links</Text>
          <Text tone="muted">• Workspaces you own, and your membership in others</Text>
          <Text tone="muted">• Your notifications and AI usage history</Text>
        </View>
        <Text tone="muted" className="mt-3">
          Files saved on this device stay here, and you can keep using FyreDocs as a guest.
        </Text>
      </Card>

      <View className="mt-6 gap-4">
        <Input
          label="Confirm your password"
          value={password}
          onChangeText={(v) => {
            setPassword(v);
            setError(undefined);
          }}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          error={error}
        />
        <Button
          title="Delete account"
          variant="destructive"
          onPress={() => void onDelete()}
          loading={loading}
          disabled={!password || loading}
        />
      </View>
    </ScrollView>
  );
}
