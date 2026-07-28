import { useEffect, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { BarChart3, Bell, Building2, ChevronRight, FileDown, Fingerprint, LogOut } from 'lucide-react-native';

import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { useAuth } from '@/auth/authContext';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { useOrgs } from '@/hooks/useOrgs';
import { canUseBiometrics, isAppLockEnabled, setAppLockEnabled } from '@/auth/AppLock';
import { useThemePreference } from '@/theme/ThemeContext';
import { useColors } from '@/theme/colors';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- static
// asset: Metro resolves require() for images at bundle time, so an ESM import
// would not produce a resolvable RN asset reference.
const logo = require('../../../assets/images/fyredocs-logo.png');

const Row = ({
  icon,
  label,
  value,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  value?: string;
  onPress?: () => void;
}) => {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      className="flex-row items-center border-b border-border py-3.5 active:opacity-60">
      {icon}
      <Text className="ml-3 flex-1 text-base text-foreground">{label}</Text>
      {value ? <Text className="mr-1 text-sm text-muted-foreground">{value}</Text> : null}
      {onPress ? <ChevronRight size={18} color={colors.mutedForeground} /> : null}
    </Pressable>
  );
};

const ThemeToggle = () => {
  const { preference, setPreference } = useThemePreference();
  return (
    <View className="py-3.5">
      <Text className="mb-2 text-base text-foreground">Appearance</Text>
      <Segmented
        value={preference}
        onChange={setPreference}
        options={[
          { label: 'Light', value: 'light' },
          { label: 'Dark', value: 'dark' },
          { label: 'System', value: 'system' },
        ]}
      />
    </View>
  );
};

const AppLockRow = () => {
  const [lockEnabled, setLockEnabled] = useState(false);
  const colors = useColors();
  useEffect(() => {
    isAppLockEnabled().then(setLockEnabled);
  }, []);
  const toggleLock = async (next: boolean) => {
    if (next && !(await canUseBiometrics())) {
      Alert.alert('Biometrics unavailable', 'Set up Face ID / Touch ID or a device passcode first.');
      return;
    }
    await setAppLockEnabled(next);
    setLockEnabled(next);
  };
  return (
    <View className="flex-row items-center py-3.5">
      <Fingerprint size={20} color={colors.primary} />
      <Text className="ml-3 flex-1 text-base text-foreground">App lock (biometric)</Text>
      <Switch value={lockEnabled} onValueChange={toggleLock} />
    </View>
  );
};

export default function ProfileScreen() {
  const router = useRouter();
  const colors = useColors();
  const { isAuthenticated, user, role, plan, logout } = useAuth();
  const { activeOrgId } = useActiveOrg();
  const orgs = useOrgs(isAuthenticated);

  const activeOrgName = activeOrgId
    ? orgs.data?.find((o) => o.id === activeOrgId)?.name ?? 'Workspace'
    : 'Personal';
  const isAdmin = role === 'super-admin' || role === 'admin';

  // Guest view — invite to sign in, plus app-level settings.
  if (!isAuthenticated) {
    return (
      <SafeAreaView edges={['top']} className="flex-1 bg-background">
        <ScrollView contentContainerClassName="px-4 pb-24 pt-6">
          <Image source={logo} style={{ width: 160, height: 45, resizeMode: 'contain', alignSelf: 'center' }} />
          <Card className="mt-6 items-center py-6">
            <Text className="text-lg font-bold text-foreground">Create a free account</Text>
            <Text className="mt-1 text-center text-muted-foreground">
              Keep a searchable library of your files, create workspaces, and get notifications. All tools stay
              free — with or without an account.
            </Text>
            <View className="mt-5 w-full gap-3">
              <Button title="Sign in" variant="gradient" onPress={() => router.push('/(auth)/sign-in')} />
              <Button title="Create account" variant="outline" onPress={() => router.push('/(auth)/sign-up')} />
            </View>
          </Card>

          <Card className="mt-4 py-0">
            <ThemeToggle />
          </Card>
          <Card className="mt-4 py-0">
            <AppLockRow />
          </Card>
          <Text className="mt-6 text-center text-xs text-muted-foreground">FyreDocs mobile</Text>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-background">
      <ScrollView contentContainerClassName="px-4 pb-24 pt-4">
        <Card className="mb-4 items-center py-6">
          <View className="h-16 w-16 items-center justify-center rounded-full bg-primary">
            <Text className="text-2xl font-bold text-primary-foreground">
              {(user?.fullName ?? user?.email ?? '?').charAt(0).toUpperCase()}
            </Text>
          </View>
          <Text className="mt-3 text-xl font-bold text-foreground">{user?.fullName ?? 'FyreDocs user'}</Text>
          <Text className="text-muted-foreground">{user?.email}</Text>
          <View className="mt-2 flex-row gap-2">
            <View className="rounded-full bg-muted px-3 py-1">
              <Text className="text-xs font-medium capitalize text-foreground">{plan} plan</Text>
            </View>
            {role ? (
              <View className="rounded-full bg-muted px-3 py-1">
                <Text className="text-xs font-medium capitalize text-foreground">{role}</Text>
              </View>
            ) : null}
          </View>
        </Card>

        <Card className="mb-4 py-0">
          <Row
            icon={<Building2 size={20} color={colors.primary} />}
            label="Workspaces"
            value={activeOrgName}
            onPress={() => router.push('/orgs')}
          />
          <Row icon={<Bell size={20} color={colors.primary} />} label="Notifications" onPress={() => router.push('/notifications')} />
          <Row icon={<FileDown size={20} color={colors.primary} />} label="Exports" onPress={() => router.push('/exports')} />
          {isAdmin ? (
            <Row icon={<BarChart3 size={20} color={colors.primary} />} label="Analytics" onPress={() => router.push('/admin')} />
          ) : null}
        </Card>

        <Card className="mb-4 py-0">
          <ThemeToggle />
        </Card>
        <Card className="mb-4 py-0">
          <AppLockRow />
        </Card>

        <Button
          title="Sign out"
          variant="destructive"
          onPress={() =>
            Alert.alert('Sign out?', undefined, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Sign out', style: 'destructive', onPress: () => logout() },
            ])
          }
        />
        <View className="mt-3 flex-row items-center justify-center">
          <LogOut size={12} color={colors.mutedForeground} />
          <Text className="ml-1 text-xs text-muted-foreground">FyreDocs mobile</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
