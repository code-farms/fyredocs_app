import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BarChart3, Building2, ChevronRight, FileDown, Fingerprint, LogOut } from 'lucide-react-native';

import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/auth/authContext';
import { useActiveOrg } from '@/context/ActiveOrgContext';
import { useOrgs } from '@/hooks/useOrgs';
import { canUseBiometrics, isAppLockEnabled, setAppLockEnabled } from '@/auth/AppLock';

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
}) => (
  <Pressable
    onPress={onPress}
    disabled={!onPress}
    className="flex-row items-center border-b border-border py-3.5 last:border-0 active:opacity-60">
    {icon}
    <Text className="ml-3 flex-1 text-base text-foreground">{label}</Text>
    {value ? <Text className="mr-1 text-sm text-muted-foreground">{value}</Text> : null}
    {onPress ? <ChevronRight size={18} color="#94a3b8" /> : null}
  </Pressable>
);

export default function ProfileScreen() {
  const router = useRouter();
  const { user, role, plan, logout } = useAuth();
  const { activeOrgId } = useActiveOrg();
  const orgs = useOrgs();
  const [lockEnabled, setLockEnabled] = useState(false);

  useEffect(() => {
    isAppLockEnabled().then(setLockEnabled);
  }, []);

  const activeOrgName = activeOrgId
    ? orgs.data?.find((o) => o.id === activeOrgId)?.name ?? 'Workspace'
    : 'Personal';

  const toggleLock = async (next: boolean) => {
    if (next && !(await canUseBiometrics())) {
      Alert.alert('Biometrics unavailable', 'Set up Face ID / Touch ID or a device passcode first.');
      return;
    }
    await setAppLockEnabled(next);
    setLockEnabled(next);
  };

  const isAdmin = role === 'super-admin' || role === 'admin';

  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="px-4 pb-24 pt-4">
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
          icon={<Building2 size={20} color="#6366f1" />}
          label="Active workspace"
          value={activeOrgName}
          onPress={() => router.push('/orgs')}
        />
        <Row icon={<FileDown size={20} color="#6366f1" />} label="Exports" onPress={() => router.push('/exports')} />
        {isAdmin ? (
          <Row icon={<BarChart3 size={20} color="#6366f1" />} label="Analytics" onPress={() => router.push('/admin')} />
        ) : null}
      </Card>

      <Card className="mb-4 py-0">
        <View className="flex-row items-center py-3.5">
          <Fingerprint size={20} color="#6366f1" />
          <Text className="ml-3 flex-1 text-base text-foreground">App lock (biometric)</Text>
          <Switch value={lockEnabled} onValueChange={toggleLock} />
        </View>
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
        <LogOut size={12} color="#94a3b8" />
        <Text className="ml-1 text-xs text-muted-foreground">FyreDocs mobile</Text>
      </View>
    </ScrollView>
  );
}
