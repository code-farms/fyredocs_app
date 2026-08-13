import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { Flame } from 'lucide-react-native';

import { Screen } from '@/components/ui/Screen';
import { useColors } from '@/theme/colors';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/auth/authContext';
import { AuthError } from '@/api/authClient';

export default function SignInScreen() {
  const colors = useColors();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async () => {
    setError(null);
    setLoading(true);
    try {
      await login({ email: email.trim(), password });
      // Root navigator redirects on isAuthenticated change.
    } catch (e) {
      setError(e instanceof AuthError ? e.message : 'Unable to sign in. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
        <ScrollView contentContainerClassName="flex-grow justify-center px-6 py-10" keyboardShouldPersistTaps="handled">
          <View className="mb-8 items-center">
            <View className="h-14 w-14 items-center justify-center rounded-2xl bg-primary">
              <Flame size={28} color={colors.primaryForeground} />
            </View>
            <Text maxFontSizeMultiplier={1.8} className="mt-4 text-2xl font-bold text-foreground">Welcome back</Text>
            <Text maxFontSizeMultiplier={1.8} className="mt-1 text-muted-foreground">Sign in to your FyreDocs account</Text>
          </View>

          <View className="gap-4">
            <Input
              label="Email"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              placeholder="you@example.com"
            />
            <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry placeholder="••••••••" />
            {error ? <Text maxFontSizeMultiplier={1.8} className="text-sm text-destructive">{error}</Text> : null}
            <Button title="Sign in" onPress={onSubmit} loading={loading} />
          </View>

          <View className="mt-6 flex-row justify-center gap-1">
            <Text maxFontSizeMultiplier={1.8} className="text-muted-foreground">No account?</Text>
            <Link href="/(auth)/sign-up" className="font-semibold text-primary">
              Create one
            </Link>
          </View>
          <View className="mt-2 items-center">
            <Link href="/(auth)/forgot-password" className="text-sm text-muted-foreground">
              Forgot password?
            </Link>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
