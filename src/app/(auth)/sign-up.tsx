import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { Link } from 'expo-router';

import { Screen } from '@/components/ui/Screen';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/auth/authContext';
import { AuthError } from '@/api/authClient';

export default function SignUpScreen() {
  const { signup } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [country, setCountry] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async () => {
    setError(null);
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setLoading(true);
    try {
      await signup({ fullName: fullName.trim(), email: email.trim(), country: country.trim() || 'US', password });
    } catch (e) {
      setError(e instanceof AuthError ? e.message : 'Unable to create account. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
        <ScrollView contentContainerClassName="flex-grow justify-center px-6 py-10" keyboardShouldPersistTaps="handled">
          <Text maxFontSizeMultiplier={1.8} className="mb-1 text-2xl font-bold text-foreground">Create account</Text>
          <Text maxFontSizeMultiplier={1.8} className="mb-8 text-muted-foreground">Start converting and organizing PDFs</Text>

          <View className="gap-4">
            <Input label="Full name" value={fullName} onChangeText={setFullName} placeholder="Jane Doe" />
            <Input
              label="Email"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              placeholder="you@example.com"
            />
            <Input label="Country" value={country} onChangeText={setCountry} placeholder="US" autoCapitalize="characters" />
            <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry placeholder="At least 8 characters" />
            {error ? <Text maxFontSizeMultiplier={1.8} className="text-sm text-destructive">{error}</Text> : null}
            <Button title="Create account" onPress={onSubmit} loading={loading} />
          </View>

          <View className="mt-6 flex-row justify-center gap-1">
            <Text maxFontSizeMultiplier={1.8} className="text-muted-foreground">Already have an account?</Text>
            <Link href="/(auth)/sign-in" className="font-semibold text-primary">
              Sign in
            </Link>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
