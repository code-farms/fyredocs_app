import { Image, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { BarChart3, Bell, Building2, FileDown, History, LogOut, Settings } from 'lucide-react-native';

import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { confirm } from '@/components/ui/ConfirmSheet';
import { Heading, Text } from '@/components/ui/Typography';
import { SettingsRow } from '@/components/settings/SettingsRow';
import { useAuth } from '@/auth/authContext';
import { getFlags } from '@/lib/flags';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { useOrgs } from '@/hooks/useOrgs';
import { useColors } from '@/theme/colors';

// asset: Metro resolves require() for images at bundle time, so an ESM import
// would not produce a resolvable RN asset reference.
 
const logo = require('../../../assets/images/fyredocs-logo.png');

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

  const onSignOut = async () => {
    if (await confirm({ title: 'Sign out?', confirmLabel: 'Sign out', destructive: true })) {
      void logout();
    }
  };

  // Guest view — invite to sign in, plus the device-level settings entry.
  if (!isAuthenticated) {
    return (
      <SafeAreaView edges={['top']} className="flex-1 bg-background">
        <ScrollView contentContainerClassName="px-4 pb-24 pt-6">
          <Image source={logo} style={{ width: 160, height: 45, resizeMode: 'contain', alignSelf: 'center' }} />
          <Card className="mt-6 items-center py-6">
            <Heading level="h2">Create a free account</Heading>
            <Text tone="muted" className="mt-1 text-center">
              Keep a searchable library of your files, create workspaces, and get notifications. All tools stay
              free — with or without an account.
            </Text>
            <View className="mt-5 w-full gap-3">
              <Button title="Sign in" variant="gradient" onPress={() => router.push('/(auth)/sign-in')} />
              <Button title="Create account" variant="outline" onPress={() => router.push('/(auth)/sign-up')} />
            </View>
          </Card>

          <Card className="mt-4 py-0">
            <SettingsRow
              icon={<Settings size={20} color={colors.primary} />}
              label="Settings"
              onPress={() => router.push('/settings')}
              last
            />
          </Card>
          <Text variant="caption" tone="muted" className="mt-6 text-center">
            FyreDocs mobile
          </Text>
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
          <Text tone="muted">{user?.email}</Text>
          <View className="mt-2 flex-row gap-2">
            <View className="rounded-full bg-muted px-3 py-1">
              <Text variant="caption" className="font-medium capitalize">
                {plan} plan
              </Text>
            </View>
            {role ? (
              <View className="rounded-full bg-muted px-3 py-1">
                <Text variant="caption" className="font-medium capitalize">
                  {role}
                </Text>
              </View>
            ) : null}
          </View>
        </Card>

        <Card className="mb-4 py-0">
          <SettingsRow
            icon={<Building2 size={20} color={colors.primary} />}
            label="Workspaces"
            value={activeOrgName}
            onPress={() => router.push('/orgs')}
          />
          <SettingsRow
            icon={<Bell size={20} color={colors.primary} />}
            label="Notifications"
            onPress={() => router.push('/notifications')}
          />
          <SettingsRow
            icon={<FileDown size={20} color={colors.primary} />}
            label="Exports"
            onPress={() => router.push('/exports')}
          />
          {getFlags().activityTracking ? (
            <SettingsRow
              icon={<History size={20} color={colors.primary} />}
              label="Activity"
              onPress={() => router.push('/activity')}
            />
          ) : null}
          {isAdmin ? (
            <SettingsRow
              icon={<BarChart3 size={20} color={colors.primary} />}
              label="Analytics"
              onPress={() => router.push('/admin')}
            />
          ) : null}
          <SettingsRow
            icon={<Settings size={20} color={colors.primary} />}
            label="Settings"
            onPress={() => router.push('/settings')}
            last
          />
        </Card>

        <Button title="Sign out" variant="destructive" onPress={() => void onSignOut()} />
        <View className="mt-3">
          <Button title="Delete account" variant="ghost" onPress={() => router.push('/delete-account')} />
        </View>
        <View className="mt-3 flex-row items-center justify-center">
          <LogOut size={12} color={colors.mutedForeground} />
          <Text variant="caption" tone="muted" className="ml-1">
            FyreDocs mobile
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
