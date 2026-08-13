import { useState } from 'react';
import { Text, View } from 'react-native';
import { Link } from 'expo-router';

import { Screen } from '@/components/ui/Screen';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { forgotPassword } from '@/api/authClient';

export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const onSubmit = async () => {
    setLoading(true);
    try {
      await forgotPassword(email.trim());
    } catch {
      // Always show the same message to avoid leaking which emails exist.
    } finally {
      setSent(true);
      setLoading(false);
    }
  };

  return (
    <Screen className="justify-center px-6">
      <Text maxFontSizeMultiplier={1.8} className="mb-1 text-2xl font-bold text-foreground">Reset password</Text>
      <Text maxFontSizeMultiplier={1.8} className="mb-8 text-muted-foreground">
        Enter your email and we&apos;ll send you a reset link.
      </Text>

      {sent ? (
        <View className="rounded-xl bg-muted p-4">
          <Text maxFontSizeMultiplier={1.8} className="text-foreground">
            If an account exists for {email}, a reset link is on its way.
          </Text>
        </View>
      ) : (
        <View className="gap-4">
          <Input
            label="Email"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            placeholder="you@example.com"
          />
          <Button title="Send reset link" onPress={onSubmit} loading={loading} />
        </View>
      )}

      <View className="mt-6 items-center">
        <Link href="/(auth)/sign-in" className="font-semibold text-primary">
          Back to sign in
        </Link>
      </View>
    </Screen>
  );
}
